import React from 'react';
import { ScanFace, Users, ClipboardList, X } from 'lucide-react';

const NAV_ITEMS = [
  { id: 'recognition', label: 'Face Recognition', icon: ScanFace },
  { id: 'students', label: 'Students', icon: Users },
  { id: 'records', label: 'Attendance Records', icon: ClipboardList },
];

export default function Sidebar({
  activeTab,
  onSelect,
  recognitionRunning = false,
  mobileOpen = false,
  onCloseMobile,
}) {
  const handleSelect = (id) => {
    onSelect(id);
    if (onCloseMobile) onCloseMobile();
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/60 backdrop-blur-xs lg:hidden"
          onClick={onCloseMobile}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 w-60 bg-navy-900 text-slate-200 flex flex-col border-r border-slate-800/80 transition-transform duration-200 lg:translate-x-0 lg:static lg:shrink-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800/80">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-blue-500 to-sky-400 flex items-center justify-center shadow-lg shadow-blue-500/20">
              <ScanFace className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="text-sm font-semibold text-white tracking-tight leading-tight">
                FaceAttend AI
              </div>
              <div className="text-[11px] text-sky-400/90 font-medium">
                Attendance System
              </div>
            </div>
          </div>
          <button
            onClick={onCloseMobile}
            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1.5 overflow-y-auto">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                onClick={() => handleSelect(id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  active
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/25'
                    : 'text-slate-300 hover:text-white hover:bg-navy-800'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className={`h-4 w-4 ${active ? 'text-white' : 'text-slate-400'}`} />
                  {label}
                </span>
                {id === 'recognition' && recognitionRunning && (
                  <span className="flex h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80">
          <div className="text-[11px] text-slate-400">
            SQLite: <code className="text-slate-300">attendance.db</code>
          </div>
        </div>
      </aside>
    </>
  );
}
