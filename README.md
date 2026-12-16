# FaceAttend AI — Facial Recognition Attendance System

Modern SaaS web dashboard built on top of your existing Python + OpenCV + `face_recognition` + SQLite (`attendance.db`) project.

## Preserved Existing Files
- `db.py` — Core SQLite schema and helper functions (`students`, `encodings`, `attendance`)
- `enroll.py` — CLI Phase 1 student webcam enrollment
- `run_attandence.py` — CLI Phase 2 real-time attendance capture
- `report.py` — CLI attendance report viewer & CSV exporter
- `attendance.py` — Standalone `known_faces/` CSV script
- `attendance.db` — SQLite database

## New Web & UI Architecture
- `backend/db_service.py` — Non-breaking extensions on `db.py` (optional student metadata, `settings` table, dashboard analytics)
- `backend/recognition_service.py` — Real-time `face_recognition` engine supporting Browser Webcam, Server OpenCV stream, and Photo Scan
- `backend/main.py` — FastAPI REST & MJPEG streaming server + SPA static hosting
- `frontend/` — React + Tailwind CSS SaaS dashboard (`Dashboard`, `Face Recognition`, `Students`, `Attendance Records`, `Settings`)

## Running the Web Dashboard
```powershell
& "C:\Users\hp\Downloads\python.exe" start_web.py
```
Then open `http://127.0.0.1:8000` in your browser.
