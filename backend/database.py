import sqlite3
import os
import datetime
import threading

DB_PATH = os.path.join(os.path.dirname(__file__), "surveillance.db")
db_lock = threading.Lock()

def get_connection():
    return sqlite3.connect(DB_PATH, check_same_thread=False, timeout=10)

def init_db():
    with db_lock:
        conn = get_connection()
        cursor = conn.cursor()
        
        # Table for tracking logs
        cursor.execute('''
        CREATE TABLE IF NOT EXISTS logs (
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

        # Seamless migration: add review_status column if not present in existing database
        cursor.execute("PRAGMA table_info(logs)")
        existing_cols = [c[1] for c in cursor.fetchall()]
        if "review_status" not in existing_cols:
            cursor.execute("ALTER TABLE logs ADD COLUMN review_status TEXT DEFAULT 'New'")
        
        conn.commit()
        conn.close()

def log_event(event_type: str, identity: str, camera: str, confidence: float = None, image_path: str = None, review_status: str = "New"):
    with db_lock:
        conn = get_connection()
        cursor = conn.cursor()
        timestamp = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        cursor.execute('''
        INSERT INTO logs (timestamp, event_type, identity, camera, confidence, image_path, review_status)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        ''', (timestamp, event_type, identity, camera, confidence, image_path, review_status))
        inserted_id = cursor.lastrowid
        conn.commit()
        conn.close()
        return inserted_id

def get_logs(limit: int = 50):
    with db_lock:
        conn = get_connection()
        cursor = conn.cursor()
        cursor.execute('SELECT id, timestamp, event_type, identity, camera, confidence, image_path, COALESCE(review_status, "New") FROM logs ORDER BY id DESC LIMIT ?', (limit,))
        rows = cursor.fetchall()
        conn.close()
    
    logs = []
    for row in rows:
        logs.append({
            "id": row[0],
            "timestamp": row[1],
            "event_type": row[2],
            "identity": row[3],
            "camera": row[4],
            "confidence": row[5],
            "image_path": row[6],
            "review_status": row[7]
        })
    return logs

def get_unknown_alerts(limit: int = 100, status_filter: str = None, since_id: int = None):
    with db_lock:
        conn = get_connection()
        cursor = conn.cursor()
        query = "SELECT id, timestamp, event_type, identity, camera, confidence, image_path, COALESCE(review_status, 'New') FROM logs WHERE event_type = 'UNKNOWN'"
        params = []
        
        if since_id is not None:
            query += " AND id > ?"
            params.append(since_id)
            
        if status_filter and status_filter.lower() != "all":
            query += " AND lower(COALESCE(review_status, 'New')) = lower(?)"
            params.append(status_filter)
            
        query += " ORDER BY id DESC LIMIT ?"
        params.append(limit)
        
        cursor.execute(query, params)
        rows = cursor.fetchall()
        conn.close()
        
    alerts = []
    for row in rows:
        identity_text = row[3]
        access_verdict = "DENIED" if "DENIED" in identity_text else ("GRANTED" if "GRANTED" in identity_text else "DENIED")
        alerts.append({
            "id": row[0],
            "timestamp": row[1],
            "event_type": row[2],
            "identity": row[3],
            "camera": row[4],
            "confidence": row[5],
            "image_path": row[6],
            "review_status": row[7],
            "access": access_verdict
        })
    return alerts

def get_unknown_alert_stats():
    with db_lock:
        conn = get_connection()
        cursor = conn.cursor()
        
        cursor.execute("SELECT COUNT(*) FROM logs WHERE event_type = 'UNKNOWN'")
        total_unknown = cursor.fetchone()[0]
        
        today_prefix = datetime.date.today().strftime("%Y-%m-%d") + "%"
        cursor.execute("SELECT COUNT(*) FROM logs WHERE event_type = 'UNKNOWN' AND timestamp LIKE ?", (today_prefix,))
        today_unknown = cursor.fetchone()[0]
        
        cursor.execute("SELECT COUNT(*) FROM logs WHERE event_type = 'UNKNOWN' AND (review_status = 'New' OR review_status IS NULL)")
        new_alerts = cursor.fetchone()[0]
        
        cursor.execute("SELECT COUNT(*) FROM logs WHERE event_type = 'UNKNOWN' AND review_status = 'Reviewed'")
        reviewed_alerts = cursor.fetchone()[0]
        
        cursor.execute("SELECT COUNT(*) FROM logs WHERE event_type = 'UNKNOWN' AND review_status = 'Resolved'")
        resolved_alerts = cursor.fetchone()[0]
        
        cursor.execute("SELECT COALESCE(MAX(id), 0) FROM logs WHERE event_type = 'UNKNOWN'")
        max_alert_id = cursor.fetchone()[0]
        
        conn.close()
        
    return {
        "total_unknown": total_unknown,
        "today_unknown": today_unknown,
        "new_alerts": new_alerts,
        "reviewed_alerts": reviewed_alerts,
        "resolved_alerts": resolved_alerts,
        "max_alert_id": max_alert_id
    }

def update_alert_status(alert_id: int, new_status: str) -> bool:
    allowed = ("New", "Reviewed", "Resolved")
    matched = [s for s in allowed if s.lower() == new_status.strip().lower()]
    if not matched:
        return False
    status_val = matched[0]
    
    with db_lock:
        conn = get_connection()
        cursor = conn.cursor()
        cursor.execute("UPDATE logs SET review_status = ? WHERE id = ?", (status_val, alert_id))
        affected = cursor.rowcount
        conn.commit()
        conn.close()
        return affected > 0

def get_stats(total_known: int):
    with db_lock:
        conn = get_connection()
        cursor = conn.cursor()
        
        cursor.execute("SELECT COUNT(*) FROM logs WHERE event_type = 'UNKNOWN'")
        total_unknown = cursor.fetchone()[0]
        
        conn.close()
    
    return {
        "active_cameras": 1,
        "known_identities": total_known,
        "unknown_alerts": total_unknown,
        "system_status": "Secure" if total_unknown == 0 else "Alert"
    }


def _build_analytics_date_filter(range_preset: str = "all", start_date: str = None, end_date: str = None):
    """Builds parameterized SQL WHERE conditions for surveillance analytics date filters."""
    clauses = ["event_type IN ('KNOWN', 'UNKNOWN', 'SPOOF')"]
    params = []

    preset = (range_preset or "all").strip().lower()
    today = datetime.date.today()

    if preset == "7d":
        cutoff = (today - datetime.timedelta(days=6)).strftime("%Y-%m-%d 00:00:00")
        clauses.append("timestamp >= ?")
        params.append(cutoff)
    elif preset == "30d":
        cutoff = (today - datetime.timedelta(days=29)).strftime("%Y-%m-%d 00:00:00")
        clauses.append("timestamp >= ?")
        params.append(cutoff)
    else:
        if start_date:
            clauses.append("timestamp >= ?")
            params.append(f"{start_date.strip()} 00:00:00")
        if end_date:
            clauses.append("timestamp <= ?")
            params.append(f"{end_date.strip()} 23:59:59")

    return " AND ".join(clauses), params


def get_analytics_summary(range_preset: str = "all", start_date: str = None, end_date: str = None):
    """Returns aggregate recognition, unknown, spoof, and access verdict counts from SQLite logs."""
    where_sql, params = _build_analytics_date_filter(range_preset, start_date, end_date)
    with db_lock:
        conn = get_connection()
        cursor = conn.cursor()
        cursor.execute(
            f'''
            SELECT
                COALESCE(SUM(CASE WHEN event_type = 'KNOWN' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN event_type = 'UNKNOWN' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN event_type = 'SPOOF' THEN 1 ELSE 0 END), 0)
            FROM logs
            WHERE {where_sql}
            ''',
            params,
        )
        row = cursor.fetchone()
        conn.close()

    recognitions = int(row[0] or 0)
    unknown = int(row[1] or 0)
    spoofs = int(row[2] or 0)
    access_granted = recognitions
    access_denied = unknown + spoofs
    total_events = access_granted + access_denied

    return {
        "total_recognitions": recognitions,
        "total_unknown": unknown,
        "total_spoofs": spoofs,
        "access_granted": access_granted,
        "access_denied": access_denied,
        "total_events": total_events,
        "grant_rate": round((access_granted / total_events) * 100.0, 2) if total_events > 0 else 0.0,
        "deny_rate": round((access_denied / total_events) * 100.0, 2) if total_events > 0 else 0.0,
    }


def get_daily_analytics(range_preset: str = "all", start_date: str = None, end_date: str = None):
    """Returns daily counts of successful recognitions, unknown detections, and spoof attempts."""
    where_sql, params = _build_analytics_date_filter(range_preset, start_date, end_date)
    with db_lock:
        conn = get_connection()
        cursor = conn.cursor()
        cursor.execute(
            f'''
            SELECT
                substr(timestamp, 1, 10) AS day,
                COALESCE(SUM(CASE WHEN event_type = 'KNOWN' THEN 1 ELSE 0 END), 0) AS recognitions,
                COALESCE(SUM(CASE WHEN event_type = 'UNKNOWN' THEN 1 ELSE 0 END), 0) AS unknown,
                COALESCE(SUM(CASE WHEN event_type = 'SPOOF' THEN 1 ELSE 0 END), 0) AS spoofs
            FROM logs
            WHERE {where_sql}
            GROUP BY day
            ORDER BY day ASC
            ''',
            params,
        )
        rows = cursor.fetchall()
        conn.close()

    return [
        {
            "date": r[0],
            "recognitions": int(r[1] or 0),
            "unknown": int(r[2] or 0),
            "spoofs": int(r[3] or 0),
            "total": int((r[1] or 0) + (r[2] or 0) + (r[3] or 0)),
        }
        for r in rows
    ]


def get_weekly_analytics(range_preset: str = "all", start_date: str = None, end_date: str = None):
    """Returns weekly comparison counts of recognitions, unknown detections, and spoof attempts."""
    where_sql, params = _build_analytics_date_filter(range_preset, start_date, end_date)
    with db_lock:
        conn = get_connection()
        cursor = conn.cursor()
        cursor.execute(
            f'''
            SELECT
                strftime('%Y-W%W', timestamp) AS week,
                MIN(substr(timestamp, 1, 10)) AS week_start,
                MAX(substr(timestamp, 1, 10)) AS week_end,
                COALESCE(SUM(CASE WHEN event_type = 'KNOWN' THEN 1 ELSE 0 END), 0) AS recognitions,
                COALESCE(SUM(CASE WHEN event_type = 'UNKNOWN' THEN 1 ELSE 0 END), 0) AS unknown,
                COALESCE(SUM(CASE WHEN event_type = 'SPOOF' THEN 1 ELSE 0 END), 0) AS spoofs
            FROM logs
            WHERE {where_sql}
            GROUP BY week
            ORDER BY week ASC
            ''',
            params,
        )
        rows = cursor.fetchall()
        conn.close()

    return [
        {
            "week": r[0],
            "week_start": r[1],
            "week_end": r[2],
            "recognitions": int(r[3] or 0),
            "unknown": int(r[4] or 0),
            "spoofs": int(r[5] or 0),
            "total": int((r[3] or 0) + (r[4] or 0) + (r[5] or 0)),
        }
        for r in rows
    ]


def get_access_analytics(range_preset: str = "all", start_date: str = None, end_date: str = None):
    """Returns access granted vs denied metrics derived directly from structured event types."""
    summary = get_analytics_summary(range_preset, start_date, end_date)
    return {
        "access_granted": summary["access_granted"],
        "access_denied": summary["access_denied"],
        "total": summary["total_events"],
        "granted_percentage": summary["grant_rate"],
        "denied_percentage": summary["deny_rate"],
        "breakdown": {
            "known_granted": summary["total_recognitions"],
            "unknown_denied": summary["total_unknown"],
            "spoof_denied": summary["total_spoofs"],
        },
    }

# Initialize on import
init_db()