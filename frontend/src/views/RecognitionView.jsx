import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Video,
  VideoOff,
  CheckCircle2,
  XCircle,
  ScanFace,
  Upload,
  CheckSquare,
  AlertTriangle,
  Clock,
  Sparkles,
  ArrowRight,
} from 'lucide-react';
import { api, FIXED_SUBJECT } from '../api';
import Avatar from '../components/Avatar';

export default function RecognitionView({ onSessionChange, onViewRecords }) {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const subject = FIXED_SUBJECT;
  const [mode, setMode] = useState('browser'); // 'browser' | 'upload' | 'server'
  const [status, setStatus] = useState(null);
  const [browserActive, setBrowserActive] = useState(false);
  const [detections, setDetections] = useState([]);
  const [frameSize, setFrameSize] = useState({ width: 640, height: 480 });
  const [uploadedPreviewUrl, setUploadedPreviewUrl] = useState('');
  const [sessionEvents, setSessionEvents] = useState([]);
  const [lastSpotlight, setLastSpotlight] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [finalizedInfo, setFinalizedInfo] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [clock, setClock] = useState(() => new Date().toTimeString().slice(0, 8));

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const intervalRef = useRef(null);
  const busyRef = useRef(false);

  const refreshStatus = async (targetDate = date) => {
    try {
      const s = await api.recognitionStatus(targetDate);
      setStatus(s);
      if (s.running && s.recent_events?.length) {
        setSessionEvents(s.recent_events);
      }
      if (s.running && s.last_recognized) {
        setLastSpotlight(s.last_recognized);
      }
      if (onSessionChange) onSessionChange(Boolean(s.running || browserActive));
    } catch {
      // ignore transient poll errors
    }
  };

  useEffect(() => {
    const t = setInterval(() => setClock(new Date().toTimeString().slice(0, 8)), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    refreshStatus(date);
  }, [date]);

  useEffect(() => {
    if (!status?.running) return undefined;
    const id = setInterval(() => refreshStatus(date), 900);
    return () => clearInterval(id);
  }, [status?.running, date]);

  useEffect(() => {
    return () => {
      stopBrowserCamera();
      api.stopRecognition(false).catch(() => {});
    };
  }, []);

  const stopBrowserCamera = () => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setBrowserActive(false);
    setDetections([]);
    if (onSessionChange) onSessionChange(false);
  };

  const handleDetectionsUpdate = (list) => {
    if (!list || list.length === 0) return;
    const recognized = list.find((d) => d.recognized);
    if (recognized) {
      const entry = {
        ...recognized,
        time: recognized.time || new Date().toTimeString().slice(0, 8),
        subject,
        date,
      };
      setLastSpotlight(entry);
      if (recognized.newly_marked) {
        setSessionEvents((prev) => [entry, ...prev.slice(0, 14)]);
      }
    } else {
      setLastSpotlight({
        recognized: false,
        name: 'Unknown',
        student_code: 'NOT IN DATABASE',
        status: 'Unknown',
        confidence: 0,
        time: new Date().toTimeString().slice(0, 8),
      });
    }
  };

  const startBrowserCamera = async () => {
    setError('');
    setNotice('');
    setFinalizedInfo(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Browser webcam is unavailable. Use Upload Photo or Server Camera.');
      return;
    }
    try {
      stopBrowserCamera();
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
      streamRef.current = mediaStream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = mediaStream;
        try {
          await video.play();
        } catch (playErr) {
          if (playErr?.name !== 'AbortError') throw playErr;
        }
      }
      setBrowserActive(true);
      if (onSessionChange) onSessionChange(true);

      intervalRef.current = setInterval(async () => {
        if (busyRef.current || !videoRef.current || videoRef.current.readyState < 2) return;
        busyRef.current = true;
        try {
          const v = videoRef.current;
          const canvas = canvasRef.current || document.createElement('canvas');
          canvas.width = v.videoWidth || 640;
          canvas.height = v.videoHeight || 480;
          canvas.getContext('2d').drawImage(v, 0, 0, canvas.width, canvas.height);

          const blob = await new Promise((resolve) =>
            canvas.toBlob(resolve, 'image/jpeg', 0.85)
          );
          if (!blob) return;
          const res = await api.analyzeFrame(blob, date, true);
          setFrameSize({ width: res.frame_width, height: res.frame_height });
          setDetections(res.detections || []);
          setStatus((prev) => ({
            ...(prev || {}),
            marked_count: res.marked_count,
            total_students: res.total_students,
          }));
          handleDetectionsUpdate(res.detections || []);
        } catch {
          // keep streaming smoothly
        } finally {
          busyRef.current = false;
        }
      }, 800);
    } catch (err) {
      setError(`Could not access webcam: ${err.message}. Try Upload Photo mode.`);
    }
  };

  const handleStartServer = async () => {
    setError('');
    setNotice('');
    setFinalizedInfo(null);
    stopBrowserCamera();
    try {
      const res = await api.startRecognition({ date });
      setStatus(res);
      if (res.camera_error) setError(res.camera_error);
      if (onSessionChange) onSessionChange(Boolean(res.running));
    } catch (err) {
      setError(err.message);
    }
  };

  const handleStopServer = async (markAbsent = false) => {
    setError('');
    try {
      const res = await api.stopRecognition(markAbsent);
      setStatus(res);
      if (markAbsent) {
        setNotice(`Session finalized. ${res.absent_marked ?? 0} remaining students marked Absent.`);
      }
      if (onSessionChange) onSessionChange(false);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleFinalizeSession = async () => {
    setError('');
    setNotice('');
    try {
      if (status?.running) {
        await api.stopRecognition(false);
      }
      stopBrowserCamera();
      const res = await api.finalizeSession(date);
      setFinalizedInfo(res);
      if (res.absent_marked === 0) {
        setNotice(
          `Session already finalized for ${res.date} (${res.subject}) — ${res.present_count} Present, ${res.total_absent} Absent. No duplicate records created.`
        );
      } else {
        setNotice(
          `Session finalized at ${res.finalized_time} for ${res.date} (${res.subject}): ${res.present_count} Present, ${res.absent_marked} marked Absent.`
        );
      }
      await refreshStatus(date);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleUploadAnalyze = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setNotice('');
    setFinalizedInfo(null);
    setAnalyzing(true);
    if (uploadedPreviewUrl) URL.revokeObjectURL(uploadedPreviewUrl);
    const preview = URL.createObjectURL(file);
    setUploadedPreviewUrl(preview);

    try {
      const res = await api.analyzeFrame(file, date, false);
      setFrameSize({ width: res.frame_width, height: res.frame_height });
      setDetections(res.detections || []);
      setStatus((prev) => ({
        ...(prev || {}),
        marked_count: res.marked_count,
        total_students: res.total_students,
      }));
      if (!res.detections?.length) {
        setNotice('No face was detected in the uploaded photo.');
        setLastSpotlight(null);
      } else {
        handleDetectionsUpdate(res.detections);
        const matched = res.detections.filter((d) => d.recognized).map((d) => d.name);
        if (matched.length) {
          setNotice(`Match found — marked Present: ${matched.join(', ')}`);
        } else {
          setNotice('Face detected, but no match in database (Unknown).');
        }
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setAnalyzing(false);
    }
  };

  const activeDetections = mode === 'server' ? status?.detections || [] : detections;
  const faceDetected = activeDetections.length > 0;
  const isLive = mode === 'server' ? Boolean(status?.running) : browserActive;

  return (
    <div className="space-y-6 fade-in">
      {/* Header & Session Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 tracking-tight">
            Face Recognition Attendance
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Compare live camera or uploaded photos against registered students and mark attendance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="inline-flex items-center gap-2 px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl text-navy-900 font-mono tabular-nums">
            <Clock className="h-4 w-4 text-blue-600" />
            {clock}
          </div>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
          <span className="inline-flex items-center px-3 py-2 text-sm font-semibold bg-blue-50 text-blue-700 border border-blue-200/80 rounded-xl">
            {subject}
          </span>
          <button
            onClick={handleFinalizeSession}
            disabled={Boolean(status?.session_finalized)}
            title="Mark all remaining enrolled students as Absent once for this session"
            className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-xl whitespace-nowrap transition ${
              status?.session_finalized
                ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                : 'bg-navy-900 text-white hover:bg-navy-800'
            }`}
          >
            <CheckSquare className="h-4 w-4 text-sky-400" />
            {status?.session_finalized ? 'Session Finalized' : 'End Session & Mark Absent'}
          </button>
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-2 inline-flex flex-wrap gap-1.5 shadow-xs">
        {[
          { id: 'browser', label: 'Live Webcam', icon: Video },
          { id: 'upload', label: 'Upload Photo', icon: Upload },
          { id: 'server', label: 'Desktop Camera (OpenCV)', icon: Camera },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => {
              if (id !== 'browser') stopBrowserCamera();
              if (id !== 'server' && status?.running) handleStopServer(false);
              setMode(id);
              setDetections([]);
              setError('');
            }}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-medium transition ${
              mode === id
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm flex items-center gap-2.5">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-sm flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-4 w-4 shrink-0 text-blue-600" />
            <span>{notice}</span>
          </div>
          {finalizedInfo && onViewRecords && (
            <button
              onClick={onViewRecords}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-900"
            >
              View Attendance Records <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Camera / Photo Preview */}
        <div className="xl:col-span-2 bg-navy-950 rounded-2xl border border-slate-800 overflow-hidden shadow-lg flex flex-col">
          <div className="px-5 py-3.5 bg-navy-900/90 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span
                className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-full text-xs font-semibold ${
                  isLive
                    ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                    : 'bg-slate-800 text-slate-400 border border-slate-700'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    isLive ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
                  }`}
                />
                {isLive ? 'Camera Active' : mode === 'upload' ? 'Photo Mode' : 'Standby'}
              </span>

              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${
                  faceDetected
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                    : 'bg-slate-800/80 text-slate-400 border border-slate-700/80'
                }`}
              >
                <ScanFace className="h-3.5 w-3.5" />
                {faceDetected
                  ? `${activeDetections.length} Face${activeDetections.length > 1 ? 's' : ''} Detected`
                  : 'Waiting for Face'}
              </span>
            </div>

            <div className="flex items-center gap-3">
              <span className="text-xs text-slate-300 tabular-nums">
                Present: <strong className="text-emerald-400">{status?.marked_count ?? 0}</strong> /{' '}
                {status?.total_students ?? 0}
                {(status?.absent_count ?? 0) > 0 && (
                  <span className="ml-2 text-rose-400">
                    • Absent: <strong>{status.absent_count}</strong>
                  </span>
                )}
              </span>

              {mode === 'browser' && (
                <button
                  onClick={browserActive ? stopBrowserCamera : startBrowserCamera}
                  className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition ${
                    browserActive
                      ? 'bg-rose-600 hover:bg-rose-700 text-white'
                      : 'bg-blue-600 hover:bg-blue-700 text-white'
                  }`}
                >
                  {browserActive ? <VideoOff className="h-3.5 w-3.5" /> : <Video className="h-3.5 w-3.5" />}
                  {browserActive ? 'Stop Webcam' : 'Start Webcam'}
                </button>
              )}

              {mode === 'upload' && (
                <label className="cursor-pointer inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition">
                  <Upload className="h-3.5 w-3.5" />
                  {analyzing ? 'Scanning...' : 'Choose Photo'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleUploadAnalyze}
                    className="hidden"
                    disabled={analyzing}
                  />
                </label>
              )}

              {mode === 'server' && (
                <button
                  onClick={status?.running ? () => handleStopServer(false) : handleStartServer}
                  className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition ${
                    status?.running
                      ? 'bg-rose-600 hover:bg-rose-700 text-white'
                      : 'bg-blue-600 hover:bg-blue-700 text-white'
                  }`}
                >
                  {status?.running ? <VideoOff className="h-3.5 w-3.5" /> : <Camera className="h-3.5 w-3.5" />}
                  {status?.running ? 'Stop Camera' : 'Start Camera'}
                </button>
              )}
            </div>
          </div>

          <div className="relative aspect-video bg-navy-950 flex items-center justify-center overflow-hidden">
            {mode === 'server' && status?.running && (
              <img
                src={`/api/camera/stream?t=${status.date}-${status.subject}`}
                alt="Live OpenCV Recognition Stream"
                className="w-full h-full object-contain"
              />
            )}

            {mode === 'browser' && (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  muted
                  playsInline
                  className={`w-full h-full object-contain ${browserActive ? 'block' : 'hidden'}`}
                />
                {browserActive && <BoundingBoxes detections={detections} frameSize={frameSize} />}
              </>
            )}

            {mode === 'upload' && uploadedPreviewUrl && (
              <div className="relative w-full h-full flex items-center justify-center">
                <img
                  src={uploadedPreviewUrl}
                  alt="Scanned Upload"
                  className="max-w-full max-h-full object-contain"
                />
                <BoundingBoxes detections={detections} frameSize={frameSize} />
              </div>
            )}

            {mode === 'upload' && !uploadedPreviewUrl && (
              <div className="text-center p-8 max-w-md">
                <div className="mx-auto h-16 w-16 rounded-2xl bg-navy-800 border border-slate-700 flex items-center justify-center mb-4">
                  <Upload className="h-7 w-7 text-sky-400" />
                </div>
                <h3 className="text-base font-semibold text-white">
                  Upload a Photo from Computer
                </h3>
                <p className="text-xs text-slate-400 mt-1.5 mb-5">
                  Select any student photo to check against the database. Matches mark <strong>Present</strong>; unmatched faces show <strong>Unknown</strong>.
                </p>
                <label className="cursor-pointer inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition">
                  <Upload className="h-4 w-4" />
                  {analyzing ? 'Scanning Photo...' : 'Select Photo to Scan'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleUploadAnalyze}
                    className="hidden"
                    disabled={analyzing}
                  />
                </label>
              </div>
            )}

            {!isLive && mode !== 'upload' && (
              <div className="text-center p-8 max-w-sm">
                <div className="mx-auto h-16 w-16 rounded-2xl bg-navy-900 border border-slate-800 flex items-center justify-center mb-4">
                  <ScanFace className="h-8 w-8 text-sky-400" />
                </div>
                <h3 className="text-base font-semibold text-white">Camera Ready</h3>
                <p className="text-xs text-slate-400 mt-1.5">
                  Click <strong className="text-slate-200">{mode === 'browser' ? 'Start Webcam' : 'Start Camera'}</strong> to detect faces and mark attendance for <strong className="text-sky-300">{subject}</strong>.
                </p>
              </div>
            )}

            {isLive && (
              <div className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-sky-500/15 to-transparent animate-scanline" />
            )}
          </div>
        </div>

        {/* Right Column: Recognition Status & Session Log */}
        <div className="space-y-5">
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500">
                Match Result
              </h2>
              {lastSpotlight && (
                <span className="text-xs text-slate-400 tabular-nums">{lastSpotlight.time}</span>
              )}
            </div>

            {!lastSpotlight ? (
              <div className="py-8 text-center">
                <div className="mx-auto h-12 w-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mb-3">
                  <ScanFace className="h-6 w-6" />
                </div>
                <p className="text-sm font-medium text-slate-700">Awaiting Detection</p>
                <p className="text-xs text-slate-400 mt-1">
                  Start webcam or upload a photo to identify a student.
                </p>
              </div>
            ) : lastSpotlight.recognized ? (
              <div className="space-y-4">
                <div className="flex items-center gap-4">
                  <Avatar name={lastSpotlight.name} photoUrl={lastSpotlight.photo_url} size="lg" />
                  <div className="min-w-0">
                    <h3 className="text-lg font-bold text-navy-900 truncate">
                      {lastSpotlight.name}
                    </h3>
                    <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5">
                      <span className="font-mono bg-slate-100 px-1.5 py-0.5 rounded text-slate-700">
                        {lastSpotlight.student_code}
                      </span>
                      {lastSpotlight.department && <span>{lastSpotlight.department}</span>}
                    </div>
                  </div>
                </div>

                <div
                  className={`p-3.5 rounded-xl border flex items-center justify-between ${
                    lastSpotlight.status?.includes('Absent')
                      ? 'bg-rose-50 border-rose-200/80'
                      : lastSpotlight.status?.includes('Present')
                      ? 'bg-emerald-50 border-emerald-200/80'
                      : 'bg-amber-50 border-amber-200/80'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2
                      className={`h-5 w-5 shrink-0 ${
                        lastSpotlight.status?.includes('Absent')
                          ? 'text-rose-600'
                          : lastSpotlight.status?.includes('Present')
                          ? 'text-emerald-600'
                          : 'text-amber-600'
                      }`}
                    />
                    <div>
                      <div
                        className={`text-sm font-semibold ${
                          lastSpotlight.status?.includes('Absent')
                            ? 'text-rose-900'
                            : lastSpotlight.status?.includes('Present')
                            ? 'text-emerald-900'
                            : 'text-amber-900'
                        }`}
                      >
                        {lastSpotlight.status || 'Present'}
                      </div>
                      <div
                        className={`text-xs ${
                          lastSpotlight.status?.includes('Absent')
                            ? 'text-rose-700'
                            : lastSpotlight.status?.includes('Present')
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {subject} • {date} • {lastSpotlight.time}
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div
                      className={`text-sm font-bold tabular-nums ${
                        lastSpotlight.status?.includes('Absent')
                          ? 'text-rose-700'
                          : lastSpotlight.status?.includes('Present')
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {lastSpotlight.confidence}%
                    </div>
                    <div className="text-[10px] uppercase tracking-wide text-slate-500">Match</div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 flex items-center gap-3">
                <XCircle className="h-6 w-6 text-rose-600 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-rose-900">Unknown</div>
                  <div className="text-xs text-rose-700 mt-0.5">
                    No matching student found in the database.
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-navy-900">Session Check-Ins</h2>
              <span className="text-xs text-slate-400">{sessionEvents.length} recent</span>
            </div>

            {sessionEvents.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400">
                Students matched during this session appear here. Click <strong>End Session & Mark Absent</strong> when finished.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                {sessionEvents.map((ev, i) => (
                  <div
                    key={`${ev.student_id}-${ev.time}-${i}`}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar name={ev.name} photoUrl={ev.photo_url} size="sm" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-navy-900 truncate">
                          {ev.name}
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-1">
                          <Clock className="h-3 w-3" /> {ev.time}
                        </div>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-700">
                      Present
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function BoundingBoxes({ detections, frameSize }) {
  if (!detections?.length || !frameSize?.width || !frameSize?.height) return null;
  return (
    <>
      {detections.map((det, idx) => {
        const topPct = (det.box.top / frameSize.height) * 100;
        const leftPct = (det.box.left / frameSize.width) * 100;
        const widthPct = ((det.box.right - det.box.left) / frameSize.width) * 100;
        const heightPct = ((det.box.bottom - det.box.top) / frameSize.height) * 100;
        return (
          <div
            key={idx}
            style={{
              top: `${topPct}%`,
              left: `${leftPct}%`,
              width: `${widthPct}%`,
              height: `${heightPct}%`,
            }}
            className={`absolute border-2 rounded-lg pointer-events-none transition-all duration-150 ${
              det.recognized ? 'border-emerald-400' : 'border-rose-500'
            }`}
          >
            <div
              className={`-top-7 left-0 absolute px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap text-white ${
                det.recognized ? 'bg-emerald-500' : 'bg-rose-500'
              }`}
            >
              {det.recognized ? `${det.name} (${det.confidence}%)` : 'Unknown'}
            </div>
          </div>
        );
      })}
    </>
  );
}
