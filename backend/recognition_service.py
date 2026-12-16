"""Real-time face recognition and enrollment service built on OpenCV + face_recognition + db.py."""
import datetime
import threading
import time
from typing import Any, Dict, Generator, List, Optional, Tuple

import cv2
import face_recognition
import numpy as np

import db
from backend import db_service

# dlib's C++ detectors/encoders are not thread-safe under concurrent calls on Windows
_dlib_lock = threading.Lock()
_camera_hw_lock = threading.Lock()


def _open_capture(cam_idx: int) -> cv2.VideoCapture:
    cap = cv2.VideoCapture(cam_idx)
    if cap.isOpened():
        return cap
    cap.release()
    # Fallback to DirectShow on Windows if default MSMF backend fails
    dshow = getattr(cv2, "CAP_DSHOW", None)
    if dshow is not None:
        cap = cv2.VideoCapture(cam_idx, dshow)
    return cap


def _decode_image(image_bytes: bytes) -> np.ndarray:
    arr = np.frombuffer(image_bytes, dtype=np.uint8)
    frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if frame is None:
        raise ValueError("Invalid or corrupted image file.")
    return frame


def enroll_face_from_bytes(
    student_id: int,
    image_bytes: bytes,
    set_as_profile_photo: bool = True,
) -> Dict[str, Any]:
    """Extract 128-d face encoding from image bytes and save to SQLite encodings table."""
    frame = _decode_image(image_bytes)
    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    with _dlib_lock:
        locations = face_recognition.face_locations(rgb)
        if len(locations) == 0:
            raise ValueError("No face detected in the image. Please provide a clear, front-facing photo.")
        if len(locations) > 1:
            raise ValueError(f"Detected {len(locations)} faces. Please provide an image with exactly 1 face.")
        encoding = face_recognition.face_encodings(rgb, locations)[0]
    settings = db_service.get_settings()
    tolerance = float(settings["tolerance"])

    conn = db_service.get_connection()
    try:
        student = conn.execute(
            "SELECT id, name, photo_path FROM students WHERE id = ?", (student_id,)
        ).fetchone()
        if not student:
            raise ValueError("Student not found.")

        ids, names, known = db.load_known(conn)
        if known:
            distances = face_recognition.face_distance(known, encoding)
            best = int(np.argmin(distances))
            if distances[best] < tolerance and ids[best] != student_id:
                raise ValueError(
                    f"This face already belongs to '{names[best]}'. Duplicate enrollment blocked."
                )

        db.add_encoding(conn, student_id, encoding)
        encodings_count = conn.execute(
            "SELECT COUNT(*) FROM encodings WHERE student_id = ?", (student_id,)
        ).fetchone()[0]
    finally:
        conn.close()

    photo_url = ""
    if set_as_profile_photo or not student["photo_path"]:
        filename = f"student_{student_id}.jpg"
        out_path = db_service.PHOTOS_DIR / filename
        cv2.imwrite(str(out_path), frame)
        db_service.set_student_photo(student_id, filename)
        photo_url = f"/photos/{filename}"

    return {
        "student_id": student_id,
        "encodings_count": encodings_count,
        "photo_url": photo_url,
        "message": "Face encoding captured and saved.",
    }


def register_student_with_photo(
    name: str,
    image_bytes: Optional[bytes] = None,
    student_code: str = "",
    email: str = "",
    department: str = "",
) -> Dict[str, Any]:
    """Create a student and enroll their face atomically (validates face before inserting)."""
    clean_name = name.strip()
    if not clean_name:
        raise ValueError("Student name is required.")

    encoding = None
    frame = None
    if image_bytes is not None:
        frame = _decode_image(image_bytes)
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        with _dlib_lock:
            locations = face_recognition.face_locations(rgb)
            if len(locations) == 0:
                raise ValueError(
                    "No face detected in the photo. Please upload or capture a clear front-facing photo."
                )
            if len(locations) > 1:
                raise ValueError(
                    f"Detected {len(locations)} faces. Please provide a photo with exactly 1 face."
                )
            encoding = face_recognition.face_encodings(rgb, locations)[0]

        settings = db_service.get_settings()
        tolerance = float(settings["tolerance"])
        conn = db_service.get_connection()
        try:
            ids, names, known = db.load_known(conn)
            if known:
                distances = face_recognition.face_distance(known, encoding)
                best = int(np.argmin(distances))
                if distances[best] < tolerance:
                    raise ValueError(
                        f"This face is already registered under '{names[best]}'."
                    )
        finally:
            conn.close()

    student = db_service.create_student(
        name=clean_name,
        student_code=student_code,
        email=email,
        department=department,
    )
    sid = student["id"]

    if encoding is not None and frame is not None:
        conn = db_service.get_connection()
        try:
            db.add_encoding(conn, sid, encoding)
        finally:
            conn.close()
        filename = f"student_{sid}.jpg"
        cv2.imwrite(str(db_service.PHOTOS_DIR / filename), frame)
        db_service.set_student_photo(sid, filename)
        student = db_service.get_student(sid) or student

    return student


class LiveRecognitionEngine:
    """Manages both server OpenCV camera sessions and browser-streamed frame analysis."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._running = False
        self._thread: Optional[threading.Thread] = None
        self._cap: Optional[cv2.VideoCapture] = None

        self._date = datetime.date.today().strftime("%Y-%m-%d")
        self._subject = db_service.FIXED_SUBJECT
        self._camera_index = 0
        self._camera_error: Optional[str] = None

        self._latest_jpeg: Optional[bytes] = None
        self._raw_latest_jpeg: Optional[bytes] = None
        self._seen_counts: Dict[int, int] = {}
        self._marked_ids: set = set()
        self._detections: List[Dict[str, Any]] = []
        self._recent_events: List[Dict[str, Any]] = []
        self._last_recognized: Optional[Dict[str, Any]] = None
        self._frame_width = 0
        self._frame_height = 0

        # Separate per-session consecutive counters for browser webcam mode
        self._browser_seen: Dict[int, int] = {}
        self._browser_marked: set = set()
        self._browser_session_key: Tuple[str, str] = ("", "")

    def _load_known_students(self) -> Tuple[List[int], List[str], List[np.ndarray], Dict[int, Dict[str, Any]]]:
        conn = db_service.get_connection()
        try:
            ids, names, encodings = db.load_known(conn)
            rows = conn.execute(
                "SELECT id, name, student_code, department, photo_path FROM students"
            ).fetchall()
            meta = {
                r["id"]: {
                    "id": r["id"],
                    "name": r["name"],
                    "student_code": r["student_code"] or f"STU-{r['id']:04d}",
                    "department": r["department"] or "",
                    "photo_url": db_service._photo_url(r["photo_path"] or ""),
                }
                for r in rows
            }
            return ids, names, encodings, meta
        finally:
            conn.close()

    def _load_already_marked(self, date: str, subject: str) -> set:
        conn = db_service.get_connection()
        try:
            marked = set()
            for name, _, _, _, status in db.get_report(conn, date, subject):
                if status == "Present":
                    sid = db.get_student_id(conn, name)
                    if sid is not None:
                        marked.add(sid)
            return marked
        finally:
            conn.close()

    def start_server_camera(self, date: str, subject: str = db_service.FIXED_SUBJECT, camera_index: Optional[int] = None) -> Dict[str, Any]:
        self.stop_server_camera(mark_absent=False)
        fixed_subject = db_service.FIXED_SUBJECT

        settings = db_service.get_settings()
        cam_idx = settings["camera_index"] if camera_index is None else camera_index

        with _camera_hw_lock:
            cap = _open_capture(cam_idx)
            if not cap.isOpened():
                cap.release()
                with self._lock:
                    self._running = False
                    self._camera_error = (
                        f"Cannot open server camera index {cam_idx}. "
                        "You can switch to Browser Webcam mode or upload a photo frame."
                    )
                return self.get_status()

        marked = self._load_already_marked(date, fixed_subject)
        with self._lock:
            self._cap = cap
            self._date = date
            self._subject = fixed_subject
            self._camera_index = cam_idx
            self._camera_error = None
            self._running = True
            self._seen_counts = {}
            self._marked_ids = marked
            self._detections = []
            self._latest_jpeg = None
            self._raw_latest_jpeg = None
            self._thread = threading.Thread(target=self._camera_loop, daemon=True)
            self._thread.start()

        return self.get_status()

    def stop_server_camera(self, mark_absent: bool = False) -> Dict[str, Any]:
        thread: Optional[threading.Thread] = None
        with self._lock:
            self._running = False
            thread = self._thread
            date = self._date
            subject = self._subject

        if thread and thread.is_alive():
            thread.join(timeout=2.5)

        with _camera_hw_lock:
            with self._lock:
                if self._cap is not None:
                    self._cap.release()
                    self._cap = None
                self._thread = None

        absent_info = {"absent_marked": 0, "time": ""}
        if mark_absent:
            absent_info = db_service.finalize_session_absent(date, subject)

        status = self.get_status()
        status["absent_marked"] = absent_info["absent_marked"]
        status["finalized_time"] = absent_info["time"]
        return status

    def _camera_loop(self) -> None:
        process_this_frame = True
        cached_boxes: List[Tuple[Tuple[int, int, int, int], str, Tuple[int, int, int]]] = []
        last_reload = 0.0
        ids: List[int] = []
        names: List[str] = []
        encodings: List[np.ndarray] = []
        meta: Dict[int, Dict[str, Any]] = {}

        while True:
            try:
                with self._lock:
                    if not self._running or self._cap is None:
                        break
                    cap = self._cap
                    date = self._date
                    subject = self._subject

                ok, frame = cap.read()
                if not ok or frame is None:
                    with self._lock:
                        self._camera_error = "Camera stream interrupted."
                        self._running = False
                    break

                ok_raw, raw_buf = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), 90])
                if ok_raw:
                    with self._lock:
                        self._raw_latest_jpeg = raw_buf.tobytes()

                now_ts = time.time()
                if now_ts - last_reload > 5.0:
                    ids, names, encodings, meta = self._load_known_students()
                    last_reload = now_ts

                settings = db_service.get_settings()
                tolerance = float(settings["tolerance"])
                confirm_frames = max(1, int(settings["confirm_frames"]))
                scale = float(settings["frame_scale"])
                inv_scale = 1.0 / scale if scale > 0 else 4.0

                h, w = frame.shape[:2]

                if process_this_frame:
                    small = cv2.resize(frame, (0, 0), fx=scale, fy=scale)
                    rgb_small = cv2.cvtColor(small, cv2.COLOR_BGR2RGB)
                    with _dlib_lock:
                        locations = face_recognition.face_locations(rgb_small)
                        faces = face_recognition.face_encodings(rgb_small, locations)

                    new_boxes: List[Tuple[Tuple[int, int, int, int], str, Tuple[int, int, int]]] = []
                    detections: List[Dict[str, Any]] = []
                    current_sids = set()

                    for box, face_enc in zip(locations, faces):
                        top, right, bottom, left = box
                        scaled_box = (
                            int(top * inv_scale),
                            int(right * inv_scale),
                            int(bottom * inv_scale),
                            int(left * inv_scale),
                        )
                        if encodings:
                            distances = face_recognition.face_distance(encodings, face_enc)
                            best = int(np.argmin(distances))
                            best_dist = float(distances[best])
                        else:
                            best = -1
                            best_dist = 1.0

                        if best >= 0 and best_dist < tolerance:
                            sid = ids[best]
                            name = names[best]
                            current_sids.add(sid)
                            confidence = round(max(0.0, (1.0 - best_dist)) * 100, 1)

                            with self._lock:
                                self._seen_counts[sid] = self._seen_counts.get(sid, 0) + 1
                                hits = self._seen_counts[sid]
                                already = sid in self._marked_ids

                            newly_marked = False
                            if hits >= confirm_frames and not already:
                                now_dt = datetime.datetime.now()
                                time_str = now_dt.strftime("%H:%M:%S")
                                res_mark = db_service.mark_present_for_session(sid, date, time_str, subject)
                                newly_marked = res_mark["newly_marked"]
                                recorded_time = res_mark["time"]
                                recorded_status = res_mark["status"]
                                with self._lock:
                                    self._marked_ids.add(sid)
                                    event = {
                                        "student_id": sid,
                                        "name": name,
                                        "student_code": meta.get(sid, {}).get("student_code", f"STU-{sid:04d}"),
                                        "department": meta.get(sid, {}).get("department", ""),
                                        "photo_url": meta.get(sid, {}).get("photo_url", ""),
                                        "status": recorded_status,
                                        "time": recorded_time,
                                        "subject": subject,
                                        "date": date,
                                        "confidence": confidence,
                                    }
                                    if newly_marked:
                                        self._recent_events.insert(0, event)
                                        self._recent_events = self._recent_events[:15]
                                    self._last_recognized = event

                            status_label = "Present" if (already or newly_marked) else f"Verifying ({hits}/{confirm_frames})"
                            student_info = meta.get(sid, {})
                            detections.append(
                                {
                                    "recognized": True,
                                    "student_id": sid,
                                    "name": name,
                                    "student_code": student_info.get("student_code", f"STU-{sid:04d}"),
                                    "department": student_info.get("department", ""),
                                    "photo_url": student_info.get("photo_url", ""),
                                    "confidence": confidence,
                                    "distance": round(best_dist, 4),
                                    "status": status_label,
                                    "newly_marked": newly_marked,
                                    "box": {
                                        "top": scaled_box[0],
                                        "right": scaled_box[1],
                                        "bottom": scaled_box[2],
                                        "left": scaled_box[3],
                                    },
                                }
                            )
                            if already or newly_marked:
                                with self._lock:
                                    if not self._last_recognized or self._last_recognized.get("student_id") != sid:
                                        self._last_recognized = {
                                            "student_id": sid,
                                            "name": name,
                                            "student_code": student_info.get("student_code", f"STU-{sid:04d}"),
                                            "department": student_info.get("department", ""),
                                            "photo_url": student_info.get("photo_url", ""),
                                            "status": "Present",
                                            "time": datetime.datetime.now().strftime("%H:%M:%S"),
                                            "subject": subject,
                                            "date": date,
                                            "confidence": confidence,
                                        }
                            new_boxes.append((scaled_box, f"{name} ({confidence}%)", (34, 197, 94)))
                        else:
                            detections.append(
                                {
                                    "recognized": False,
                                    "student_id": None,
                                    "name": "Unknown",
                                    "student_code": "",
                                    "department": "",
                                    "photo_url": "",
                                    "confidence": 0.0,
                                    "distance": round(best_dist, 4),
                                    "status": "Not Recognized",
                                    "newly_marked": False,
                                    "box": {
                                        "top": scaled_box[0],
                                        "right": scaled_box[1],
                                        "bottom": scaled_box[2],
                                        "left": scaled_box[3],
                                    },
                                }
                            )
                            new_boxes.append((scaled_box, "Not Recognized", (239, 68, 68)))

                    with self._lock:
                        for sid in list(self._seen_counts):
                            if sid not in current_sids:
                                self._seen_counts[sid] = 0
                        self._detections = detections
                        self._frame_width = w
                        self._frame_height = h
                    cached_boxes = new_boxes

                process_this_frame = not process_this_frame

                # Draw clean overlays on the outgoing MJPEG frame
                annotated = frame.copy()
                for (t, r, b, l), label, color_rgb in cached_boxes:
                    color_bgr = (color_rgb[2], color_rgb[1], color_rgb[0])
                    cv2.rectangle(annotated, (l, t), (r, b), color_bgr, 2)
                    cv2.rectangle(annotated, (l, max(0, t - 28)), (r, t), color_bgr, cv2.FILLED)
                    cv2.putText(
                        annotated,
                        label,
                        (l + 6, max(18, t - 8)),
                        cv2.FONT_HERSHEY_SIMPLEX,
                        0.55,
                        (255, 255, 255),
                        2,
                    )

                ok_jpg, buf = cv2.imencode(".jpg", annotated, [int(cv2.IMWRITE_JPEG_QUALITY), 80])
                if ok_jpg:
                    with self._lock:
                        self._latest_jpeg = buf.tobytes()

                time.sleep(0.02)
            except Exception as exc:
                with self._lock:
                    self._camera_error = f"Camera processing error: {exc}"
                    self._running = False
                break

    def mjpeg_generator(self) -> Generator[bytes, None, None]:
        while True:
            with self._lock:
                running = self._running
                frame_bytes = self._latest_jpeg
            if not running:
                break
            if frame_bytes:
                yield (
                    b"--frame\r\n"
                    b"Content-Type: image/jpeg\r\n\r\n" + frame_bytes + b"\r\n"
                )
            time.sleep(0.05)

    def analyze_image_bytes(
        self,
        image_bytes: bytes,
        date: str,
        subject: str = db_service.FIXED_SUBJECT,
        use_confirm_frames: bool = True,
    ) -> Dict[str, Any]:
        """Analyze a single frame (from Browser Webcam or uploaded snapshot) using real face_recognition."""
        subject = db_service.FIXED_SUBJECT
        frame = _decode_image(image_bytes)
        h, w = frame.shape[:2]

        settings = db_service.get_settings()
        tolerance = float(settings["tolerance"])
        confirm_frames = max(1, int(settings["confirm_frames"])) if use_confirm_frames else 1
        scale = float(settings["frame_scale"])

        # For smaller browser frames, keep enough resolution for reliable detection
        effective_scale = scale if w >= 800 else min(1.0, max(0.5, scale * 2))
        inv_scale = 1.0 / effective_scale

        small = cv2.resize(frame, (0, 0), fx=effective_scale, fy=effective_scale)
        rgb_small = cv2.cvtColor(small, cv2.COLOR_BGR2RGB)
        with _dlib_lock:
            locations = face_recognition.face_locations(rgb_small)
            faces = face_recognition.face_encodings(rgb_small, locations)

        ids, names, encodings, meta = self._load_known_students()

        if self._browser_session_key != (date, subject):
            self._browser_session_key = (date, subject)
            self._browser_seen = {}

        # Always reflect current database state in case attendance was modified
        session_map = db_service.get_session_attendance_map(date, subject)
        self._browser_marked = {
            sid for sid, info in session_map.items() if info["status"] == "Present"
        }

        detections: List[Dict[str, Any]] = []
        current_sids = set()

        for box, face_enc in zip(locations, faces):
            top, right, bottom, left = box
            scaled_box = {
                "top": int(top * inv_scale),
                "right": int(right * inv_scale),
                "bottom": int(bottom * inv_scale),
                "left": int(left * inv_scale),
            }

            if encodings:
                distances = face_recognition.face_distance(encodings, face_enc)
                best = int(np.argmin(distances))
                best_dist = float(distances[best])
            else:
                best = -1
                best_dist = 1.0

            if best >= 0 and best_dist < tolerance:
                sid = ids[best]
                name = names[best]
                current_sids.add(sid)
                confidence = round(max(0.0, (1.0 - best_dist)) * 100, 1)

                self._browser_seen[sid] = self._browser_seen.get(sid, 0) + 1
                hits = self._browser_seen[sid]
                existing_record = session_map.get(sid)

                newly_marked = False
                recorded_time = existing_record["time"] if existing_record else ""
                recorded_status = existing_record["status"] if existing_record else ""

                if existing_record is None and hits >= confirm_frames:
                    time_str = datetime.datetime.now().strftime("%H:%M:%S")
                    res_mark = db_service.mark_present_for_session(sid, date, time_str, subject)
                    newly_marked = res_mark["newly_marked"]
                    recorded_time = res_mark["time"]
                    recorded_status = res_mark["status"]
                    session_map[sid] = {"status": recorded_status, "time": recorded_time}
                    if recorded_status == "Present":
                        self._browser_marked.add(sid)
                    student_info = meta.get(sid, {})
                    event = {
                        "student_id": sid,
                        "name": name,
                        "student_code": student_info.get("student_code", f"STU-{sid:04d}"),
                        "department": student_info.get("department", ""),
                        "photo_url": student_info.get("photo_url", ""),
                        "status": recorded_status,
                        "time": recorded_time,
                        "subject": subject,
                        "date": date,
                        "confidence": confidence,
                    }
                    with self._lock:
                        if newly_marked:
                            self._recent_events.insert(0, event)
                            self._recent_events = self._recent_events[:15]
                        self._last_recognized = event

                student_info = meta.get(sid, {})
                if existing_record is not None:
                    status_label = f"Already {recorded_status}"
                elif newly_marked:
                    status_label = recorded_status
                else:
                    status_label = f"Verifying ({hits}/{confirm_frames})"

                detections.append(
                    {
                        "recognized": True,
                        "student_id": sid,
                        "name": name,
                        "student_code": student_info.get("student_code", f"STU-{sid:04d}"),
                        "department": student_info.get("department", ""),
                        "photo_url": student_info.get("photo_url", ""),
                        "confidence": confidence,
                        "distance": round(best_dist, 4),
                        "status": status_label,
                        "recorded_status": recorded_status or status_label,
                        "time": recorded_time,
                        "newly_marked": newly_marked,
                        "already_recorded": existing_record is not None,
                        "box": scaled_box,
                    }
                )
            else:
                detections.append(
                    {
                        "recognized": False,
                        "student_id": None,
                        "name": "Unknown",
                        "student_code": "",
                        "department": "",
                        "photo_url": "",
                        "confidence": 0.0,
                        "distance": round(best_dist, 4),
                        "status": "Not Recognized",
                        "newly_marked": False,
                        "box": scaled_box,
                    }
                )

        for sid in list(self._browser_seen):
            if sid not in current_sids:
                # Gradual decay prevents resetting on a single slightly blurred frame
                self._browser_seen[sid] = max(0, self._browser_seen[sid] - 1)
                if self._browser_seen[sid] == 0:
                    del self._browser_seen[sid]

        return {
            "frame_width": w,
            "frame_height": h,
            "faces_detected": len(detections),
            "detections": detections,
            "marked_count": len(self._browser_marked),
            "total_students": len(meta),
        }

    def capture_server_snapshot(self, camera_index: Optional[int] = None) -> bytes:
        """Capture a single JPEG frame from server OpenCV camera (used for enrollment or camera test)."""
        with self._lock:
            if self._running and self._raw_latest_jpeg is not None:
                return self._raw_latest_jpeg
            if self._running:
                raise RuntimeError("Server camera is warming up. Please try again in a second.")

        cam_idx = db_service.get_settings()["camera_index"] if camera_index is None else camera_index
        with _camera_hw_lock:
            cap = _open_capture(cam_idx)
            if not cap.isOpened():
                cap.release()
                raise RuntimeError(f"Cannot open server camera index {cam_idx}.")
            try:
                frame = None
                for _ in range(5):
                    ok, frm = cap.read()
                    if ok and frm is not None:
                        frame = frm
                if frame is None:
                    raise RuntimeError("Failed to read frame from server camera.")
                ok_jpg, buf = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), 90])
                if not ok_jpg:
                    raise RuntimeError("Failed to encode snapshot.")
                return buf.tobytes()
            finally:
                cap.release()

    def probe_cameras(self, max_index: int = 4) -> List[Dict[str, Any]]:
        with self._lock:
            active = self._running
            active_idx = self._camera_index
        if active:
            return [{"index": active_idx, "label": f"Camera {active_idx} (Active)", "available": True}]

        cameras = []
        with _camera_hw_lock:
            for idx in range(max_index):
                cap = _open_capture(idx)
                available = cap.isOpened()
                if available:
                    ok, _ = cap.read()
                    available = bool(ok)
                cap.release()
                if available:
                    cameras.append({"index": idx, "label": f"Camera {idx}", "available": True})
        return cameras

    def get_status(self, date: Optional[str] = None, subject: Optional[str] = None) -> Dict[str, Any]:
        target_date = date or self._date
        target_subject = db_service.FIXED_SUBJECT
        conn = db_service.get_connection()
        try:
            total_students = db.count_students(conn)
            marked_today = conn.execute(
                """SELECT COUNT(DISTINCT student_id) FROM attendance
                   WHERE date = ? AND subject = ? AND status = 'Present'""",
                (target_date, target_subject),
            ).fetchone()[0]
            absent_today = conn.execute(
                """SELECT COUNT(DISTINCT student_id) FROM attendance
                   WHERE date = ? AND subject = ? AND status = 'Absent'""",
                (target_date, target_subject),
            ).fetchone()[0]
        finally:
            conn.close()

        session_finalized = total_students > 0 and (marked_today + absent_today) >= total_students

        with self._lock:
            return {
                "running": self._running,
                "date": target_date,
                "subject": target_subject,
                "camera_index": self._camera_index,
                "camera_error": self._camera_error,
                "frame_width": self._frame_width,
                "frame_height": self._frame_height,
                "detections": list(self._detections),
                "recent_events": list(self._recent_events),
                "last_recognized": self._last_recognized,
                "marked_count": marked_today,
                "absent_count": absent_today,
                "total_students": total_students,
                "session_finalized": session_finalized,
            }


engine = LiveRecognitionEngine()
