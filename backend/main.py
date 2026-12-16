"""FastAPI application for FaceAttend AI — integrates with db.py and face_recognition."""
import datetime
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from backend import db_service
from backend.recognition_service import (
    engine,
    enroll_face_from_bytes,
    register_student_with_photo,
)

BASE_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIST = BASE_DIR / "frontend" / "dist"

app = FastAPI(title="FaceAttend AI API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Serve saved student profile photos
app.mount("/photos", StaticFiles(directory=str(db_service.PHOTOS_DIR)), name="photos")


# ------------------------------------------------------------------ Schemas
class StudentCreate(BaseModel):
    name: str
    student_code: str = ""
    email: str = ""
    department: str = ""


class StudentUpdate(BaseModel):
    name: Optional[str] = None
    student_code: Optional[str] = None
    email: Optional[str] = None
    department: Optional[str] = None


class RecognitionStartRequest(BaseModel):
    date: Optional[str] = None
    subject: str = db_service.FIXED_SUBJECT
    camera_index: Optional[int] = None


class RecognitionStopRequest(BaseModel):
    mark_absent: bool = False


class FinalizeSessionRequest(BaseModel):
    date: str
    subject: str = db_service.FIXED_SUBJECT


class ManualAttendanceRequest(BaseModel):
    student_id: int
    date: str
    subject: str = db_service.FIXED_SUBJECT
    status: str


class SettingsUpdate(BaseModel):
    camera_index: Optional[int] = None
    tolerance: Optional[float] = None
    confirm_frames: Optional[int] = None
    frame_scale: Optional[float] = None
    default_subject: Optional[str] = None
    auto_mark_absent: Optional[bool] = None
    institution_name: Optional[str] = None
    admin_name: Optional[str] = None
    admin_email: Optional[str] = None


# ------------------------------------------------------------------ Health & Dashboard
@app.get("/api/health")
def health():
    return {"status": "ok", "database": str(db_service.DB_FILE)}


@app.get("/api/dashboard")
def get_dashboard(
    date: Optional[str] = Query(default=None),
    subject: str = Query(default=""),
):
    return {
        "stats": db_service.get_dashboard_stats(date=date, subject=subject),
        "subjects": db_service.list_subjects(),
        "settings": db_service.get_settings(),
    }


# ------------------------------------------------------------------ Students
@app.get("/api/students")
def list_students(search: str = "", department: str = ""):
    return {
        "students": db_service.list_students(search=search, department=department),
        "departments": db_service.list_departments(),
    }


@app.get("/api/students/{student_id}")
def get_student(student_id: int):
    student = db_service.get_student(student_id)
    if not student:
        raise HTTPException(status_code=404, detail="Student not found.")
    return student


@app.post("/api/students")
def create_student(payload: StudentCreate):
    try:
        return db_service.create_student(
            name=payload.name,
            student_code=payload.student_code,
            email=payload.email,
            department=payload.department,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/students/with-photo")
async def create_student_with_photo(
    name: str = Form(...),
    student_code: str = Form(default=""),
    email: str = Form(default=""),
    department: str = Form(default=""),
    file: Optional[UploadFile] = File(default=None),
):
    image_bytes = await file.read() if file is not None else None
    if image_bytes is not None and len(image_bytes) == 0:
        image_bytes = None
    try:
        return register_student_with_photo(
            name=name,
            image_bytes=image_bytes,
            student_code=student_code,
            email=email,
            department=department,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.put("/api/students/{student_id}")
def update_student(student_id: int, payload: StudentUpdate):
    try:
        updated = db_service.update_student(
            student_id=student_id,
            name=payload.name,
            student_code=payload.student_code,
            email=payload.email,
            department=payload.department,
        )
        if not updated:
            raise HTTPException(status_code=404, detail="Student not found.")
        return updated
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.delete("/api/students/{student_id}")
def delete_student(student_id: int):
    if not db_service.delete_student(student_id):
        raise HTTPException(status_code=404, detail="Student not found.")
    return {"deleted": True, "student_id": student_id}


@app.post("/api/students/{student_id}/enroll-face")
async def enroll_student_face(
    student_id: int,
    file: UploadFile = File(...),
    set_photo: bool = Form(default=True),
):
    image_bytes = await file.read()
    try:
        return enroll_face_from_bytes(student_id, image_bytes, set_as_profile_photo=set_photo)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/students/{student_id}/enroll-from-camera")
def enroll_student_from_camera(student_id: int, camera_index: Optional[int] = None):
    try:
        frame_bytes = engine.capture_server_snapshot(camera_index=camera_index)
        return enroll_face_from_bytes(student_id, frame_bytes, set_as_profile_photo=True)
    except (ValueError, RuntimeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.delete("/api/students/{student_id}/encodings")
def clear_encodings(student_id: int):
    count = db_service.clear_student_encodings(student_id)
    return {"cleared": count, "student_id": student_id}


# ------------------------------------------------------------------ Recognition & Camera
@app.get("/api/recognition/status")
def recognition_status(
    date: Optional[str] = Query(default=None),
    subject: Optional[str] = Query(default=None),
):
    return engine.get_status(date=date, subject=subject)


@app.post("/api/recognition/start")
def recognition_start(payload: RecognitionStartRequest):
    date = payload.date or datetime.date.today().strftime("%Y-%m-%d")
    return engine.start_server_camera(date=date, subject=db_service.FIXED_SUBJECT, camera_index=payload.camera_index)


@app.post("/api/recognition/stop")
def recognition_stop(payload: RecognitionStopRequest):
    return engine.stop_server_camera(mark_absent=payload.mark_absent)


@app.post("/api/recognition/finalize")
def recognition_finalize(payload: FinalizeSessionRequest):
    subj = db_service.FIXED_SUBJECT
    res = db_service.finalize_session_absent(payload.date, subj)
    records = db_service.get_attendance_records(date=payload.date, subject=subj)
    present_count = sum(1 for r in records if r["status"] == "Present")
    total_absent = sum(1 for r in records if r["status"] == "Absent")
    return {
        "absent_marked": res["absent_marked"],
        "finalized_time": res["time"],
        "present_count": present_count,
        "total_absent": total_absent,
        "total_students": len(records),
        "date": payload.date,
        "subject": subj,
    }


@app.post("/api/recognition/analyze-frame")
async def analyze_frame(
    file: UploadFile = File(...),
    date: str = Form(default=""),
    subject: str = Form(default=db_service.FIXED_SUBJECT),
    use_confirm_frames: bool = Form(default=True),
):
    target_date = date.strip() or datetime.date.today().strftime("%Y-%m-%d")
    image_bytes = await file.read()
    try:
        return engine.analyze_image_bytes(
            image_bytes=image_bytes,
            date=target_date,
            subject=db_service.FIXED_SUBJECT,
            use_confirm_frames=use_confirm_frames,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.get("/api/camera/stream")
def camera_stream():
    status = engine.get_status()
    if not status["running"]:
        raise HTTPException(status_code=409, detail="Camera session is not running.")
    return StreamingResponse(
        engine.mjpeg_generator(),
        media_type="multipart/x-mixed-replace; boundary=frame",
    )


@app.get("/api/camera/snapshot")
def camera_snapshot(camera_index: Optional[int] = None):
    try:
        jpg = engine.capture_server_snapshot(camera_index=camera_index)
        return Response(content=jpg, media_type="image/jpeg")
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))


# ------------------------------------------------------------------ Attendance Records
@app.get("/api/attendance")
def list_attendance(
    date: str = "",
    subject: str = "",
    search: str = "",
    status: str = "",
):
    target_date = date.strip() or datetime.date.today().strftime("%Y-%m-%d")
    records = db_service.get_attendance_records(
        date=target_date, subject=db_service.FIXED_SUBJECT, search=search, status=status
    )
    present_count = sum(1 for r in records if r["status"] == "Present")
    absent_count = sum(1 for r in records if r["status"] == "Absent")
    return {
        "date": target_date,
        "records": records,
        "summary": {
            "total": len(records),
            "present": present_count,
            "absent": absent_count,
        },
        "subject": db_service.FIXED_SUBJECT,
        "subjects": [db_service.FIXED_SUBJECT],
    }


@app.post("/api/attendance/manual")
def manual_attendance(payload: ManualAttendanceRequest):
    try:
        return db_service.mark_attendance_status(
            student_id=payload.student_id,
            date=payload.date,
            subject=db_service.FIXED_SUBJECT,
            status=payload.status,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.get("/api/attendance/export")
def export_attendance(date: str = "", subject: str = ""):
    target_date = date.strip() or datetime.date.today().strftime("%Y-%m-%d")
    csv_text = db_service.export_csv_content(date=target_date, subject=db_service.FIXED_SUBJECT)
    filename = f"attendance_{target_date}_{db_service.FIXED_SUBJECT}.csv"
    return Response(
        content=csv_text.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ------------------------------------------------------------------ Settings
@app.get("/api/settings")
def get_settings():
    return {"settings": db_service.get_settings()}


@app.put("/api/settings")
def update_settings(payload: SettingsUpdate):
    updates = {k: v for k, v in payload.model_dump().items() if v is not None}
    return {"settings": db_service.update_settings(updates)}


@app.get("/api/settings/cameras")
def list_cameras():
    return {"cameras": engine.probe_cameras()}


# ------------------------------------------------------------------ Serve Frontend SPA
if FRONTEND_DIST.is_dir():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        candidate = FRONTEND_DIST / full_path
        if full_path and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(FRONTEND_DIST / "index.html"))
