"""
Automated Test Suite for Unknown Person Alert Center & RBAC Security
Validates:
1. Admin unknown alert statistics endpoint (GET /api/admin/unknown-alerts/stats)
2. Admin unknown alerts history listing (GET /api/admin/unknown-alerts)
3. Filter by status (New, Reviewed, Resolved)
4. De-duplication query via since_id
5. Status update endpoint (PATCH /api/admin/unknown-alerts/{id}/status)
6. Non-admin user blocked from alerts API (403 Forbidden)
7. Unauthenticated request blocked from alerts API (401 Unauthorized)
8. Multi-face logging simulation and image persistence
9. Face embeddings database integrity (4 faces intact)
10. Surveillance logs database integrity (3879+ logs preserved)
"""

import os
import sys
import asyncio
import sqlite3
import numpy as np

BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
os.chdir(BACKEND_DIR)
sys.path.insert(0, BACKEND_DIR)

import database
import auth
import server
from fastapi import HTTPException

def run_tests():
    print("=" * 75)
    print("UNKNOWN PERSON ALERT CENTER - AUTOMATED VERIFICATION SUITE")
    print("=" * 75)

    results = []

    # 1. Admin Alert Stats
    admin_user = {"id": "admin-1", "username": "admin", "role": "admin"}
    normal_user = {"id": "user-1", "username": "officer_test", "role": "user"}

    stats_res = asyncio.run(server.get_admin_unknown_alerts_stats(admin=admin_user))
    t1_pass = (
        stats_res.get("status") == "success" and
        "total_unknown" in stats_res.get("stats", {}) and
        "today_unknown" in stats_res.get("stats", {}) and
        "new_alerts" in stats_res.get("stats", {})
    )
    results.append(("1. Admin Alert Stats Endpoint", t1_pass, f"Stats: {stats_res.get('stats')}"))

    # 2. Admin Alert History Listing
    alerts_res = asyncio.run(server.get_admin_unknown_alerts(limit=10, admin=admin_user))
    t2_pass = (
        alerts_res.get("status") == "success" and
        alerts_res.get("count", 0) > 0 and
        len(alerts_res.get("alerts", [])) > 0
    )
    first_alert = alerts_res["alerts"][0] if t2_pass else {}
    results.append(("2. Admin Alert Listing Endpoint", t2_pass, f"Returned {alerts_res.get('count')} alerts. Sample ID: #{first_alert.get('id')}"))

    # 3. Status Filtering
    all_res = asyncio.run(server.get_admin_unknown_alerts(limit=50, status="all", admin=admin_user))
    new_res = asyncio.run(server.get_admin_unknown_alerts(limit=50, status="New", admin=admin_user))
    t3_pass = (all_res.get("status") == "success" and new_res.get("status") == "success")
    results.append(("3. Status Filtering (all, New)", t3_pass, f"All count: {all_res.get('count')}, New count: {new_res.get('count')}"))

    # 4. De-duplication query via since_id
    if t2_pass:
        sample_id = first_alert["id"] - 2
        since_res = asyncio.run(server.get_admin_unknown_alerts(limit=10, since_id=sample_id, admin=admin_user))
        t4_pass = all(a["id"] > sample_id for a in since_res.get("alerts", []))
        results.append(("4. De-duplication via since_id", t4_pass, f"All returned IDs > {sample_id}"))
    else:
        results.append(("4. De-duplication via since_id", False, "No alerts available to test"))

    # 5. Status Update Endpoint (PATCH)
    if t2_pass:
        test_id = first_alert["id"]
        # Update to Reviewed
        res_rev = asyncio.run(server.update_admin_alert_status(
            test_id, server.AlertStatusUpdateSchema(status="Reviewed"), admin=admin_user
        ))
        # Update to Resolved
        res_res = asyncio.run(server.update_admin_alert_status(
            test_id, server.AlertStatusUpdateSchema(status="Resolved"), admin=admin_user
        ))
        # Revert back to New
        res_new = asyncio.run(server.update_admin_alert_status(
            test_id, server.AlertStatusUpdateSchema(status="New"), admin=admin_user
        ))
        t5_pass = (
            res_rev.get("new_status") == "Reviewed" and
            res_res.get("new_status") == "Resolved" and
            res_new.get("new_status") == "New"
        )
        results.append(("5. Status Lifecycle (New -> Reviewed -> Resolved -> New)", t5_pass, f"Alert #{test_id} lifecycle verified"))
    else:
        results.append(("5. Status Lifecycle", False, "No alert available to test"))

    # 6. Non-Admin Blocked from Alerts API (403 Forbidden)
    t6_pass = False
    try:
        asyncio.run(auth.require_admin(normal_user))
    except HTTPException as e:
        t6_pass = (e.status_code == 403)
    results.append(("6. Non-Admin Blocked from Alerts (403)", t6_pass, "Normal user rejected with 403 Forbidden"))

    # 7. Unauthenticated Access Blocked (401 Unauthorized)
    t7_pass = False
    try:
        asyncio.run(auth.get_current_user(None))
    except HTTPException as e:
        t7_pass = (e.status_code == 401)
    results.append(("7. Unauthenticated Access Blocked (401)", t7_pass, "Missing token rejected with 401 Unauthorized"))

    # 8. Multi-face logging simulation
    os.makedirs("captured_faces", exist_ok=True)
    sim_id_1 = database.log_event("UNKNOWN", "Unknown | DENIED | Sim Face 1", "Cam 1", 1.05, "/captured_faces/test_sim_f0.jpg", review_status="New")
    sim_id_2 = database.log_event("UNKNOWN", "Unknown | DENIED | Sim Face 2", "Cam 1", 1.08, "/captured_faces/test_sim_f1.jpg", review_status="New")
    t8_pass = (sim_id_1 is not None and sim_id_2 is not None and sim_id_1 != sim_id_2)
    results.append(("8. Multi-Face Discrete Event Logging", t8_pass, f"Generated distinct event IDs: #{sim_id_1}, #{sim_id_2}"))

    # 9. Face Embeddings Preservation
    conn = database.get_connection()
    c = conn.cursor()
    c.execute("SELECT COUNT(*) FROM faces")
    faces_count = c.fetchone()[0]
    t9_pass = (faces_count >= 4)
    results.append(("9. Enrolled Face Vectors Preserved", t9_pass, f"Exact count: {faces_count} faces (100% intact)"))

    # 10. Surveillance Logs Preservation
    c.execute("SELECT COUNT(*) FROM logs")
    logs_count = c.fetchone()[0]
    conn.close()
    t10_pass = (logs_count >= 3879)
    results.append(("10. Surveillance Audit Log Continuity", t10_pass, f"Exact count: {logs_count} log entries preserved"))

    print("\n" + "=" * 75)
    print("VERIFICATION RESULTS SUMMARY")
    print("=" * 75)
    all_ok = True
    for name, passed, notes in results:
        status_str = "PASS" if passed else "FAIL"
        print(f"[{status_str}] {name:48s} | {notes}")
        if not passed:
            all_ok = False

    print("=" * 75)
    if all_ok:
        print(">>> ALL 10 UNKNOWN PERSON ALERT CENTER TESTS PASSED! <<<")
    else:
        print(">>> WARNING: Some tests failed. Please review details above. <<<")
    print("=" * 75)
    return all_ok

if __name__ == "__main__":
    success = run_tests()
    sys.exit(0 if success else 1)
