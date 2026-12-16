import React, { useEffect, useState } from 'react';
import {
  Camera,
  Sliders,
  UserCog,
  Save,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { api } from '../api';

export default function SettingsView({ onSettingsSaved }) {
  const [settings, setSettings] = useState({
    camera_index: 0,
    tolerance: 0.5,
    confirm_frames: 3,
    frame_scale: 0.25,
    default_subject: 'General',
    auto_mark_absent: true,
    institution_name: 'FaceAttend AI',
    admin_name: 'System Admin',
    admin_email: 'admin@faceattend.ai',
  });
  const [cameras, setCameras] = useState([]);
  const [probing, setProbing] = useState(false);
  const [snapshotUrl, setSnapshotUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api.getSettings().then((res) => {
      if (res.settings) setSettings(res.settings);
    }).catch((err) => setError(err.message));
  }, []);

  const handleProbeCameras = async () => {
    setProbing(true);
    setError('');
    try {
      const res = await api.probeCameras();
      setCameras(res.cameras || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setProbing(false);
    }
  };

  const handleTestSnapshot = () => {
    setSnapshotUrl(`/api/camera/snapshot?camera_index=${settings.camera_index}&ts=${Date.now()}`);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg('');
    setError('');
    try {
      const res = await api.updateSettings(settings);
      setSettings(res.settings);
      setSavedMsg('Settings saved to attendance.db.');
      if (onSettingsSaved) onSettingsSaved(res.settings);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-6 fade-in max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 tracking-tight">System Settings</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Configure camera hardware, face recognition thresholds, and administrator preferences.
          </p>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-blue-600 text-white rounded-xl hover:bg-blue-700 shadow-sm shadow-blue-600/20 disabled:opacity-60 transition"
        >
          <Save className="h-4 w-4" />
          {saving ? 'Saving...' : 'Save Preferences'}
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {savedMsg && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {savedMsg}
        </div>
      )}

      {/* Camera Configuration */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-xs space-y-4">
        <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
          <div className="h-9 w-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <Camera className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-navy-900">Camera Configuration</h2>
            <p className="text-xs text-slate-500">Select and test the OpenCV camera device index</p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              Server Camera Index
            </label>
            <select
              value={settings.camera_index}
              onChange={(e) => setSettings({ ...settings, camera_index: Number(e.target.value) })}
              className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              {[0, 1, 2, 3].map((idx) => (
                <option key={idx} value={idx}>
                  Camera {idx} {idx === 0 ? '(Default Built-in)' : '(External)'}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleProbeCameras}
              disabled={probing}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold bg-slate-100 text-navy-900 rounded-xl hover:bg-slate-200 transition"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${probing ? 'animate-spin' : ''}`} />
              Detect Cameras
            </button>
            <button
              type="button"
              onClick={handleTestSnapshot}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold bg-navy-900 text-white rounded-xl hover:bg-navy-800 transition"
            >
              <Camera className="h-3.5 w-3.5 text-sky-400" />
              Test Snapshot
            </button>
          </div>
        </div>

        {cameras.length > 0 && (
          <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-100">
            Detected OpenCV devices:{' '}
            {cameras.map((c) => c.label).join(', ')}
          </div>
        )}

        {snapshotUrl && (
          <div className="mt-3 rounded-xl overflow-hidden border border-slate-200 bg-navy-950 max-w-sm">
            <img
              src={snapshotUrl}
              alt="Camera Test"
              onError={() => {
                setSnapshotUrl('');
                setError(`Camera index ${settings.camera_index} did not return a frame.`);
              }}
              className="w-full h-auto"
            />
          </div>
        )}
      </div>

      {/* AI Engine Preferences */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-xs space-y-5">
        <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
          <div className="h-9 w-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center">
            <Sliders className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-navy-900">AI Recognition Engine</h2>
            <p className="text-xs text-slate-500">
              Fine-tune <code className="text-xs">face_recognition</code> distance tolerance and frame verification
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div>
            <div className="flex justify-between text-xs font-semibold text-slate-600 mb-1.5">
              <span>Distance Tolerance</span>
              <span className="font-mono text-blue-600">{settings.tolerance}</span>
            </div>
            <input
              type="range"
              min="0.35"
              max="0.65"
              step="0.01"
              value={settings.tolerance}
              onChange={(e) => setSettings({ ...settings, tolerance: Number(e.target.value) })}
              className="w-full accent-blue-600"
            />
            <p className="text-[11px] text-slate-400 mt-1">
              Lower is stricter (0.50 recommended, matches your CLI default).
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              Confirmation Frames (anti-false-positive)
            </label>
            <input
              type="number"
              min="1"
              max="10"
              value={settings.confirm_frames}
              onChange={(e) => setSettings({ ...settings, confirm_frames: Number(e.target.value) })}
              className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              Processing Frame Scale
            </label>
            <select
              value={settings.frame_scale}
              onChange={(e) => setSettings({ ...settings, frame_scale: Number(e.target.value) })}
              className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value={0.25}>0.25x (Fastest — CLI default)</option>
              <option value={0.5}>0.50x (Balanced)</option>
              <option value={1}>1.00x (Full Resolution)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              Default Session Subject
            </label>
            <input
              type="text"
              value={settings.default_subject}
              onChange={(e) => setSettings({ ...settings, default_subject: e.target.value })}
              className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
        </div>
      </div>

      {/* Account & Organization */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-xs space-y-4">
        <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
          <div className="h-9 w-9 rounded-xl bg-navy-900 text-sky-400 flex items-center justify-center">
            <UserCog className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-navy-900">Account & Organization</h2>
            <p className="text-xs text-slate-500">Workspace branding and administrator identity</p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              Institution / Brand Name
            </label>
            <input
              type="text"
              value={settings.institution_name}
              onChange={(e) => setSettings({ ...settings, institution_name: e.target.value })}
              className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              Administrator Name
            </label>
            <input
              type="text"
              value={settings.admin_name}
              onChange={(e) => setSettings({ ...settings, admin_name: e.target.value })}
              className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              Administrator Email
            </label>
            <input
              type="email"
              value={settings.admin_email}
              onChange={(e) => setSettings({ ...settings, admin_email: e.target.value })}
              className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
        </div>
      </div>
    </form>
  );
}
