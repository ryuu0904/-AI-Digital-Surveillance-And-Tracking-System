"""
Isolated Automated Test Suite for Suspicious Activity Detection & Admin Alert Center
Tests all 10 scenarios against a temporary isolated SQLite database without
modifying or polluting the production surveillance.db.
"""

import os
import sys
import shutil
import sqlite3
import tempfile
import datetime
import asyncio

BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
os.chdir(BACKEND_DIR)
sys.path.insert(0, BACKEND_DIR)

import database
import auth
import server
import suspicious_activity
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials


def create_temp_db():
    """Creates a clean temporary SQLite database with the production logs + suspicious_activities schema."""
    fd, temp_path = tempfile.mkstemp(prefix="test_suspicious_", suffix=".db")
    os.close(fd)
    conn = sqlite3.connect(temp_path)
    c = conn.cursor()
    c.execute('''
    CREATE TABLE logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp TEXT NOT NULL,
        event_type TEXT NOT NULL,
        identity TEXT NOT NULL,
        camera TEXT NOT NULL,
        confidence REAL,
        image_path TEXT,
        review_status TEXT DEFAULT 'New'
    )
    ''')
    c.execute('''
    CREATE TABLE users (
        id TEXT PRIMARY KEY,
        full_name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'user',
        created_at TEXT NOT NULL,
        last_login TEXT
    )
    ''')
    conn.commit()
    conn.close()
    suspicious_activity.init_suspicious_db(db_path=temp_path)
    return temp_path


def insert_and_eval(db_path, event_type, identity, ts_dt, camera="Main Camera", image_path="/captured_faces/sample.jpg"):
    """Inserts a surveillance event into temp DB and immediately evaluates rules."""
    ts_str = ts_dt.strftime("%Y-%m-%d %H:%M:%S")
    conn = sqlite3.connect(db_path)
    c = conn.cursor()
    c.execute(
        '''
        INSERT INTO logs (timestamp, event_type, identity, camera, confidence, image_path, review_status)
        VALUES (?, ?, ?, ?, ?, ?, 'New')
        ''',
        (ts_str, event_type, identity, camera, 0.0 if event_type != "KNOWN" else 0.35, image_path),
    )
    ev_id = c.lastrowid
    conn.commit()
    conn.close()
    return suspicious_activity.evaluate_for_event(ev_id, db_path=db_path)


def run_all_tests():
    print("=" * 78)
    print("SUSPICIOUS ACTIVITY DETECTION - ISOLATED VERIFICATION SUITE")
    print("=" * 78)

    results = []
    base_time = datetime.datetime(2026, 12, 14, 10, 0, 0)

    # Record baseline production DB counts to prove zero contamination
    prod_conn = sqlite3.connect(database.DB_PATH)
    prod_cur = prod_conn.cursor()
    prod_cur.execute("SELECT COUNT(*) FROM logs")
    prod_logs_before = prod_cur.fetchone()[0]
    prod_cur.execute("SELECT COUNT(*) FROM faces")
    prod_faces_before = prod_cur.fetchone()[0]
    prod_cur.execute("SELECT COUNT(*) FROM suspicious_activities")
    prod_susp_before = prod_cur.fetchone()[0]
    prod_conn.close()

    # ------------------------------------------------------------------
    # Test 1: Repeated Spoof Detection (3 consecutive spoofs -> 1 alert)
    # ------------------------------------------------------------------
    db1 = create_temp_db()
    try:
        for i in range(3):
            insert_and_eval(
                db1,
                "SPOOF",
                "Spoof Detected | DENIED | Liveness: SPOOF (18.0%)",
                base_time + datetime.timedelta(seconds=15 * i),
                image_path=f"/captured_faces/spoof_t1_{i}.jpg",
            )
        res1 = suspicious_activity.get_suspicious_activities(db_path=db1)
        spoof_alerts = [a for a in res1["alerts"] if a["alert_type"] == suspicious_activity.ALERT_SPOOF_REPEATED]
        t1_pass = (len(spoof_alerts) == 1 and spoof_alerts[0]["attempt_count"] == 3)
        results.append(("1. Repeated Spoof Detection (3 consecutive)", t1_pass, f"Alerts={len(spoof_alerts)}, Attempts={spoof_alerts[0]['attempt_count'] if spoof_alerts else 0}"))
    finally:
        os.remove(db1)

    # ------------------------------------------------------------------
    # Test 2: Spoof Counter Reset (2 SPOOF -> 1 KNOWN -> 1 SPOOF -> 0 alerts; then +2 SPOOF -> 1 alert)
    # ------------------------------------------------------------------
    db2 = create_temp_db()
    try:
        insert_and_eval(db2, "SPOOF", "Spoof Detected | DENIED", base_time)
        insert_and_eval(db2, "SPOOF", "Spoof Detected | DENIED", base_time + datetime.timedelta(seconds=20))
        insert_and_eval(db2, "KNOWN", "Arpita paul | GRANTED", base_time + datetime.timedelta(seconds=40))
        insert_and_eval(db2, "SPOOF", "Spoof Detected | DENIED", base_time + datetime.timedelta(seconds=60))

        mid_alerts = suspicious_activity.get_suspicious_activities(
            category=suspicious_activity.ALERT_SPOOF_REPEATED, db_path=db2
        )["alerts"]

        # Complete a brand new 3-spoof sequence after reset
        insert_and_eval(db2, "SPOOF", "Spoof Detected | DENIED", base_time + datetime.timedelta(seconds=80))
        insert_and_eval(db2, "SPOOF", "Spoof Detected | DENIED", base_time + datetime.timedelta(seconds=100))
        after_alerts = suspicious_activity.get_suspicious_activities(
            category=suspicious_activity.ALERT_SPOOF_REPEATED, db_path=db2
        )["alerts"]

        t2_pass = (len(mid_alerts) == 0 and len(after_alerts) == 1)
        results.append(("2. Spoof Counter Reset on Non-Spoof", t2_pass, f"BeforeResetAlerts={len(mid_alerts)}, AfterNewSequence={len(after_alerts)}"))
    finally:
        os.remove(db2)

    # ------------------------------------------------------------------
    # Test 3: Repeated Unknown Person (5 UNKNOWNs in 5 min -> 1 alert)
    # ------------------------------------------------------------------
    db3 = create_temp_db()
    try:
        for i in range(5):
            insert_and_eval(
                db3,
                "UNKNOWN",
                "Unknown | DENIED | Liveness: REAL (91.0%)",
                base_time + datetime.timedelta(seconds=30 * i),
                image_path=f"/captured_faces/unk_t3_{i}.jpg",
            )
        unk_alerts = suspicious_activity.get_suspicious_activities(
            category=suspicious_activity.ALERT_UNKNOWN_REPEATED, db_path=db3
        )["alerts"]
        t3_pass = (len(unk_alerts) == 1 and unk_alerts[0]["attempt_count"] == 5)
        results.append(("3. Repeated Unknown Person (5 within 5m)", t3_pass, f"Alerts={len(unk_alerts)}, Attempts={unk_alerts[0]['attempt_count'] if unk_alerts else 0}"))
    finally:
        os.remove(db3)

    # ------------------------------------------------------------------
    # Test 4: Unknown Detection Below Threshold (4 UNKNOWNs -> 0 alerts)
    # ------------------------------------------------------------------
    db4 = create_temp_db()
    try:
        for i in range(4):
            insert_and_eval(
                db4,
                "UNKNOWN",
                "Unknown | DENIED | Liveness: REAL (90.0%)",
                base_time + datetime.timedelta(seconds=20 * i),
            )
        unk_alerts = suspicious_activity.get_suspicious_activities(
            category=suspicious_activity.ALERT_UNKNOWN_REPEATED, db_path=db4
        )["alerts"]
        t4_pass = (len(unk_alerts) == 0)
        results.append(("4. Unknown Detection Below Threshold (4 events)", t4_pass, f"Alerts={len(unk_alerts)}"))
    finally:
        os.remove(db4)

    # ------------------------------------------------------------------
    # Test 5: Multiple Failed Access Attempts (5 consecutive DENIED -> 1 alert)
    # Mixes Unknown, Liveness Failed, and Spoof (noting spoof_threshold=3 vs failed=5)
    # ------------------------------------------------------------------
    db5 = create_temp_db()
    try:
        seq = [
            ("UNKNOWN", "Unknown | DENIED | Liveness: REAL (90.0%)"),
            ("SPOOF", "Spoof Detected | DENIED | Liveness: SPOOF (20.0%)"),
            ("UNKNOWN", "Liveness Failed | DENIED | Liveness: UNCERTAIN (49.0%)"),
            ("SPOOF", "Spoof Detected | DENIED | Liveness: SPOOF (15.0%)"),
            ("UNKNOWN", "Unknown | DENIED | Liveness: REAL (88.0%)"),
        ]
        for i, (et, ident) in enumerate(seq):
            insert_and_eval(db5, et, ident, base_time + datetime.timedelta(seconds=25 * i))
        fail_alerts = suspicious_activity.get_suspicious_activities(
            category=suspicious_activity.ALERT_FAILED_ACCESS_MULTIPLE, db_path=db5
        )["alerts"]
        t5_pass = (len(fail_alerts) == 1 and fail_alerts[0]["attempt_count"] == 5)
        results.append(("5. Multiple Failed Access (5 consecutive)", t5_pass, f"Alerts={len(fail_alerts)}, Attempts={fail_alerts[0]['attempt_count'] if fail_alerts else 0}"))
    finally:
        os.remove(db5)

    # ------------------------------------------------------------------
    # Test 6: Failed Attempt Counter Reset (3 DENIED -> 1 GRANTED -> 2 DENIED -> 0 alerts)
    # ------------------------------------------------------------------
    db6 = create_temp_db()
    try:
        for i in range(3):
            insert_and_eval(db6, "UNKNOWN", "Unknown | DENIED", base_time + datetime.timedelta(seconds=10 * i))
        insert_and_eval(db6, "KNOWN", "sipra | GRANTED", base_time + datetime.timedelta(seconds=40))
        insert_and_eval(db6, "UNKNOWN", "Unknown | DENIED", base_time + datetime.timedelta(seconds=50))
        insert_and_eval(db6, "SPOOF", "Spoof Detected | DENIED", base_time + datetime.timedelta(seconds=60))

        fail_alerts = suspicious_activity.get_suspicious_activities(
            category=suspicious_activity.ALERT_FAILED_ACCESS_MULTIPLE, db_path=db6
        )["alerts"]
        t6_pass = (len(fail_alerts) == 0)
        results.append(("6. Failed Access Counter Reset on GRANTED", t6_pass, f"Alerts={len(fail_alerts)}"))
    finally:
        os.remove(db6)

    # ------------------------------------------------------------------
    # Test 7: Time Window (events outside 5-min window must not trigger)
    # ------------------------------------------------------------------
    db7 = create_temp_db()
    try:
        # 7a. Spoof rule outside 5m window: 2 spoofs at 0m, 1m; 3rd spoof at 8m
        insert_and_eval(db7, "SPOOF", "Spoof Detected | DENIED", base_time)
        insert_and_eval(db7, "SPOOF", "Spoof Detected | DENIED", base_time + datetime.timedelta(minutes=1))
        insert_and_eval(db7, "SPOOF", "Spoof Detected | DENIED", base_time + datetime.timedelta(minutes=8))

        # 7b. Unknown rule outside 5m window (spaced >5m after spoof at 8m): 4 at 20m..23m; 5th at 30m
        for m in (20, 21, 22, 23, 30):
            insert_and_eval(db7, "UNKNOWN", "Unknown | DENIED", base_time + datetime.timedelta(minutes=m))

        # 7c. Failed access rule outside 5m window: 4 denied at 40m..43m; 5th denied at 49m
        for m in (40, 41, 42, 43, 49):
            et = "SPOOF" if m % 2 == 1 else "UNKNOWN"
            insert_and_eval(db7, et, f"{et} | DENIED", base_time + datetime.timedelta(minutes=m))

        all_alerts = suspicious_activity.get_suspicious_activities(db_path=db7)["alerts"]
        t7_pass = (len(all_alerts) == 0)
        results.append(("7. Time Window Expiration (>5 min ignored)", t7_pass, f"Alerts={len(all_alerts)}"))
    finally:
        os.remove(db7)

    # ------------------------------------------------------------------
    # Test 8: Duplicate Prevention & New Qualifying Sequence / Window
    # ------------------------------------------------------------------
    db8 = create_temp_db()
    try:
        # 6 consecutive spoofs in 2 minutes -> must produce ONLY 1 spoof alert
        # and ONLY 1 failed access alert (triggered at #5, #6 suppressed)
        for i in range(6):
            insert_and_eval(db8, "SPOOF", "Spoof Detected | DENIED", base_time + datetime.timedelta(seconds=15 * i))

        # Additional unknown burst in same window -> 7 unknowns -> ONLY 1 unknown alert
        db8_unk = create_temp_db()
        try:
            for i in range(7):
                insert_and_eval(db8_unk, "UNKNOWN", "Unknown | DENIED", base_time + datetime.timedelta(seconds=15 * i))
            # After 5-minute window expires (>300s from event #5 at 60s -> e.g. +7m), 5 new unknowns -> 2nd alert
            new_win_start = base_time + datetime.timedelta(minutes=7)
            for j in range(5):
                insert_and_eval(db8_unk, "UNKNOWN", "Unknown | DENIED", new_win_start + datetime.timedelta(seconds=15 * j))
            unk_win_alerts = suspicious_activity.get_suspicious_activities(
                category=suspicious_activity.ALERT_UNKNOWN_REPEATED, db_path=db8_unk
            )["alerts"]
        finally:
            os.remove(db8_unk)

        spoof_dup = suspicious_activity.get_suspicious_activities(
            category=suspicious_activity.ALERT_SPOOF_REPEATED, db_path=db8
        )["alerts"]
        fail_dup = suspicious_activity.get_suspicious_activities(
            category=suspicious_activity.ALERT_FAILED_ACCESS_MULTIPLE, db_path=db8
        )["alerts"]

        t8_pass = (len(spoof_dup) == 1 and len(fail_dup) == 1 and len(unk_win_alerts) == 2)
        results.append(("8. Duplicate Suppression & New Window", t8_pass, f"SpoofAlerts={len(spoof_dup)}, FailAlerts={len(fail_dup)}, Unknown2WinAlerts={len(unk_win_alerts)}"))
    finally:
        os.remove(db8)

    # ------------------------------------------------------------------
    # Test 9: Admin Authorization & API Filtering/Status Lifecycle (isolated DB)
    # ------------------------------------------------------------------
    db9 = create_temp_db()
    orig_auth_db = auth.DB_PATH
    orig_get_list = suspicious_activity.get_suspicious_activities
    orig_get_stats = suspicious_activity.get_suspicious_activity_stats
    orig_update_st = suspicious_activity.update_suspicious_activity_status
    try:
        auth.DB_PATH = db9
        for i in range(3):
            insert_and_eval(db9, "SPOOF", "Spoof Detected | DENIED", base_time + datetime.timedelta(seconds=10 * i))

        suspicious_activity.get_suspicious_activities = lambda **kw: orig_get_list(db_path=db9, **{k: v for k, v in kw.items() if k != "db_path"})
        suspicious_activity.get_suspicious_activity_stats = lambda: orig_get_stats(db_path=db9)
        suspicious_activity.update_suspicious_activity_status = lambda aid, st: orig_update_st(aid, st, db_path=db9)

        admin_rec, _ = auth.create_user("Temp Admin", "tadmin@local.test", "temp_admin", "StrongPass!123", role="admin")
        user_rec, _ = auth.create_user("Temp Operator", "top@local.test", "temp_operator", "StrongPass!123", role="user")

        admin_token = auth.create_access_token({"sub": admin_rec["id"], "username": admin_rec["username"], "email": admin_rec["email"], "role": "admin", "full_name": admin_rec["full_name"]})
        user_token = auth.create_access_token({"sub": user_rec["id"], "username": user_rec["username"], "email": user_rec["email"], "role": "user", "full_name": user_rec["full_name"]})

        # Verify unauthenticated (None -> 401)
        unauth_status = None
        try:
            asyncio.run(auth.get_current_user(None))
        except HTTPException as exc:
            unauth_status = exc.status_code

        # Verify normal user token -> get_current_user succeeds, require_admin rejects with 403
        decoded_user = asyncio.run(auth.get_current_user(HTTPAuthorizationCredentials(scheme="Bearer", credentials=user_token)))
        user_status = None
        try:
            asyncio.run(auth.require_admin(decoded_user))
        except HTTPException as exc:
            user_status = exc.status_code

        # Verify admin token -> require_admin succeeds
        decoded_admin = asyncio.run(auth.get_current_user(HTTPAuthorizationCredentials(scheme="Bearer", credentials=admin_token)))
        verified_admin = asyncio.run(auth.require_admin(decoded_admin))

        admin_list = asyncio.run(server.get_admin_suspicious_activities(admin=verified_admin))
        admin_stats = asyncio.run(server.get_admin_suspicious_activities_stats(admin=verified_admin))
        admin_filtered = asyncio.run(
            server.get_admin_suspicious_activities(
                category=suspicious_activity.ALERT_SPOOF_REPEATED,
                status="New",
                start_date="2026-12-14",
                end_date="2026-12-14",
                admin=verified_admin,
            )
        )

        alert_id = admin_list["alerts"][0]["id"]
        patch_resp = asyncio.run(
            server.update_admin_suspicious_activity_status(
                alert_id,
                server.AlertStatusUpdateSchema(status="Reviewed"),
                admin=verified_admin,
            )
        )
        resolve_resp = asyncio.run(
            server.update_admin_suspicious_activity_status(
                alert_id,
                server.AlertStatusUpdateSchema(status="Resolved"),
                admin=verified_admin,
            )
        )
        invalid_resp = asyncio.run(
            server.update_admin_suspicious_activity_status(
                alert_id,
                server.AlertStatusUpdateSchema(status="InvalidStatus"),
                admin=verified_admin,
            )
        )

        t9_pass = (
            unauth_status == 401
            and user_status == 403
            and verified_admin["role"] == "admin"
            and admin_list["count"] == 1
            and admin_stats["stats"]["total_alerts"] == 1
            and admin_filtered["count"] == 1
            and patch_resp["new_status"] == "Reviewed"
            and resolve_resp["new_status"] == "Resolved"
            and invalid_resp.status_code == 400
        )
        results.append((
            "9. Admin Authorization & Endpoint Filters",
            t9_pass,
            f"Unauth={unauth_status}, User={user_status}, AdminCount={admin_list['count']}, Patch={patch_resp.get('new_status')}->{resolve_resp.get('new_status')}"
        ))
    finally:
        auth.DB_PATH = orig_auth_db
        suspicious_activity.get_suspicious_activities = orig_get_list
        suspicious_activity.get_suspicious_activity_stats = orig_get_stats
        suspicious_activity.update_suspicious_activity_status = orig_update_st
        os.remove(db9)

    # ------------------------------------------------------------------
    # Test 10: Production DB Zero Contamination Check
    # ------------------------------------------------------------------
    prod_conn = sqlite3.connect(database.DB_PATH)
    prod_cur = prod_conn.cursor()
    prod_cur.execute("SELECT COUNT(*) FROM logs")
    prod_logs_after = prod_cur.fetchone()[0]
    prod_cur.execute("SELECT COUNT(*) FROM faces")
    prod_faces_after = prod_cur.fetchone()[0]
    prod_cur.execute("SELECT COUNT(*) FROM suspicious_activities")
    prod_susp_after = prod_cur.fetchone()[0]
    prod_conn.close()

    t10_pass = (
        prod_logs_before == prod_logs_after
        and prod_faces_before == prod_faces_after
        and prod_susp_before == prod_susp_after
    )
    results.append((
        "10. Production DB Zero Contamination Check",
        t10_pass,
        f"Logs={prod_logs_after}, Faces={prod_faces_after}, SuspAlerts={prod_susp_after} (Unchanged)"
    ))

    # Summary Output
    print("\n" + "=" * 78)
    print("VERIFICATION RESULTS SUMMARY")
    print("=" * 78)
    passed_count = 0
    for name, ok, detail in results:
        tag = "PASS" if ok else "FAIL"
        if ok:
            passed_count += 1
        print(f"[{tag}] {name:45s} | {detail}")
    print("=" * 78)
    print(f">>> {passed_count}/{len(results)} SUSPICIOUS ACTIVITY TESTS PASSED <<<")
    print("=" * 78)
    sys.exit(0 if passed_count == len(results) else 1)


if __name__ == "__main__":
    run_all_tests()
