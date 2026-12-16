const API_BASE = '/api';
export const FIXED_SUBJECT = 'OpenCV';

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, options);
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const message = typeof data === 'object' && data?.detail ? data.detail : `Request failed (${res.status})`;
    throw new Error(message);
  }
  return data;
}

export const api = {
  health: () => request('/health'),

  getDashboard: (date = '', subject = '') => {
    const params = new URLSearchParams();
    if (date) params.set('date', date);
    if (subject) params.set('subject', subject);
    return request(`/dashboard?${params.toString()}`);
  },

  listStudents: (search = '', department = '') => {
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (department) params.set('department', department);
    return request(`/students?${params.toString()}`);
  },

  getStudent: (id) => request(`/students/${id}`),

  createStudent: (payload) =>
    request('/students', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  createStudentWithPhoto: ({ name, student_code = '', email = '', department = '', file = null }) => {
    const form = new FormData();
    form.append('name', name);
    form.append('student_code', student_code);
    form.append('email', email);
    form.append('department', department);
    if (file) {
      form.append('file', file, file.name || 'face.jpg');
    }
    return request('/students/with-photo', {
      method: 'POST',
      body: form,
    });
  },

  updateStudent: (id, payload) =>
    request(`/students/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  deleteStudent: (id) =>
    request(`/students/${id}`, {
      method: 'DELETE',
    }),

  enrollFace: (id, fileOrBlob, setPhoto = true) => {
    const form = new FormData();
    form.append('file', fileOrBlob, 'face.jpg');
    form.append('set_photo', String(setPhoto));
    return request(`/students/${id}/enroll-face`, {
      method: 'POST',
      body: form,
    });
  },

  enrollFromServerCamera: (id, cameraIndex = null) => {
    const query = cameraIndex !== null ? `?camera_index=${cameraIndex}` : '';
    return request(`/students/${id}/enroll-from-camera${query}`, { method: 'POST' });
  },

  clearEncodings: (id) => request(`/students/${id}/encodings`, { method: 'DELETE' }),

  recognitionStatus: (date = '') => {
    const params = new URLSearchParams();
    if (date) params.set('date', date);
    params.set('subject', FIXED_SUBJECT);
    return request(`/recognition/status?${params.toString()}`);
  },

  startRecognition: (payload) =>
    request('/recognition/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, subject: FIXED_SUBJECT }),
    }),

  stopRecognition: (markAbsent = false) =>
    request('/recognition/stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mark_absent: markAbsent }),
    }),

  finalizeSession: (date) =>
    request('/recognition/finalize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date, subject: FIXED_SUBJECT }),
    }),

  analyzeFrame: (blob, date, useConfirmFrames = true) => {
    const form = new FormData();
    form.append('file', blob, 'frame.jpg');
    form.append('date', date);
    form.append('subject', FIXED_SUBJECT);
    form.append('use_confirm_frames', String(useConfirmFrames));
    return request('/recognition/analyze-frame', {
      method: 'POST',
      body: form,
    });
  },

  listAttendance: (filters = {}) => {
    const params = new URLSearchParams();
    if (filters.date) params.set('date', filters.date);
    if (filters.search) params.set('search', filters.search);
    if (filters.status) params.set('status', filters.status);
    params.set('subject', FIXED_SUBJECT);
    return request(`/attendance?${params.toString()}`);
  },

  exportUrl: (date = '') => {
    const params = new URLSearchParams();
    if (date) params.set('date', date);
    params.set('subject', FIXED_SUBJECT);
    return `${API_BASE}/attendance/export?${params.toString()}`;
  },

  getSettings: () => request('/settings'),

  updateSettings: (payload) =>
    request('/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  probeCameras: () => request('/settings/cameras'),
};
