import React, { useEffect, useRef, useState } from 'react';
import {
  Search,
  UserPlus,
  Edit3,
  Trash2,
  Camera,
  Upload,
  ScanFace,
  X,
  CheckCircle2,
  AlertTriangle,
  Video,
} from 'lucide-react';
import { api } from '../api';
import Avatar from '../components/Avatar';

export default function StudentsView() {
  const [students, setStudents] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Add / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ name: '', student_code: '', email: '', department: '' });
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [addWebcamOn, setAddWebcamOn] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Extra face sample modal for existing student
  const [enrollStudent, setEnrollStudent] = useState(null);
  const [enrollStatus, setEnrollStatus] = useState('');
  const [enrollError, setEnrollError] = useState('');
  const [enrolling, setEnrolling] = useState(false);
  const [webcamOn, setWebcamOn] = useState(false);
  const [startingWebcam, setStartingWebcam] = useState(false);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState(null);

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const addVideoRef = useRef(null);
  const addStreamRef = useRef(null);

  const loadStudents = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.listStudents(search, department);
      setStudents(res.students || []);
      setDepartments(res.departments || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(loadStudents, 180);
    return () => clearTimeout(timer);
  }, [search, department]);

  useEffect(() => {
    return () => {
      stopStream(streamRef, videoRef);
      stopStream(addStreamRef, addVideoRef);
    };
  }, []);

  const stopStream = (sRef, vRef) => {
    if (sRef.current) {
      sRef.current.getTracks().forEach((t) => t.stop());
      sRef.current = null;
    }
    if (vRef.current) vRef.current.srcObject = null;
  };

  const stopWebcam = () => {
    stopStream(streamRef, videoRef);
    setWebcamOn(false);
  };

  const stopAddWebcam = () => {
    stopStream(addStreamRef, addVideoRef);
    setAddWebcamOn(false);
  };

  const openAddModal = () => {
    setEditing(null);
    setForm({ name: '', student_code: '', email: '', department: '' });
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl('');
    setFormError('');
    stopAddWebcam();
    setModalOpen(true);
  };

  const openEditModal = (student) => {
    setEditing(student);
    setForm({
      name: student.name || '',
      student_code: student.student_code || '',
      email: student.email || '',
      department: student.department || '',
    });
    setSelectedFile(null);
    setPreviewUrl('');
    setFormError('');
    stopAddWebcam();
    setModalOpen(true);
  };

  const closeAddEditModal = () => {
    stopAddWebcam();
    setModalOpen(false);
  };

  const startAddWebcam = async () => {
    setFormError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setFormError('Browser webcam is unavailable. Please upload a photo from your computer.');
      return;
    }
    try {
      stopAddWebcam();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
      addStreamRef.current = stream;
      const video = addVideoRef.current;
      if (video) {
        video.srcObject = stream;
        try {
          await video.play();
        } catch (playErr) {
          if (playErr?.name !== 'AbortError') throw playErr;
        }
      }
      setAddWebcamOn(true);
    } catch (err) {
      setFormError(`Webcam error: ${err.message}`);
    }
  };

  const captureAddPhoto = async () => {
    const v = addVideoRef.current;
    if (!v) return;
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth || 640;
    canvas.height = v.videoHeight || 480;
    canvas.getContext('2d').drawImage(v, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    if (!blob) return;
    const file = new File([blob], 'webcam_capture.jpg', { type: 'image/jpeg' });
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(blob));
    stopAddWebcam();
  };

  const handleSelectAddFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    stopAddWebcam();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setFormError('');
  };

  const handleSaveStudent = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      if (editing) {
        await api.updateStudent(editing.id, form);
        if (selectedFile) {
          await api.enrollFace(editing.id, selectedFile, true);
        }
        closeAddEditModal();
      } else {
        await api.createStudentWithPhoto({
          ...form,
          file: selectedFile,
        });
        closeAddEditModal();
      }
      await loadStudents();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const openEnrollModal = (student) => {
    setEnrollStudent(student);
    setEnrollStatus('');
    setEnrollError('');
    setWebcamOn(false);
  };

  const closeEnrollModal = () => {
    stopWebcam();
    setEnrollStudent(null);
  };

  const startWebcam = async () => {
    if (startingWebcam) return;
    setEnrollError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setEnrollError('Browser webcam is not available. Please upload a photo or use Server Camera.');
      return;
    }
    setStartingWebcam(true);
    try {
      stopWebcam();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        try {
          await video.play();
        } catch (playErr) {
          if (playErr?.name !== 'AbortError') throw playErr;
        }
      }
      setWebcamOn(true);
    } catch (err) {
      setEnrollError(`Webcam error: ${err.message}`);
    } finally {
      setStartingWebcam(false);
    }
  };

  const captureWebcamSample = async () => {
    if (!videoRef.current || !enrollStudent) return;
    setEnrolling(true);
    setEnrollError('');
    setEnrollStatus('');
    try {
      const v = videoRef.current;
      const canvas = document.createElement('canvas');
      canvas.width = v.videoWidth || 640;
      canvas.height = v.videoHeight || 480;
      canvas.getContext('2d').drawImage(v, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
      const res = await api.enrollFace(enrollStudent.id, blob, true);
      setEnrollStatus(
        `Sample saved! ${enrollStudent.name} now has ${res.encodings_count} face encoding(s).`
      );
      setEnrollStudent((prev) =>
        prev ? { ...prev, encodings_count: res.encodings_count, photo_url: res.photo_url || prev.photo_url } : prev
      );
      await loadStudents();
    } catch (err) {
      setEnrollError(err.message);
    } finally {
      setEnrolling(false);
    }
  };

  const handleUploadPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !enrollStudent) return;
    setEnrolling(true);
    setEnrollError('');
    setEnrollStatus('');
    try {
      const res = await api.enrollFace(enrollStudent.id, file, true);
      setEnrollStatus(
        `Photo processed! ${enrollStudent.name} now has ${res.encodings_count} face encoding(s).`
      );
      setEnrollStudent((prev) =>
        prev ? { ...prev, encodings_count: res.encodings_count, photo_url: res.photo_url || prev.photo_url } : prev
      );
      await loadStudents();
    } catch (err) {
      setEnrollError(err.message);
    } finally {
      setEnrolling(false);
    }
  };

  const handleServerCapture = async () => {
    if (!enrollStudent) return;
    setEnrolling(true);
    setEnrollError('');
    setEnrollStatus('');
    try {
      const res = await api.enrollFromServerCamera(enrollStudent.id);
      setEnrollStatus(
        `Captured from camera! ${enrollStudent.name} now has ${res.encodings_count} face encoding(s).`
      );
      setEnrollStudent((prev) =>
        prev ? { ...prev, encodings_count: res.encodings_count, photo_url: res.photo_url || prev.photo_url } : prev
      );
      await loadStudents();
    } catch (err) {
      setEnrollError(err.message);
    } finally {
      setEnrolling(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteStudent(deleteTarget.id);
      setDeleteTarget(null);
      await loadStudents();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-6 fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 tracking-tight">Students</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Register students with a webcam capture or uploaded photo to build the face database in real time.
          </p>
        </div>

        <button
          onClick={openAddModal}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold bg-blue-600 text-white rounded-xl hover:bg-blue-700 shadow-sm shadow-blue-600/20 transition"
        >
          <UserPlus className="h-4 w-4" />
          Add Student
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-4 flex flex-col sm:flex-row gap-3 shadow-xs">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by student name, ID, or email..."
            className="w-full pl-10 pr-4 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          />
        </div>
        <select
          value={department}
          onChange={(e) => setDepartment(e.target.value)}
          className="sm:w-52 px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
        >
          <option value="">All Departments</option>
          {departments.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
          {error}
        </div>
      )}

      {/* Students Table */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-400">Loading students...</div>
        ) : students.length === 0 ? (
          <div className="p-12 text-center">
            <ScanFace className="h-10 w-10 text-slate-300 mx-auto mb-3" />
            <p className="text-sm font-medium text-slate-700">No students found</p>
            <p className="text-xs text-slate-400 mt-1">
              Click "Add Student" to register a student with their face photo.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100">
                  <th className="py-3.5 px-5">Student</th>
                  <th className="py-3.5 px-4">Student ID</th>
                  <th className="py-3.5 px-4">Department</th>
                  <th className="py-3.5 px-4">Face Samples</th>
                  <th className="py-3.5 px-4">Presences</th>
                  <th className="py-3.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {students.map((st) => (
                  <tr key={st.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3.5 px-5">
                      <div className="flex items-center gap-3">
                        <Avatar name={st.name} photoUrl={st.photo_url} size="md" />
                        <div>
                          <div className="font-semibold text-navy-900">{st.name}</div>
                          <div className="text-xs text-slate-400">
                            {st.email || 'No email'}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-700">
                      {st.student_code}
                    </td>
                    <td className="py-3.5 px-4 text-slate-600">
                      {st.department || <span className="text-slate-300">—</span>}
                    </td>
                    <td className="py-3.5 px-4">
                      {st.encodings_count > 0 ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200/70">
                          <ScanFace className="h-3.5 w-3.5" />
                          {st.encodings_count} sample{st.encodings_count > 1 ? 's' : ''}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200/70">
                          Needs photo
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 tabular-nums text-slate-700 font-medium">
                      {st.present_count}
                    </td>
                    <td className="py-3.5 px-5">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => openEnrollModal(st)}
                          title="Add Face Photo"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-sky-50 text-sky-700 hover:bg-sky-100 transition"
                        >
                          <Camera className="h-3.5 w-3.5" />
                          Add Photo
                        </button>
                        <button
                          onClick={() => openEditModal(st)}
                          title="Edit Student"
                          className="p-2 rounded-lg text-slate-500 hover:text-navy-900 hover:bg-slate-100 transition"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => setDeleteTarget(st)}
                          title="Delete Student"
                          className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Unified Add / Edit Student Modal (with direct Webcam or Photo Upload) */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg shadow-xl overflow-hidden fade-in max-h-[92vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-base font-bold text-navy-900">
                {editing ? 'Edit Student' : 'Add New Student'}
              </h2>
              <button
                onClick={closeAddEditModal}
                aria-label="Close student modal"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveStudent} className="p-6 space-y-4 overflow-y-auto">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Sarah Benali"
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    Student ID
                  </label>
                  <input
                    type="text"
                    value={form.student_code}
                    onChange={(e) => setForm({ ...form, student_code: e.target.value })}
                    placeholder="Auto (STU-0001)"
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    Department
                  </label>
                  <input
                    type="text"
                    value={form.department}
                    onChange={(e) => setForm({ ...form, department: e.target.value })}
                    placeholder="e.g. Computer Science"
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Email (optional)
                </label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="student@university.edu"
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              {/* Face Photo Input */}
              <div className="pt-1 space-y-2.5">
                <label className="block text-xs font-semibold text-slate-600">
                  Face Photo {editing ? '(optional — add another sample)' : '(recommended for recognition)'}
                </label>

                <div className="rounded-xl bg-navy-950 aspect-video flex items-center justify-center overflow-hidden border border-slate-800">
                  <video
                    ref={addVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className={`w-full h-full object-contain ${addWebcamOn ? 'block' : 'hidden'}`}
                  />
                  {!addWebcamOn && previewUrl && (
                    <img
                      src={previewUrl}
                      alt="Selected Student"
                      className="w-full h-full object-contain"
                    />
                  )}
                  {!addWebcamOn && !previewUrl && (
                    <div className="text-center p-4">
                      <ScanFace className="h-8 w-8 text-sky-400 mx-auto mb-1.5" />
                      <p className="text-xs text-slate-400">
                        Take a photo with your webcam or upload one from your computer.
                      </p>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {!addWebcamOn ? (
                    <button
                      type="button"
                      onClick={startAddWebcam}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-slate-100 text-navy-900 text-xs font-semibold hover:bg-slate-200 transition"
                    >
                      <Video className="h-4 w-4 text-blue-600" />
                      Take Webcam Photo
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={captureAddPhoto}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition"
                    >
                      <Camera className="h-4 w-4" />
                      Capture Photo
                    </button>
                  )}

                  <label className="flex-1 cursor-pointer inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-slate-100 text-navy-900 text-xs font-semibold hover:bg-slate-200 transition">
                    <Upload className="h-4 w-4 text-blue-600" />
                    Upload from Computer
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleSelectAddFile}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100">
                <button
                  type="button"
                  onClick={closeAddEditModal}
                  className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-semibold bg-blue-600 text-white rounded-xl hover:bg-blue-700 disabled:opacity-60 transition"
                >
                  {saving ? 'Saving to Database...' : editing ? 'Save Changes' : 'Save Student'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Extra Face Enrollment Modal */}
      {enrollStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg shadow-xl overflow-hidden fade-in">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Avatar name={enrollStudent.name} photoUrl={enrollStudent.photo_url} size="sm" />
                <div>
                  <h2 className="text-base font-bold text-navy-900">
                    Enroll Face — {enrollStudent.name}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {enrollStudent.student_code} • {enrollStudent.encodings_count || 0} samples stored
                  </p>
                </div>
              </div>
              <button
                onClick={closeEnrollModal}
                aria-label="Close enrollment modal"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {enrollError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{enrollError}</span>
                </div>
              )}
              {enrollStatus && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{enrollStatus}</span>
                </div>
              )}

              <div className="rounded-xl bg-navy-950 aspect-video flex items-center justify-center overflow-hidden border border-slate-800">
                <video
                  ref={videoRef}
                  autoPlay
                  muted
                  playsInline
                  className={`w-full h-full object-contain ${webcamOn ? 'block' : 'hidden'}`}
                />
                {!webcamOn && (
                  <div className="text-center p-6">
                    <ScanFace className="h-10 w-10 text-sky-400 mx-auto mb-2" />
                    <p className="text-xs text-slate-300">
                      Capture clear photos or upload from your computer to improve accuracy.
                    </p>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {!webcamOn ? (
                  <button
                    type="button"
                    disabled={startingWebcam}
                    onClick={startWebcam}
                    className="inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-60 transition"
                  >
                    <Video className="h-4 w-4" />
                    {startingWebcam ? 'Starting...' : 'Open Webcam'}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={enrolling}
                    onClick={captureWebcamSample}
                    className="inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-60 transition"
                  >
                    <Camera className="h-4 w-4" />
                    {enrolling ? 'Processing...' : 'Capture Sample'}
                  </button>
                )}

                <label className="cursor-pointer inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-slate-100 text-navy-900 text-xs font-semibold hover:bg-slate-200 transition">
                  <Upload className="h-4 w-4" />
                  Upload Photo
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleUploadPhoto}
                    className="hidden"
                    disabled={enrolling}
                  />
                </label>

                <button
                  type="button"
                  disabled={enrolling}
                  onClick={handleServerCapture}
                  className="inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-navy-900 text-white text-xs font-semibold hover:bg-navy-800 disabled:opacity-60 transition"
                >
                  <Camera className="h-4 w-4 text-sky-400" />
                  Desktop Cam
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-sm p-6 shadow-xl fade-in">
            <h3 className="text-base font-bold text-navy-900">Delete Student?</h3>
            <p className="text-sm text-slate-500 mt-1.5">
              This will permanently remove <strong>{deleteTarget.name}</strong>, their face encodings, and attendance records.
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl"
              >
                Cancel
              </button>
              <button
                onClick={handleDelete}
                className="px-4 py-2 text-sm font-semibold bg-rose-600 text-white rounded-xl hover:bg-rose-700"
              >
                Delete Student
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
