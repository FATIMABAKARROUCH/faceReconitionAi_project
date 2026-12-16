import React, { useEffect, useState } from 'react';
import {
  Users,
  UserCheck,
  UserX,
  TrendingUp,
  ArrowRight,
  Calendar,
  Sparkles,
  RefreshCw,
} from 'lucide-react';
import { api } from '../api';
import Avatar from '../components/Avatar';

export default function DashboardView({ onNavigate }) {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [subject, setSubject] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.getDashboard(date, subject);
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, [date, subject]);

  const stats = data?.stats || {
    total_students: 0,
    total_encodings: 0,
    present_today: 0,
    absent_today: 0,
    attendance_rate: 0,
    trend: [],
    subjects_chart: [],
    recent_activity: [],
  };

  const maxTrend = Math.max(
    1,
    ...(stats.trend || []).map((t) => Math.max(t.present + t.absent, t.present, 1))
  );

  return (
    <div className="space-y-6 fade-in">
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 tracking-tight">
            Attendance Overview
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Real-time biometric attendance metrics from your SQLite database.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="relative flex items-center">
            <Calendar className="h-4 w-4 text-slate-400 absolute left-3 pointer-events-none" />
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-xl text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          <select
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          >
            <option value="">All Subjects</option>
            {(data?.subjects || []).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <button
            onClick={loadDashboard}
            className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium bg-white border border-slate-200 rounded-xl text-slate-700 hover:bg-slate-50 transition"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin text-blue-600' : ''}`} />
            Refresh
          </button>

          <button
            onClick={() => onNavigate('recognition')}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-blue-600 text-white rounded-xl hover:bg-blue-700 shadow-sm shadow-blue-600/20 transition"
          >
            <Sparkles className="h-4 w-4" />
            Start Recognition
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
          {error}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          title="Registered Students"
          value={stats.total_students}
          subtitle={`${stats.total_encodings} face encodings stored`}
          icon={Users}
          accent="blue"
        />
        <StatCard
          title="Present Today"
          value={stats.present_today}
          subtitle={`Checked in on ${stats.date}`}
          icon={UserCheck}
          accent="emerald"
        />
        <StatCard
          title="Absent / Unmarked"
          value={stats.absent_today}
          subtitle="Remaining enrolled students"
          icon={UserX}
          accent="rose"
        />
        <StatCard
          title="Attendance Rate"
          value={`${stats.attendance_rate}%`}
          subtitle={subject ? `Subject: ${subject}` : 'Across all subjects'}
          icon={TrendingUp}
          accent="navy"
        />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-base font-semibold text-navy-900">7-Day Attendance Trend</h2>
              <p className="text-xs text-slate-500">Daily present vs. absent students</p>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <span className="flex items-center gap-1.5 text-slate-600">
                <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />
                Present
              </span>
              <span className="flex items-center gap-1.5 text-slate-600">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-200" />
                Absent
              </span>
            </div>
          </div>

          <div className="h-56 flex items-end justify-between gap-3 pt-4 px-1">
            {(stats.trend || []).map((day) => {
              const presentPct = Math.round((day.present / maxTrend) * 100);
              const absentPct = Math.round((day.absent / maxTrend) * 100);
              return (
                <div key={day.date} className="flex-1 flex flex-col items-center gap-2 group">
                  <div className="w-full max-w-[42px] h-44 flex flex-col justify-end gap-1 rounded-xl bg-slate-50 p-1 border border-slate-100">
                    {day.absent > 0 && (
                      <div
                        style={{ height: `${Math.max(absentPct, 8)}%` }}
                        title={`${day.label}: ${day.absent} Absent`}
                        className="w-full rounded-md bg-slate-200 transition-all duration-300"
                      />
                    )}
                    {day.present > 0 ? (
                      <div
                        style={{ height: `${Math.max(presentPct, 10)}%` }}
                        title={`${day.label}: ${day.present} Present`}
                        className="w-full rounded-md bg-gradient-to-t from-blue-600 to-sky-400 transition-all duration-300 group-hover:from-blue-700 group-hover:to-sky-500"
                      />
                    ) : (
                      <div className="w-full h-1 rounded bg-slate-200/70" />
                    )}
                  </div>
                  <div className="text-center">
                    <div className="text-[11px] font-medium text-slate-600">{day.label}</div>
                    <div className="text-[10px] text-slate-400 tabular-nums">
                      {day.present}P / {day.absent}A
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs flex flex-col">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-navy-900">By Subject</h2>
            <p className="text-xs text-slate-500">Attendance breakdown across sessions</p>
          </div>

          {stats.subjects_chart.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-sm text-slate-400 text-center py-10">
              No subject sessions recorded yet.
            </div>
          ) : (
            <div className="space-y-4 flex-1">
              {stats.subjects_chart.map((item) => {
                const total = item.present + item.absent || 1;
                const pct = Math.round((item.present / total) * 100);
                return (
                  <div key={item.subject} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-navy-900 truncate">{item.subject}</span>
                      <span className="text-slate-500 tabular-nums">
                        {item.present}/{total} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-navy-800 to-blue-600 transition-all duration-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <button
            onClick={() => onNavigate('records')}
            className="mt-4 pt-3 border-t border-slate-100 inline-flex items-center justify-between text-xs font-semibold text-blue-600 hover:text-blue-700"
          >
            View full attendance reports
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Recent Activity */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-navy-900">Recent Attendance Activity</h2>
            <p className="text-xs text-slate-500">Latest verified face recognition check-ins</p>
          </div>
          <button
            onClick={() => onNavigate('records')}
            className="text-xs font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1"
          >
            All Records <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {stats.recent_activity.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            No attendance records yet. Run a recognition session to see live check-ins here.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100">
                  <th className="py-3 px-5">Student</th>
                  <th className="py-3 px-4">Student ID</th>
                  <th className="py-3 px-4">Subject</th>
                  <th className="py-3 px-4">Date & Time</th>
                  <th className="py-3 px-5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {stats.recent_activity.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3 px-5">
                      <div className="flex items-center gap-3">
                        <Avatar name={row.student_name} photoUrl={row.photo_url} size="sm" />
                        <div>
                          <div className="font-medium text-navy-900">{row.student_name}</div>
                          {row.department && (
                            <div className="text-xs text-slate-400">{row.department}</div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600">
                      {row.student_code}
                    </td>
                    <td className="py-3 px-4">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg text-xs font-medium bg-slate-100 text-slate-700">
                        {row.subject}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-600 tabular-nums text-xs">
                      {row.date} <span className="text-slate-400">•</span> {row.time}
                    </td>
                    <td className="py-3 px-5 text-right">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${
                          row.status === 'Present'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                            : 'bg-rose-50 text-rose-700 border border-rose-200/70'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            row.status === 'Present' ? 'bg-emerald-500' : 'bg-rose-500'
                          }`}
                        />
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

function StatCard({ title, value, subtitle, icon: Icon, accent }) {
  const styles = {
    blue: 'bg-blue-50 text-blue-600 border-blue-100',
    emerald: 'bg-emerald-50 text-emerald-600 border-emerald-100',
    rose: 'bg-rose-50 text-rose-600 border-rose-100',
    navy: 'bg-navy-900 text-sky-400 border-navy-800',
  }[accent];

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs hover:shadow-sm transition-shadow">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">{title}</p>
          <p className="mt-2 text-3xl font-bold text-navy-900 tabular-nums">{value}</p>
          <p className="mt-1 text-xs text-slate-500 whitespace-nowrap">{subtitle}</p>
        </div>
        <div className={`h-11 w-11 rounded-xl border flex items-center justify-center ${styles}`}>
          <Icon className="h-5 w-5" />
        </div>
      </div>
    </div>
  );
}
