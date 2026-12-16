"""Database service extending db.py with non-breaking SaaS features."""
import csv
import datetime
import io
import os
import sqlite3
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np

import db

BASE_DIR = Path(__file__).resolve().parent.parent
DB_FILE = BASE_DIR / "attendance.db"
PHOTOS_DIR = BASE_DIR / "student_photos"
PHOTOS_DIR.mkdir(parents=True, exist_ok=True)

# Single fixed subject used across the entire application
FIXED_SUBJECT = "OpenCV"

# Point db.py at the project root attendance.db regardless of CWD
db.DB_PATH = str(DB_FILE)

DEFAULT_SETTINGS: Dict[str, str] = {
    "camera_index": "0",
    "tolerance": "0.5",
    "confirm_frames": "3",
    "frame_scale": "0.25",
    "default_subject": FIXED_SUBJECT,
    "auto_mark_absent": "true",
    "institution_name": "FaceAttend AI",
    "admin_name": "System Admin",
    "admin_email": "admin@faceattend.ai",
}


def get_connection() -> sqlite3.Connection:
    """Return a SQLite connection initialized with base and extended schemas."""
    conn = db.get_conn()
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")

    cols = {r[1] for r in conn.execute("PRAGMA table_info(students)")}
    migrations = [
        ("student_code", "TEXT DEFAULT ''"),
        ("email", "TEXT DEFAULT ''"),
        ("department", "TEXT DEFAULT ''"),
        ("photo_path", "TEXT DEFAULT ''"),
        ("created_at", "TEXT DEFAULT ''"),
    ]
    for col_name, col_def in migrations:
        if col_name not in cols:
            conn.execute(f"ALTER TABLE students ADD COLUMN {col_name} {col_def}")

    conn.execute(
        """CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        )"""
    )
    for key, value in DEFAULT_SETTINGS.items():
        conn.execute(
            "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
            (key, value),
        )

    # Backfill student_code for legacy rows created via CLI enroll.py
    rows = conn.execute(
        "SELECT id, student_code, created_at FROM students"
    ).fetchall()
    today_iso = datetime.date.today().isoformat()
    for row in rows:
        if not row["student_code"]:
            conn.execute(
                "UPDATE students SET student_code = ? WHERE id = ?",
                (f"STU-{row['id']:04d}", row["id"]),
            )
        if not row["created_at"]:
            conn.execute(
                "UPDATE students SET created_at = ? WHERE id = ?",
                (today_iso, row["id"]),
            )

    conn.commit()
    return conn


def _photo_url(photo_path: str) -> str:
    if not photo_path:
        return ""
    filename = os.path.basename(photo_path)
    if (PHOTOS_DIR / filename).is_file():
        return f"/photos/{filename}"
    return ""


# ------------------------------------------------------------------ Settings
def get_settings() -> Dict[str, Any]:
    conn = get_connection()
    try:
        rows = conn.execute("SELECT key, value FROM settings").fetchall()
        raw = {r["key"]: r["value"] for r in rows}
        return {
            "camera_index": int(raw.get("camera_index", 0)),
            "tolerance": float(raw.get("tolerance", 0.5)),
            "confirm_frames": int(raw.get("confirm_frames", 3)),
            "frame_scale": float(raw.get("frame_scale", 0.25)),
            "default_subject": FIXED_SUBJECT,
            "auto_mark_absent": raw.get("auto_mark_absent", "true").lower() == "true",
            "institution_name": raw.get("institution_name", "FaceAttend AI"),
            "admin_name": raw.get("admin_name", "System Admin"),
            "admin_email": raw.get("admin_email", "admin@faceattend.ai"),
        }
    finally:
        conn.close()


def update_settings(payload: Dict[str, Any]) -> Dict[str, Any]:
    conn = get_connection()
    try:
        for key, value in payload.items():
            if key in DEFAULT_SETTINGS:
                if isinstance(value, bool):
                    str_val = "true" if value else "false"
                else:
                    str_val = str(value)
                conn.execute(
                    "INSERT INTO settings (key, value) VALUES (?, ?) "
                    "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    (key, str_val),
                )
        conn.commit()
    finally:
        conn.close()
    return get_settings()


# ------------------------------------------------------------------ Students
def list_students(
    search: str = "", department: str = ""
) -> List[Dict[str, Any]]:
    conn = get_connection()
    try:
        query = """
            SELECT
                s.id,
                s.name,
                s.student_code,
                s.email,
                s.department,
                s.photo_path,
                s.created_at,
                (SELECT COUNT(*) FROM encodings e WHERE e.student_id = s.id) AS encodings_count,
                (SELECT COUNT(*) FROM attendance a WHERE a.student_id = s.id AND a.status = 'Present') AS present_count
            FROM students s
            WHERE 1=1
        """
        params: List[Any] = []
        if search.strip():
            like = f"%{search.strip()}%"
            query += " AND (s.name LIKE ? OR s.student_code LIKE ? OR s.email LIKE ?)"
            params.extend([like, like, like])
        if department.strip():
            query += " AND s.department = ?"
            params.append(department.strip())
        query += " ORDER BY s.id DESC"

        rows = conn.execute(query, params).fetchall()
        return [
            {
                "id": r["id"],
                "name": r["name"],
                "student_code": r["student_code"] or f"STU-{r['id']:04d}",
                "email": r["email"] or "",
                "department": r["department"] or "",
                "photo_url": _photo_url(r["photo_path"] or ""),
                "created_at": r["created_at"] or "",
                "encodings_count": r["encodings_count"],
                "present_count": r["present_count"],
            }
            for r in rows
        ]
    finally:
        conn.close()


def get_student(student_id: int) -> Optional[Dict[str, Any]]:
    conn = get_connection()
    try:
        r = conn.execute(
            """SELECT s.*,
                      (SELECT COUNT(*) FROM encodings e WHERE e.student_id = s.id) AS encodings_count
               FROM students s WHERE s.id = ?""",
            (student_id,),
        ).fetchone()
        if not r:
            return None
        history = conn.execute(
            """SELECT id, date, time, subject, status
               FROM attendance WHERE student_id = ?
               ORDER BY date DESC, time DESC LIMIT 30""",
            (student_id,),
        ).fetchall()
        return {
            "id": r["id"],
            "name": r["name"],
            "student_code": r["student_code"] or f"STU-{r['id']:04d}",
            "email": r["email"] or "",
            "department": r["department"] or "",
            "photo_url": _photo_url(r["photo_path"] or ""),
            "created_at": r["created_at"] or "",
            "encodings_count": r["encodings_count"],
            "history": [dict(h) for h in history],
        }
    finally:
        conn.close()


def create_student(
    name: str,
    student_code: str = "",
    email: str = "",
    department: str = "",
) -> Dict[str, Any]:
    clean_name = name.strip()
    if not clean_name:
        raise ValueError("Student name is required.")
    conn = get_connection()
    try:
        existing = conn.execute(
            "SELECT id FROM students WHERE LOWER(name) = LOWER(?)",
            (clean_name,),
        ).fetchone()
        if existing:
            raise ValueError(f"A student named '{clean_name}' already exists.")

        today_iso = datetime.date.today().isoformat()
        cur = conn.execute(
            """INSERT INTO students (name, student_code, email, department, created_at)
               VALUES (?, ?, ?, ?, ?)""",
            (clean_name, student_code.strip(), email.strip(), department.strip(), today_iso),
        )
        sid = cur.lastrowid
        if not student_code.strip():
            conn.execute(
                "UPDATE students SET student_code = ? WHERE id = ?",
                (f"STU-{sid:04d}", sid),
            )
        conn.commit()
    finally:
        conn.close()
    return get_student(sid)  # type: ignore[return-value]


def update_student(
    student_id: int,
    name: Optional[str] = None,
    student_code: Optional[str] = None,
    email: Optional[str] = None,
    department: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    conn = get_connection()
    try:
        row = conn.execute("SELECT * FROM students WHERE id = ?", (student_id,)).fetchone()
        if not row:
            return None
        new_name = name.strip() if name is not None and name.strip() else row["name"]
        if new_name != row["name"]:
            conflict = conn.execute(
                "SELECT id FROM students WHERE LOWER(name) = LOWER(?) AND id != ?",
                (new_name, student_id),
            ).fetchone()
            if conflict:
                raise ValueError(f"Another student named '{new_name}' already exists.")
        conn.execute(
            """UPDATE students
               SET name = ?, student_code = ?, email = ?, department = ?
               WHERE id = ?""",
            (
                new_name,
                student_code.strip() if student_code is not None else (row["student_code"] or ""),
                email.strip() if email is not None else (row["email"] or ""),
                department.strip() if department is not None else (row["department"] or ""),
                student_id,
            ),
        )
        conn.commit()
    finally:
        conn.close()
    return get_student(student_id)


def set_student_photo(student_id: int, filename: str) -> None:
    conn = get_connection()
    try:
        conn.execute(
            "UPDATE students SET photo_path = ? WHERE id = ?",
            (filename, student_id),
        )
        conn.commit()
    finally:
        conn.close()


def delete_student(student_id: int) -> bool:
    conn = get_connection()
    try:
        row = conn.execute(
            "SELECT photo_path FROM students WHERE id = ?", (student_id,)
        ).fetchone()
        if not row:
            return False
        photo = row["photo_path"] or ""
        conn.execute("DELETE FROM encodings WHERE student_id = ?", (student_id,))
        conn.execute("DELETE FROM attendance WHERE student_id = ?", (student_id,))
        conn.execute("DELETE FROM students WHERE id = ?", (student_id,))
        conn.commit()
        if photo:
            p = PHOTOS_DIR / os.path.basename(photo)
            if p.is_file():
                p.unlink(missing_ok=True)
        return True
    finally:
        conn.close()


def clear_student_encodings(student_id: int) -> int:
    conn = get_connection()
    try:
        cur = conn.execute("DELETE FROM encodings WHERE student_id = ?", (student_id,))
        conn.commit()
        return cur.rowcount
    finally:
        conn.close()


# ---------------------------------------------------------------- Attendance
def list_subjects() -> List[str]:
    return [FIXED_SUBJECT]


def list_departments() -> List[str]:
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT DISTINCT department FROM students WHERE department != '' ORDER BY department"
        ).fetchall()
        return [r["department"] for r in rows]
    finally:
        conn.close()


def get_attendance_records(
    date: str = "",
    subject: str = "",
    search: str = "",
    status: str = "",
) -> List[Dict[str, Any]]:
    target_date = date.strip() or datetime.date.today().strftime("%Y-%m-%d")
    conn = get_connection()
    try:
        query = """
            SELECT
                a.id,
                a.student_id,
                s.name AS student_name,
                s.student_code,
                s.department,
                s.photo_path,
                a.date,
                a.time,
                a.subject,
                a.status
            FROM attendance a
            JOIN students s ON s.id = a.student_id
            WHERE a.subject = ? AND a.date = ?
        """
        params: List[Any] = [FIXED_SUBJECT, target_date]
        if status.strip():
            query += " AND a.status = ?"
            params.append(status.strip())
        if search.strip():
            like = f"%{search.strip()}%"
            query += " AND (s.name LIKE ? OR s.student_code LIKE ?)"
            params.extend([like, like])
        query += " ORDER BY a.time DESC, s.name ASC"

        rows = conn.execute(query, params).fetchall()
        return [
            {
                "id": r["id"],
                "student_id": r["student_id"],
                "student_name": r["student_name"],
                "student_code": r["student_code"] or f"STU-{r['student_id']:04d}",
                "department": r["department"] or "",
                "photo_url": _photo_url(r["photo_path"] or ""),
                "date": r["date"],
                "time": r["time"],
                "subject": r["subject"],
                "status": r["status"],
            }
            for r in rows
        ]
    finally:
        conn.close()


def get_session_attendance_map(date: str, subject: str = FIXED_SUBJECT) -> Dict[int, Dict[str, str]]:
    """Return {student_id: {'status': ..., 'time': ...}} for a given date under FIXED_SUBJECT."""
    conn = get_connection()
    try:
        rows = conn.execute(
            """SELECT student_id, status, time FROM attendance
               WHERE date = ? AND subject = ?""",
            (date, FIXED_SUBJECT),
        ).fetchall()
        return {r["student_id"]: {"status": r["status"], "time": r["time"]} for r in rows}
    finally:
        conn.close()


def mark_present_for_session(
    student_id: int, date: str, time_str: str, subject: str = FIXED_SUBJECT
) -> Dict[str, Any]:
    """Mark a student Present once per (student, date, FIXED_SUBJECT). Never duplicates or overwrites."""
    conn = get_connection()
    try:
        row = conn.execute(
            """SELECT id, status, time FROM attendance
               WHERE student_id = ? AND date = ? AND subject = ?""",
            (student_id, date, FIXED_SUBJECT),
        ).fetchone()
        if row is not None:
            return {
                "newly_marked": False,
                "status": row["status"],
                "time": row["time"],
            }
        conn.execute(
            """INSERT INTO attendance (student_id, date, time, subject, status)
               VALUES (?, ?, ?, ?, 'Present')""",
            (student_id, date, time_str, FIXED_SUBJECT),
        )
        conn.commit()
        return {
            "newly_marked": True,
            "status": "Present",
            "time": time_str,
        }
    finally:
        conn.close()


def mark_attendance_status(
    student_id: int, date: str, subject: str, status: str
) -> Dict[str, Any]:
    if status not in ("Present", "Absent"):
        raise ValueError("Status must be 'Present' or 'Absent'.")
    now_time = datetime.datetime.now().strftime("%H:%M:%S")
    conn = get_connection()
    try:
        row = conn.execute(
            "SELECT id FROM attendance WHERE student_id = ? AND date = ? AND subject = ?",
            (student_id, date, FIXED_SUBJECT),
        ).fetchone()
        if row:
            conn.execute(
                "UPDATE attendance SET status = ?, time = ? WHERE id = ?",
                (status, now_time, row["id"]),
            )
        else:
            conn.execute(
                """INSERT INTO attendance (student_id, date, time, subject, status)
                   VALUES (?, ?, ?, ?, ?)""",
                (student_id, date, now_time, FIXED_SUBJECT, status),
            )
        conn.commit()
    finally:
        conn.close()
    return {"student_id": student_id, "date": date, "subject": FIXED_SUBJECT, "status": status, "time": now_time}


def finalize_session_absent(date: str, subject: str = FIXED_SUBJECT) -> Dict[str, Any]:
    """Mark every enrolled student without any record for this date/FIXED_SUBJECT as Absent once, with timestamp."""
    now_time = datetime.datetime.now().strftime("%H:%M:%S")
    conn = get_connection()
    try:
        missing = conn.execute(
            """SELECT id FROM students s
               WHERE NOT EXISTS (
                   SELECT 1 FROM attendance a
                   WHERE a.student_id = s.id
                     AND a.date = ?
                     AND a.subject = ?
               )""",
            (date, FIXED_SUBJECT),
        ).fetchall()
        for row in missing:
            conn.execute(
                """INSERT OR IGNORE INTO attendance (student_id, date, time, subject, status)
                   VALUES (?, ?, ?, ?, 'Absent')""",
                (row["id"], date, now_time, FIXED_SUBJECT),
            )
        conn.commit()
        return {"absent_marked": len(missing), "time": now_time}
    finally:
        conn.close()


def export_csv_content(date: str = "", subject: str = FIXED_SUBJECT) -> str:
    """Export matching single-day FIXED_SUBJECT records using the exact Name,Date,Time,Subject,Status schema."""
    target_date = date.strip() or datetime.date.today().strftime("%Y-%m-%d")
    records = get_attendance_records(date=target_date, subject=FIXED_SUBJECT)
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Name", "Date", "Time", "Subject", "Status"])
    for r in records:
        writer.writerow([r["student_name"], r["date"], r["time"], r["subject"], r["status"]])
    return "\ufeff" + buf.getvalue()


def get_dashboard_stats(date: Optional[str] = None, subject: str = "") -> Dict[str, Any]:
    target_date = date or datetime.date.today().strftime("%Y-%m-%d")
    conn = get_connection()
    try:
        total_students = db.count_students(conn)
        total_encodings = conn.execute("SELECT COUNT(*) FROM encodings").fetchone()[0]

        if subject.strip():
            present_today = conn.execute(
                """SELECT COUNT(DISTINCT student_id) FROM attendance
                   WHERE date = ? AND subject = ? AND status = 'Present'""",
                (target_date, subject.strip()),
            ).fetchone()[0]
            explicit_absent = conn.execute(
                """SELECT COUNT(DISTINCT student_id) FROM attendance
                   WHERE date = ? AND subject = ? AND status = 'Absent'""",
                (target_date, subject.strip()),
            ).fetchone()[0]
        else:
            present_today = conn.execute(
                """SELECT COUNT(DISTINCT student_id) FROM attendance
                   WHERE date = ? AND status = 'Present'""",
                (target_date,),
            ).fetchone()[0]
            explicit_absent = conn.execute(
                """SELECT COUNT(DISTINCT student_id) FROM attendance
                   WHERE date = ? AND status = 'Absent'""",
                (target_date,),
            ).fetchone()[0]

        # Students not marked present today are considered absent/pending
        absent_today = max(total_students - present_today, explicit_absent)
        attendance_rate = round((present_today / total_students) * 100, 1) if total_students > 0 else 0.0

        # 7-day trend ending on target_date
        end_dt = datetime.date.fromisoformat(target_date)
        trend = []
        for offset in range(6, -1, -1):
            d = (end_dt - datetime.timedelta(days=offset)).isoformat()
            p_cnt = conn.execute(
                "SELECT COUNT(DISTINCT student_id) FROM attendance WHERE date = ? AND status = 'Present'",
                (d,),
            ).fetchone()[0]
            a_cnt = conn.execute(
                "SELECT COUNT(DISTINCT student_id) FROM attendance WHERE date = ? AND status = 'Absent'",
                (d,),
            ).fetchone()[0]
            trend.append(
                {
                    "date": d,
                    "label": (end_dt - datetime.timedelta(days=offset)).strftime("%b %d"),
                    "present": p_cnt,
                    "absent": a_cnt if a_cnt > 0 else (max(total_students - p_cnt, 0) if p_cnt > 0 else 0),
                }
            )

        # Subject breakdown
        subj_rows = conn.execute(
            """SELECT subject,
                      SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) AS present,
                      SUM(CASE WHEN status = 'Absent' THEN 1 ELSE 0 END) AS absent
               FROM attendance
               GROUP BY subject
               ORDER BY (present + absent) DESC
               LIMIT 6"""
        ).fetchall()
        subjects_chart = [
            {"subject": r["subject"], "present": r["present"], "absent": r["absent"]}
            for r in subj_rows
        ]

        # Recent activity (latest 8 records)
        recent = get_attendance_records()[:8]

        return {
            "date": target_date,
            "total_students": total_students,
            "total_encodings": total_encodings,
            "present_today": present_today,
            "absent_today": absent_today,
            "attendance_rate": attendance_rate,
            "trend": trend,
            "subjects_chart": subjects_chart,
            "recent_activity": recent,
        }
    finally:
        conn.close()
