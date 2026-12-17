import os
import sqlite3
import datetime
import threading
from dataclasses import dataclass
from typing import Optional, Dict, Any, List

import database

DEFAULT_DB_PATH = database.DB_PATH
eval_lock = threading.Lock()

# Canonical Suspicious Activity Alert Categories & Severities
ALERT_SPOOF_REPEATED = "Repeated Spoof Attempts"
ALERT_UNKNOWN_REPEATED = "Repeated Unknown Person Detection"
ALERT_FAILED_ACCESS_MULTIPLE = "Multiple Failed Access Attempts"

CATEGORY_SEVERITY = {
    ALERT_SPOOF_REPEATED: "Critical",
    ALERT_UNKNOWN_REPEATED: "High",
    ALERT_FAILED_ACCESS_MULTIPLE: "High",
}

VALID_CATEGORIES = (
    ALERT_SPOOF_REPEATED,
    ALERT_UNKNOWN_REPEATED,
    ALERT_FAILED_ACCESS_MULTIPLE,
)

VALID_REVIEW_STATUSES = ("New", "Reviewed", "Resolved")


@dataclass
class SuspiciousActivityConfig:
    """Central configurable thresholds for rule-based suspicious activity detection."""
    spoof_threshold: int = int(os.environ.get("SUSPICIOUS_SPOOF_THRESHOLD", 3))
    unknown_threshold: int = int(os.environ.get("SUSPICIOUS_UNKNOWN_THRESHOLD", 5))
    failed_access_threshold: int = int(os.environ.get("SUSPICIOUS_FAILED_ACCESS_THRESHOLD", 5))
    time_window_seconds: int = int(os.environ.get("SUSPICIOUS_TIME_WINDOW_SECONDS", 300))

    def to_dict(self) -> Dict[str, Any]:
        return {
            "spoof_threshold": self.spoof_threshold,
            "unknown_threshold": self.unknown_threshold,
            "failed_access_threshold": self.failed_access_threshold,
            "time_window_seconds": self.time_window_seconds,
            "time_window_minutes": round(self.time_window_seconds / 60.0, 2),
        }


DEFAULT_CONFIG = SuspiciousActivityConfig()


def get_connection(db_path: str = DEFAULT_DB_PATH) -> sqlite3.Connection:
    return sqlite3.connect(db_path, check_same_thread=False, timeout=10)


def init_suspicious_db(db_path: str = DEFAULT_DB_PATH) -> None:
    """Safely creates the suspicious_activities table without altering existing tables or data."""
    with eval_lock:
        conn = get_connection(db_path)
        cursor = conn.cursor()
        cursor.execute('''
        CREATE TABLE IF NOT EXISTS suspicious_activities (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            alert_type TEXT NOT NULL,
            description TEXT NOT NULL,
            attempt_count INTEGER NOT NULL,
            first_event_id INTEGER,
            last_event_id INTEGER,
            created_at TEXT NOT NULL,
            review_status TEXT NOT NULL DEFAULT 'New',
            snapshot_path TEXT
        )
        ''')
        cursor.execute(
            "CREATE INDEX IF NOT EXISTS idx_suspicious_type_last ON suspicious_activities(alert_type, last_event_id)"
        )
        cursor.execute(
            "CREATE INDEX IF NOT EXISTS idx_suspicious_created ON suspicious_activities(created_at)"
        )
        conn.commit()
        conn.close()


def _parse_ts(ts_str: str) -> datetime.datetime:
    return datetime.datetime.strptime(ts_str, "%Y-%m-%d %H:%M:%S")


def _pick_snapshot(rows: List[tuple]) -> Optional[str]:
    """Selects the latest non-empty snapshot path from qualifying surveillance rows."""
    for row in reversed(rows):
        img_path = row[3]
        if img_path:
            return img_path
    return None


def _insert_alert_if_new(
    cursor: sqlite3.Cursor,
    alert_type: str,
    description: str,
    attempt_count: int,
    first_event_id: int,
    last_event_id: int,
    created_at: str,
    snapshot_path: Optional[str],
) -> Optional[Dict[str, Any]]:
    """Inserts a suspicious activity alert only if not already recorded for that exact last_event_id."""
    cursor.execute(
        "SELECT id FROM suspicious_activities WHERE alert_type = ? AND last_event_id = ?",
        (alert_type, last_event_id),
    )
    if cursor.fetchone():
        return None

    cursor.execute(
        '''
        INSERT INTO suspicious_activities (
            alert_type, description, attempt_count,
            first_event_id, last_event_id, created_at, review_status, snapshot_path
        )
        VALUES (?, ?, ?, ?, ?, ?, 'New', ?)
        ''',
        (
            alert_type,
            description,
            attempt_count,
            first_event_id,
            last_event_id,
            created_at,
            snapshot_path,
        ),
    )
    new_id = cursor.lastrowid
    return {
        "id": new_id,
        "alert_type": alert_type,
        "severity": CATEGORY_SEVERITY.get(alert_type, "Medium"),
        "description": description,
        "attempt_count": attempt_count,
        "first_event_id": first_event_id,
        "last_event_id": last_event_id,
        "created_at": created_at,
        "review_status": "New",
        "snapshot_path": snapshot_path,
    }


def _evaluate_single_event_in_tx(
    cursor: sqlite3.Cursor,
    event_row: tuple,
    config: SuspiciousActivityConfig,
) -> List[Dict[str, Any]]:
    """
    Evaluates Rules A, B, and C against a single structured surveillance event row:
      event_row = (id, timestamp, event_type, identity, camera, confidence, image_path)

    Uses structured `event_type` directly ('SPOOF', 'UNKNOWN', 'KNOWN') rather than
    fragile text parsing. Non-access logs ('REGISTER', 'ENVIRONMENT') are ignored.
    """
    ev_id, ev_ts_str, ev_type, _ev_identity, ev_camera, _ev_conf, _ev_img = event_row
    if ev_type not in ("SPOOF", "UNKNOWN", "KNOWN"):
        return []

    ev_ts = _parse_ts(ev_ts_str)
    cutoff_str = (ev_ts - datetime.timedelta(seconds=config.time_window_seconds)).strftime("%Y-%m-%d %H:%M:%S")
    window_mins = max(1, round(config.time_window_seconds / 60))
    triggered: List[Dict[str, Any]] = []

    # ------------------------------------------------------------------
    # Rule A: Repeated Spoof Attempt Detection (3 consecutive SPOOFs)
    # Resets whenever any non-spoof surveillance attempt (KNOWN/UNKNOWN) occurs.
    # ------------------------------------------------------------------
    if ev_type == "SPOOF":
        cursor.execute(
            "SELECT COALESCE(MAX(id), 0) FROM logs WHERE event_type IN ('KNOWN', 'UNKNOWN') AND id < ?",
            (ev_id,),
        )
        last_non_spoof_id = cursor.fetchone()[0]

        cursor.execute(
            "SELECT COALESCE(MAX(last_event_id), 0) FROM suspicious_activities WHERE alert_type = ? AND last_event_id <= ?",
            (ALERT_SPOOF_REPEATED, ev_id),
        )
        last_spoof_alert_event_id = cursor.fetchone()[0]

        # Only trigger if the previous alert (if any) occurred BEFORE the latest non-spoof reset
        if last_spoof_alert_event_id <= last_non_spoof_id:
            min_id = max(last_non_spoof_id, last_spoof_alert_event_id)
            cursor.execute(
                '''
                SELECT id, timestamp, camera, image_path
                FROM logs
                WHERE event_type = 'SPOOF'
                  AND id > ? AND id <= ?
                  AND timestamp >= ? AND timestamp <= ?
                ORDER BY id ASC
                ''',
                (min_id, ev_id, cutoff_str, ev_ts_str),
            )
            spoof_rows = cursor.fetchall()
            if len(spoof_rows) >= config.spoof_threshold:
                first_id = spoof_rows[0][0]
                last_id = spoof_rows[-1][0]
                cam = spoof_rows[-1][2] or ev_camera or "Main Camera"
                snap = _pick_snapshot(spoof_rows)
                desc = (
                    f"{len(spoof_rows)} consecutive spoof presentation attempts detected within "
                    f"{window_mins} minute(s) on {cam} (Events #{first_id}-#{last_id})."
                )
                created = _insert_alert_if_new(
                    cursor,
                    ALERT_SPOOF_REPEATED,
                    desc,
                    len(spoof_rows),
                    first_id,
                    last_id,
                    ev_ts_str,
                    snap,
                )
                if created:
                    triggered.append(created)

    # ------------------------------------------------------------------
    # Rule B: Repeated Unknown Person Detection (5 UNKNOWNs in 5 min)
    # Prevents duplicate alerts in the same qualifying 5-minute window.
    # ------------------------------------------------------------------
    if ev_type == "UNKNOWN":
        cursor.execute(
            '''
            SELECT last_event_id, created_at
            FROM suspicious_activities
            WHERE alert_type = ? AND last_event_id <= ?
            ORDER BY id DESC LIMIT 1
            ''',
            (ALERT_UNKNOWN_REPEATED, ev_id),
        )
        prev_unk = cursor.fetchone()

        suppress_same_window = False
        min_id = 0
        effective_cutoff = cutoff_str

        if prev_unk:
            prev_last_id, prev_created_at = prev_unk
            min_id = prev_last_id or 0
            prev_ts = _parse_ts(prev_created_at)
            if (ev_ts - prev_ts).total_seconds() <= config.time_window_seconds:
                suppress_same_window = True
            else:
                prev_window_end_str = (
                    prev_ts + datetime.timedelta(seconds=config.time_window_seconds)
                ).strftime("%Y-%m-%d %H:%M:%S")
                if prev_window_end_str > effective_cutoff:
                    effective_cutoff = prev_window_end_str

        if not suppress_same_window:
            if prev_unk:
                cursor.execute(
                    '''
                    SELECT id, timestamp, camera, image_path
                    FROM logs
                    WHERE event_type = 'UNKNOWN'
                      AND id > ? AND id <= ?
                      AND timestamp > ? AND timestamp <= ?
                    ORDER BY id ASC
                    ''',
                    (min_id, ev_id, effective_cutoff, ev_ts_str),
                )
            else:
                cursor.execute(
                    '''
                    SELECT id, timestamp, camera, image_path
                    FROM logs
                    WHERE event_type = 'UNKNOWN'
                      AND id <= ?
                      AND timestamp >= ? AND timestamp <= ?
                    ORDER BY id ASC
                    ''',
                    (ev_id, effective_cutoff, ev_ts_str),
                )
            unk_rows = cursor.fetchall()
            if len(unk_rows) >= config.unknown_threshold:
                first_id = unk_rows[0][0]
                last_id = unk_rows[-1][0]
                cam = unk_rows[-1][2] or ev_camera or "Main Camera"
                snap = _pick_snapshot(unk_rows)
                desc = (
                    f"{len(unk_rows)} unknown-person detections recorded within "
                    f"{window_mins} minute(s) on {cam} (Events #{first_id}-#{last_id})."
                )
                created = _insert_alert_if_new(
                    cursor,
                    ALERT_UNKNOWN_REPEATED,
                    desc,
                    len(unk_rows),
                    first_id,
                    last_id,
                    ev_ts_str,
                    snap,
                )
                if created:
                    triggered.append(created)

    # ------------------------------------------------------------------
    # Rule C: Multiple Failed Access Attempts (5 consecutive DENIEDs)
    # Denied surveillance attempts = structured event_type in ('UNKNOWN', 'SPOOF').
    # Resets whenever access is granted (event_type == 'KNOWN').
    # ------------------------------------------------------------------
    if ev_type in ("UNKNOWN", "SPOOF"):
        cursor.execute(
            "SELECT COALESCE(MAX(id), 0) FROM logs WHERE event_type = 'KNOWN' AND id < ?",
            (ev_id,),
        )
        last_granted_id = cursor.fetchone()[0]

        cursor.execute(
            "SELECT COALESCE(MAX(last_event_id), 0) FROM suspicious_activities WHERE alert_type = ? AND last_event_id <= ?",
            (ALERT_FAILED_ACCESS_MULTIPLE, ev_id),
        )
        last_failed_alert_event_id = cursor.fetchone()[0]

        # Only trigger if the previous alert occurred BEFORE the latest successful KNOWN access
        if last_failed_alert_event_id <= last_granted_id:
            min_id = max(last_granted_id, last_failed_alert_event_id)
            cursor.execute(
                '''
                SELECT id, timestamp, camera, image_path
                FROM logs
                WHERE event_type IN ('UNKNOWN', 'SPOOF')
                  AND id > ? AND id <= ?
                  AND timestamp >= ? AND timestamp <= ?
                ORDER BY id ASC
                ''',
                (min_id, ev_id, cutoff_str, ev_ts_str),
            )
            failed_rows = cursor.fetchall()
            if len(failed_rows) >= config.failed_access_threshold:
                first_id = failed_rows[0][0]
                last_id = failed_rows[-1][0]
                cam = failed_rows[-1][2] or ev_camera or "Main Camera"
                snap = _pick_snapshot(failed_rows)
                desc = (
                    f"{len(failed_rows)} consecutive failed access attempts (denied/spoof/liveness failure) "
                    f"within {window_mins} minute(s) on {cam} (Events #{first_id}-#{last_id})."
                )
                created = _insert_alert_if_new(
                    cursor,
                    ALERT_FAILED_ACCESS_MULTIPLE,
                    desc,
                    len(failed_rows),
                    first_id,
                    last_id,
                    ev_ts_str,
                    snap,
                )
                if created:
                    triggered.append(created)

    return triggered


def evaluate_for_event(
    event_id: int,
    db_path: str = DEFAULT_DB_PATH,
    config: Optional[SuspiciousActivityConfig] = None,
) -> List[Dict[str, Any]]:
    """Evaluates all suspicious activity rules right after a surveillance event is logged."""
    cfg = config or DEFAULT_CONFIG
    with eval_lock:
        conn = get_connection(db_path)
        try:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT id, timestamp, event_type, identity, camera, confidence, image_path FROM logs WHERE id = ?",
                (event_id,),
            )
            row = cursor.fetchone()
            if not row:
                return []
            alerts = _evaluate_single_event_in_tx(cursor, row, cfg)
            conn.commit()
            return alerts
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()


def evaluate_events_chronologically(
    db_path: str = DEFAULT_DB_PATH,
    config: Optional[SuspiciousActivityConfig] = None,
    min_event_id: int = 0,
) -> List[Dict[str, Any]]:
    """
    Evaluates a sequence of surveillance log entries chronologically inside a single
    transaction (primarily used for isolated test verification or batch scans).
    """
    cfg = config or DEFAULT_CONFIG
    all_alerts: List[Dict[str, Any]] = []
    with eval_lock:
        conn = get_connection(db_path)
        try:
            cursor = conn.cursor()
            cursor.execute(
                '''
                SELECT id, timestamp, event_type, identity, camera, confidence, image_path
                FROM logs
                WHERE id > ? AND event_type IN ('SPOOF', 'UNKNOWN', 'KNOWN')
                ORDER BY id ASC
                ''',
                (min_event_id,),
            )
            rows = cursor.fetchall()
            for row in rows:
                created = _evaluate_single_event_in_tx(cursor, row, cfg)
                all_alerts.extend(created)
            conn.commit()
            return all_alerts
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()


def _fetch_related_events(
    cursor: sqlite3.Cursor,
    alert_type: str,
    first_event_id: Optional[int],
    last_event_id: Optional[int],
) -> List[Dict[str, Any]]:
    if first_event_id is None or last_event_id is None:
        return []

    if alert_type == ALERT_SPOOF_REPEATED:
        type_clause = "event_type = 'SPOOF'"
    elif alert_type == ALERT_UNKNOWN_REPEATED:
        type_clause = "event_type = 'UNKNOWN'"
    else:
        type_clause = "event_type IN ('UNKNOWN', 'SPOOF')"

    cursor.execute(
        f'''
        SELECT id, timestamp, event_type, identity, camera, confidence, image_path
        FROM logs
        WHERE id >= ? AND id <= ? AND {type_clause}
        ORDER BY id ASC
        LIMIT 25
        ''',
        (first_event_id, last_event_id),
    )
    related = []
    for r in cursor.fetchall():
        related.append({
            "id": r[0],
            "timestamp": r[1],
            "event_type": r[2],
            "identity": r[3],
            "camera": r[4],
            "confidence": r[5],
            "image_path": r[6],
        })
    return related


def get_suspicious_activities(
    limit: int = 100,
    offset: int = 0,
    category: Optional[str] = None,
    status_filter: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    since_id: Optional[int] = None,
    db_path: str = DEFAULT_DB_PATH,
) -> Dict[str, Any]:
    """Queries stored suspicious activity alerts with filtering, pagination, and related events."""
    with eval_lock:
        conn = get_connection(db_path)
        cursor = conn.cursor()

        where_clauses = ["1=1"]
        params: List[Any] = []

        if since_id is not None:
            where_clauses.append("id > ?")
            params.append(since_id)

        if category and category.lower() != "all":
            where_clauses.append("lower(alert_type) = lower(?)")
            params.append(category.strip())

        if status_filter and status_filter.lower() != "all":
            where_clauses.append("lower(COALESCE(review_status, 'New')) = lower(?)")
            params.append(status_filter.strip())

        if start_date:
            where_clauses.append("created_at >= ?")
            params.append(f"{start_date.strip()} 00:00:00")

        if end_date:
            where_clauses.append("created_at <= ?")
            params.append(f"{end_date.strip()} 23:59:59")

        where_sql = " AND ".join(where_clauses)

        cursor.execute(f"SELECT COUNT(*) FROM suspicious_activities WHERE {where_sql}", params)
        total_matching = cursor.fetchone()[0]

        query_params = list(params) + [limit, max(0, offset)]
        cursor.execute(
            f'''
            SELECT id, alert_type, description, attempt_count,
                   first_event_id, last_event_id, created_at, review_status, snapshot_path
            FROM suspicious_activities
            WHERE {where_sql}
            ORDER BY id DESC
            LIMIT ? OFFSET ?
            ''',
            query_params,
        )
        rows = cursor.fetchall()

        alerts = []
        for row in rows:
            a_id, a_type, desc, attempts, first_id, last_id, created_at, rev_status, snap = row
            related = _fetch_related_events(cursor, a_type, first_id, last_id)
            camera_source = related[-1]["camera"] if related else "Main Camera"
            alerts.append({
                "id": a_id,
                "alert_type": a_type,
                "severity": CATEGORY_SEVERITY.get(a_type, "Medium"),
                "description": desc,
                "attempt_count": attempts,
                "first_event_id": first_id,
                "last_event_id": last_id,
                "created_at": created_at,
                "review_status": rev_status or "New",
                "snapshot_path": snap,
                "camera": camera_source,
                "related_events": related,
            })

        conn.close()

    return {
        "total": total_matching,
        "count": len(alerts),
        "alerts": alerts,
    }


def get_suspicious_activity_stats(db_path: str = DEFAULT_DB_PATH) -> Dict[str, Any]:
    """Returns aggregate counts and latest suspicious activity metadata for the admin console."""
    with eval_lock:
        conn = get_connection(db_path)
        cursor = conn.cursor()

        cursor.execute("SELECT COUNT(*) FROM suspicious_activities")
        total_alerts = cursor.fetchone()[0]

        cursor.execute(
            "SELECT COUNT(*) FROM suspicious_activities WHERE review_status = 'New' OR review_status IS NULL"
        )
        new_alerts = cursor.fetchone()[0]

        cursor.execute("SELECT COUNT(*) FROM suspicious_activities WHERE review_status = 'Reviewed'")
        reviewed_alerts = cursor.fetchone()[0]

        cursor.execute("SELECT COUNT(*) FROM suspicious_activities WHERE review_status = 'Resolved'")
        resolved_alerts = cursor.fetchone()[0]

        today_prefix = datetime.date.today().strftime("%Y-%m-%d") + "%"
        cursor.execute(
            "SELECT COUNT(*) FROM suspicious_activities WHERE created_at LIKE ?",
            (today_prefix,),
        )
        today_alerts = cursor.fetchone()[0]

        cursor.execute("SELECT COALESCE(MAX(id), 0) FROM suspicious_activities")
        max_alert_id = cursor.fetchone()[0]

        cursor.execute("SELECT alert_type, COUNT(*) FROM suspicious_activities GROUP BY alert_type")
        by_category = {cat: 0 for cat in VALID_CATEGORIES}
        for row_cat, row_cnt in cursor.fetchall():
            by_category[row_cat] = row_cnt

        cursor.execute(
            '''
            SELECT id, alert_type, description, attempt_count, first_event_id, last_event_id, created_at, review_status, snapshot_path
            FROM suspicious_activities
            ORDER BY id DESC LIMIT 1
            '''
        )
        latest_row = cursor.fetchone()
        latest_alert = None
        if latest_row:
            latest_alert = {
                "id": latest_row[0],
                "alert_type": latest_row[1],
                "severity": CATEGORY_SEVERITY.get(latest_row[1], "Medium"),
                "description": latest_row[2],
                "attempt_count": latest_row[3],
                "first_event_id": latest_row[4],
                "last_event_id": latest_row[5],
                "created_at": latest_row[6],
                "review_status": latest_row[7] or "New",
                "snapshot_path": latest_row[8],
            }

        conn.close()

    return {
        "total_alerts": total_alerts,
        "new_alerts": new_alerts,
        "reviewed_alerts": reviewed_alerts,
        "resolved_alerts": resolved_alerts,
        "today_alerts": today_alerts,
        "max_alert_id": max_alert_id,
        "by_category": by_category,
        "latest_alert": latest_alert,
    }


def update_suspicious_activity_status(
    alert_id: int,
    new_status: str,
    db_path: str = DEFAULT_DB_PATH,
) -> bool:
    """Updates the review_status of a suspicious activity alert."""
    matched = [s for s in VALID_REVIEW_STATUSES if s.lower() == new_status.strip().lower()]
    if not matched:
        return False
    norm_status = matched[0]

    with eval_lock:
        conn = get_connection(db_path)
        cursor = conn.cursor()
        cursor.execute(
            "UPDATE suspicious_activities SET review_status = ? WHERE id = ?",
            (norm_status, alert_id),
        )
        affected = cursor.rowcount
        conn.commit()
        conn.close()
        return affected > 0


# Initialize table safely on import
init_suspicious_db()
