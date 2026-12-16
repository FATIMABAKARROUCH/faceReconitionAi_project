"""
Facial Recognition Attendance System
------------------------------------
1. Put one clear photo per person in the folder  known_faces/
   (file name = person's name, e.g. known_faces/Ahmed.jpg)
2. Run:  python attendance.py
3. Press  q  in the camera window to quit.

Attendance is saved to  attendance_YYYY-MM-DD.csv  (one file per day).
"""

import csv
import os
from datetime import datetime

import cv2
import face_recognition
import numpy as np

KNOWN_FACES_DIR = "known_faces"
CAMERA_INDEX = 0          # 0 = default webcam, 1 = external camera
TOLERANCE = 0.5           # lower = stricter matching (0.4 - 0.6 is typical)
SCALE = 0.25              # resize factor to speed up processing


def load_known_faces(folder):
    """Load every image in the folder and compute its face encoding."""
    encodings, names = [], []
    if not os.path.isdir(folder):
        os.makedirs(folder)
        print(f"[!] Folder '{folder}' created. Add photos and run again.")
        return encodings, names

    for filename in os.listdir(folder):
        if not filename.lower().endswith((".jpg", ".jpeg", ".png")):
            continue
        image = face_recognition.load_image_file(os.path.join(folder, filename))
        faces = face_recognition.face_encodings(image)
        if not faces:
            print(f"[!] No face found in {filename}, skipped.")
            continue
        encodings.append(faces[0])
        names.append(os.path.splitext(filename)[0])
        print(f"[+] Loaded: {names[-1]}")
    return encodings, names


def get_csv_path():
    """CSV file named with today's date."""
    return f"attendance_{datetime.now().strftime('%Y-%m-%d')}.csv"


def load_already_marked(csv_path):
    """Names already written today (avoid duplicates after restart)."""
    marked = set()
    if os.path.isfile(csv_path):
        with open(csv_path, newline="", encoding="utf-8") as f:
            reader = csv.reader(f)
            next(reader, None)  # skip header
            for row in reader:
                if row:
                    marked.add(row[0])
    return marked


def mark_attendance(csv_path, name):
    """Append a row: name, time."""
    new_file = not os.path.isfile(csv_path)
    with open(csv_path, "a", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        if new_file:
            writer.writerow(["Name", "Time"])
        writer.writerow([name, datetime.now().strftime("%H:%M:%S")])
    print(f"[✓] {name} marked present at {datetime.now().strftime('%H:%M:%S')}")


def main():
    known_encodings, known_names = load_known_faces(KNOWN_FACES_DIR)
    if not known_encodings:
        print("No known faces loaded. Exiting.")
        return

    csv_path = get_csv_path()
    marked = load_already_marked(csv_path)

    cap = cv2.VideoCapture(CAMERA_INDEX)
    if not cap.isOpened():
        print("Cannot open camera.")
        return

    while True:
        ok, frame = cap.read()
        if not ok:
            break

        small = cv2.resize(frame, (0, 0), fx=SCALE, fy=SCALE)
        rgb_small = cv2.cvtColor(small, cv2.COLOR_BGR2RGB)

        locations = face_recognition.face_locations(rgb_small)
        encodings = face_recognition.face_encodings(rgb_small, locations)

        for encoding, (top, right, bottom, left) in zip(encodings, locations):
            distances = face_recognition.face_distance(known_encodings, encoding)
            best = int(np.argmin(distances))

            if distances[best] <= TOLERANCE:
                name = known_names[best]
                color = (0, 200, 0)
                if name not in marked:
                    mark_attendance(csv_path, name)
                    marked.add(name)
            else:
                name = "Unknown"
                color = (0, 0, 255)

            # scale coordinates back to the original frame size
            k = int(1 / SCALE)
            top, right, bottom, left = top * k, right * k, bottom * k, left * k
            cv2.rectangle(frame, (left, top), (right, bottom), color, 2)
            cv2.rectangle(frame, (left, bottom - 30), (right, bottom), color, cv2.FILLED)
            cv2.putText(frame, name, (left + 6, bottom - 8),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)

        cv2.imshow("Attendance System (press q to quit)", frame)
        if cv2.waitKey(1) & 0xFF == ord("q"):
            break

    cap.release()
    cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
