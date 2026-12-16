"""Phase 1: register students (or mark them present if they already exist).

- New name + new face     -> student is added to the database.
- Name already exists     -> student is marked PRESENT for the chosen date.
- Face already exists     -> the owner of that face is marked PRESENT
                             (no duplicate student is created).

Controls: SPACE = capture a photo, Q = finish.
Tip: take 5-10 photos with different angles and lighting.
"""
import datetime

import cv2
import face_recognition
import numpy as np

import db

THRESHOLD = 0.5  # same value as in run_attandence.py


def main():
    name = input("Student name: ").strip()
    if not name:
        print("Name is required.")
        return
    subject = "OpenCV"

    now = datetime.datetime.now()
    date, time_ = now.strftime("%Y-%m-%d"), now.strftime("%H:%M:%S")

    conn = db.get_conn()
    student_id = db.get_student_id(conn, name)

    # ---- Case 1: the name already exists -> mark present
    if student_id is not None:
        if db.mark_present(conn, student_id, date, time_, subject):
            print(f"'{name}' already exists -> marked PRESENT ({date} {time_}, {subject}).")
        else:
            print(f"'{name}' already exists and is already PRESENT today ({subject}).")
        if input("Add more photos for this student? (y/n): ").strip().lower() != "y":
            return

    ids, names, known = db.load_known(conn)

    cap = cv2.VideoCapture(0)
    if not cap.isOpened():
        print("Cannot open camera.")
        return

    count = 0
    duplicate = False
    print("Press SPACE to capture, Q to finish.")

    while True:
        ok, frame = cap.read()
        if not ok:
            print("Cannot read from camera.")
            break

        cv2.putText(frame, f"{name} - captured: {count}", (10, 30),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 255, 0), 2)
        cv2.imshow("Enroll", frame)
        key = cv2.waitKey(1) & 0xFF

        if key == ord(" "):
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            locations = face_recognition.face_locations(rgb)
            if len(locations) != 1:
                print(f"Found {len(locations)} faces. Need exactly 1. Try again.")
                continue
            encoding = face_recognition.face_encodings(rgb, locations)[0]

            # ---- Case 2: this face already exists under another student
            if known:
                distances = face_recognition.face_distance(known, encoding)
                best = int(np.argmin(distances))
                if distances[best] < THRESHOLD and ids[best] != student_id:
                    owner_id, owner = ids[best], names[best]
                    now = datetime.datetime.now()
                    db.mark_present(conn, owner_id, now.strftime("%Y-%m-%d"),
                                    now.strftime("%H:%M:%S"), subject)
                    print(f"This face already exists as '{owner}' -> marked PRESENT. "
                          f"No new student created.")
                    duplicate = True
                    break

            # ---- Case 3: new student -> create it on the first valid photo
            if student_id is None:
                student_id = db.add_student(conn, name)
            db.add_encoding(conn, student_id, encoding)
            count += 1
            print(f"Saved photo {count}")
        elif key == ord("q"):
            break

    cap.release()
    cv2.destroyAllWindows()
    if not duplicate:
        print(f"Done. {count} photos saved for {name}.")


if __name__ == "__main__":
    main()
