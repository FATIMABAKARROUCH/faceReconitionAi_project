import React, { useEffect, useState } from 'react';
import {
  Search,
  Download,
  Calendar,
  Filter,
  CheckCircle2,
  XCircle,
  ClipboardList,
  Clock,
} from 'lucide-react';
import { api, FIXED_SUBJECT } from '../api';
import Avatar from '../components/Avatar';

export default function RecordsView() {
  const todayStr = new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState(todayStr);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [records, setRecords] = useState([]);
  const [summary, setSummary] = useState({ total: 0, present: 0, absent: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadRecords = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.listAttendance({ date, search, status });
      setRecords(res.records || []);
      setSummary(res.summary || { total: 0, present: 0, absent: 0 });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(loadRecords, 180);
    return () => clearTimeout(t);
  }, [date, status, search]);

  return (
    <div className="space-y-6 fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 tracking-tight">
            Attendance Records
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Daily attendance list for <strong className="text-navy-900">{FIXED_SUBJECT}</strong> on <strong className="text-navy-900">{date}</strong> — each day has its own separate list and CSV export.
          </p>
        </div>

        <a
          href={api.exportUrl(date)}
          download
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold bg-navy-900 text-white rounded-xl hover:bg-navy-800 shadow-sm transition shrink-0"
        >
          <Download className="h-4 w-4 text-sky-400" />
          Export CSV ({date})
        </a>
      </div>

      {/* Filters & Summary */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-3 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student or ID..."
              className="w-full pl-10 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div className="relative flex items-center">
            <Calendar className="h-4 w-4 text-slate-400 absolute left-3 pointer-events-none" />
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value || todayStr)}
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div className="relative flex items-center">
            <Filter className="h-4 w-4 text-slate-400 absolute left-3 pointer-events-none" />
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="">All Statuses</option>
              <option value="Present">Present</option>
              <option value="Absent">Absent</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 font-semibold">
              Subject: {FIXED_SUBJECT}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-medium">
              Total: {summary.total}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-semibold">
              Present: {summary.present}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 font-semibold">
              Absent: {summary.absent}
            </span>
          </div>

          {(status || search || date !== todayStr) && (
            <button
              onClick={() => {
                setDate(todayStr);
                setStatus('');
                setSearch('');
              }}
              className="text-blue-600 hover:text-blue-700 font-medium"
            >
              Reset to today
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
          {error}
        </div>
      )}

      {/* Records Table */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-400">Loading attendance logs...</div>
        ) : records.length === 0 ? (
          <div className="p-12 text-center">
            <ClipboardList className="h-10 w-10 text-slate-300 mx-auto mb-3" />
            <p className="text-sm font-medium text-slate-700">No {FIXED_SUBJECT} records yet</p>
            <p className="text-xs text-slate-400 mt-1">
              Run a face recognition session or clear filters to view {FIXED_SUBJECT} attendance records.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100">
                  <th className="py-3.5 px-5">Student</th>
                  <th className="py-3.5 px-4">Student ID</th>
                  <th className="py-3.5 px-4">Date</th>
                  <th className="py-3.5 px-4">Time</th>
                  <th className="py-3.5 px-4">Subject</th>
                  <th className="py-3.5 px-5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {records.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3 px-5">
                      <div className="flex items-center gap-3">
                        <Avatar name={row.student_name} photoUrl={row.photo_url} size="sm" />
                        <div>
                          <div className="font-semibold text-navy-900">{row.student_name}</div>
                          {row.department && (
                            <div className="text-xs text-slate-400">{row.department}</div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600">
                      {row.student_code}
                    </td>
                    <td className="py-3 px-4 tabular-nums text-slate-700">{row.date}</td>
                    <td className="py-3 px-4 tabular-nums text-slate-700">
                      <span className="inline-flex items-center gap-1.5 font-mono text-xs bg-slate-100 px-2 py-0.5 rounded-md text-slate-700">
                        <Clock className="h-3 w-3 text-slate-400" />
                        {row.time}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg text-xs font-medium bg-blue-50 text-blue-700">
                        {row.subject}
                      </span>
                    </td>
                    <td className="py-3 px-5 text-right">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${
                          row.status === 'Present'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                            : 'bg-rose-50 text-rose-700 border border-rose-200/70'
                        }`}
                      >
                        {row.status === 'Present' ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5" />
                        )}
                        {row.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
