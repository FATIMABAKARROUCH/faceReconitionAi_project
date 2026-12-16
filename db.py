import csv
import sqlite3

import numpy as np

DB_PATH = "attendance.db"


def get_conn():
    conn = sqlite3.connect(DB_PATH)
    conn.execute("""CREATE TABLE IF NOT EXISTS students (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE NOT NULL)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS encodings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        student_id INTEGER NOT NULL,
        encoding BLOB NOT NULL,
        FOREIGN KEY (student_id) REFERENCES students(id))""")
    conn.execute("""CREATE TABLE IF NOT EXISTS attendance (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        student_id INTEGER NOT NULL,
        date TEXT NOT NULL,
        time TEXT NOT NULL,
        subject TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'Present',
        UNIQUE (student_id, date, subject),
        FOREIGN KEY (student_id) REFERENCES students(id))""")

    # Migration: old databases do not have the "status" column
    cols = [r[1] for r in conn.execute("PRAGMA table_info(attendance)")]
    if "status" not in cols:
        conn.execute("ALTER TABLE attendance ADD COLUMN status TEXT NOT NULL DEFAULT 'Present'")
    conn.commit()
    return conn


# ---------------------------------------------------------------- students
def get_student_id(conn, name):
    """Return the student id, or None if the name does not exist."""
    row = conn.execute("SELECT id FROM students WHERE name = ?", (name,)).fetchone()
    return row[0] if row else None


def add_student(conn, name):
    conn.execute("INSERT OR IGNORE INTO students (name) VALUES (?)", (name,))
    conn.commit()
    return get_student_id(conn, name)


def add_encoding(conn, student_id, encoding):
    conn.execute("INSERT INTO encodings (student_id, encoding) VALUES (?, ?)",
                 (student_id, encoding.astype(np.float64).tobytes()))
    conn.commit()


def load_known(conn):
    """Return (ids, names, encodings) for all enrolled students."""
    rows = conn.execute("""SELECT s.id, s.name, e.encoding
                           FROM encodings e JOIN students s ON s.id = e.student_id""").fetchall()
    ids = [r[0] for r in rows]
    names = [r[1] for r in rows]
    encs = [np.frombuffer(r[2], dtype=np.float64) for r in rows]
    return ids, names, encs


def count_students(conn):
    return conn.execute("SELECT COUNT(*) FROM students").fetchone()[0]


# -------------------------------------------------------------- attendance
def mark_present(conn, student_id, date, time, subject):
    """Mark a student Present. Returns True if newly marked (or changed
    from Absent to Present), False if he was already Present."""
    row = conn.execute("""SELECT id, status FROM attendance
                          WHERE student_id = ? AND date = ? AND subject = ?""",
                       (student_id, date, subject)).fetchone()
    if row is None:
        conn.execute("""INSERT INTO attendance (student_id, date, time, subject, status)
                        VALUES (?, ?, ?, ?, 'Present')""",
                     (student_id, date, time, subject))
        conn.commit()
        return True
    if row[1] != "Present":
        conn.execute("UPDATE attendance SET status = 'Present', time = ? WHERE id = ?",
                     (time, row[0]))
        conn.commit()
        return True
    return False


def mark_absent_for_missing(conn, date, subject):
    """Every enrolled student without a record for this date/subject
    becomes Absent. Returns the number of students marked absent."""
    cur = conn.execute("""INSERT OR IGNORE INTO attendance (student_id, date, time, subject, status)
                          SELECT id, ?, '-', ?, 'Absent' FROM students""", (date, subject))
    conn.commit()
    return cur.rowcount


def get_report(conn, date, subject):
    """List of (name, date, time, subject, status) for a given date/subject."""
    return conn.execute("""SELECT s.name, a.date, a.time, a.subject, a.status
                           FROM attendance a JOIN students s ON s.id = a.student_id
                           WHERE a.date = ? AND a.subject = ?
                           ORDER BY a.status DESC, s.name""", (date, subject)).fetchall()


def export_csv(conn, path, date, subject):
    rows = get_report(conn, date, subject)
    with open(path, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["Name", "Date", "Time", "Subject", "Status"])
        w.writerows(rows)
    return rows
