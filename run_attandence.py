"""Phase 2: take attendance for a date + subject.

The camera opens, faces are compared with the faces stored in the database:
  - face found in the database  -> student is PRESENT
  - student never recognised    -> student is ABSENT (when you press Q)

Press Q to finish. A CSV report (Present + Absent) is exported at the end.
"""
import datetime

import cv2
import face_recognition
import numpy as np

import db

THRESHOLD = 0.5       # lower = stricter. Tune between 0.45 and 0.6
CONFIRM_FRAMES = 3    # a face must be recognised 3 times in a row (avoids false positives)


def ask_date():
    today = datetime.date.today().strftime("%Y-%m-%d")
    while True:
        raw = input(f"Date YYYY-MM-DD (Enter = today {today}): ").strip()
        if not raw:
            return today
        try:
            datetime.datetime.strptime(raw, "%Y-%m-%d")
            return raw
        except ValueError:
            print("Invalid date format. Example: 2026-12-04")


def main():
    date = ask_date()
    subject = "OpenCV"

    conn = db.get_conn()
    ids, names, encodings = db.load_known(conn)
    total = db.count_students(conn)

    if not encodings:
        print("No students enrolled. Run enroll.py first.")
        return

    cap = cv2.VideoCapture(0)
    if not cap.isOpened():
        print("Cannot open camera.")
        return

    process_this_frame = True
    results = []          # list of (box, label, color)
    seen = {}             # student_id -> consecutive recognitions
    marked = set()        # students already marked present in this session

    # students already present for this date/subject (e.g. marked from enroll.py)
    for name, _, _, _, status in db.get_report(conn, date, subject):
        if status == "Present":
            sid = db.get_student_id(conn, name)
            if sid is not None:
                marked.add(sid)

    print(f"Session: {date} - {subject}. Press Q to finish.")

    while True:
        ok, frame = cap.read()
        if not ok:
            break

        if process_this_frame:  # process every 2nd frame for speed
            small = cv2.resize(frame, (0, 0), fx=0.25, fy=0.25)
            rgb_small = cv2.cvtColor(small, cv2.COLOR_BGR2RGB)
            locations = face_recognition.face_locations(rgb_small)
            faces = face_recognition.face_encodings(rgb_small, locations)

            results = []
            current = set()
            for box, face_enc in zip(locations, faces):
                distances = face_recognition.face_distance(encodings, face_enc)
                best = int(np.argmin(distances))
                if distances[best] < THRESHOLD:
                    sid, name = ids[best], names[best]
                    current.add(sid)
                    seen[sid] = seen.get(sid, 0) + 1
                    if seen[sid] >= CONFIRM_FRAMES and sid not in marked:
                        now = datetime.datetime.now()
                        db.mark_present(conn, sid, date, now.strftime("%H:%M:%S"), subject)
                        marked.add(sid)
                        print(f"Present: {name}")
                    results.append((box, name, (0, 255, 0)))
                else:
                    results.append((box, "Unknown", (0, 0, 255)))

            for sid in list(seen):          # reset counters of faces not seen now
                if sid not in current:
                    seen[sid] = 0
        process_this_frame = not process_this_frame

        for (top, right, bottom, left), label, color in results:
            top, right, bottom, left = top * 4, right * 4, bottom * 4, left * 4
            cv2.rectangle(frame, (left, top), (right, bottom), color, 2)
            cv2.putText(frame, label, (left, top - 8),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.7, color, 2)

        cv2.putText(frame, f"{date} | {subject}", (10, 30),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 0), 2)
        cv2.putText(frame, f"Present: {len(marked)} / {total}", (10, 60),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 0), 2)
        cv2.imshow("Attendance (Q = finish)", frame)
        if cv2.waitKey(1) & 0xFF == ord("q"):
            break

    cap.release()
    cv2.destroyAllWindows()

    # Everybody who was not recognised becomes ABSENT
    db.mark_absent_for_missing(conn, date, subject)

    out = f"attendance_{date}_{subject}.csv"
    rows = db.export_csv(conn, out, date, subject)

    print("\n===== Report =====")
    for name, d, t, subj, status in rows:
        print(f"{name:20s} {status:8s} {t}")
    present = sum(1 for r in rows if r[4] == "Present")
    print(f"\nPresent: {present} | Absent: {len(rows) - present}")
    print(f"Report saved to {out}")


if __name__ == "__main__":
    main()
