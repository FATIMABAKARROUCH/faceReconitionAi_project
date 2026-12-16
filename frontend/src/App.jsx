import React, { useState } from 'react';
import { Menu, ScanFace } from 'lucide-react';
import Sidebar from './components/Sidebar';
import RecognitionView from './views/RecognitionView';
import StudentsView from './views/StudentsView';
import RecordsView from './views/RecordsView';

export default function App() {
  const [activeTab, setActiveTab] = useState('recognition');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [recognitionRunning, setRecognitionRunning] = useState(false);

  const titles = {
    recognition: 'Face Recognition',
    students: 'Students',
    records: 'Attendance Records',
  };

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      <Sidebar
        activeTab={activeTab}
        onSelect={setActiveTab}
        recognitionRunning={recognitionRunning}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white/90 backdrop-blur-md border-b border-slate-200/80 px-4 sm:px-8 flex items-center justify-between sticky top-0 z-20">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-xl text-slate-600 hover:bg-slate-100"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="text-sm font-semibold text-navy-900">
              {titles[activeTab]}
            </div>
          </div>

          <button
            onClick={() => setActiveTab('recognition')}
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
              recognitionRunning
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200'
            }`}
          >
            <ScanFace className="h-3.5 w-3.5" />
            {recognitionRunning ? 'Recognition Live' : 'AI Camera Ready'}
          </button>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {activeTab === 'recognition' && (
            <RecognitionView
              onSessionChange={setRecognitionRunning}
              onViewRecords={() => setActiveTab('records')}
            />
          )}
          {activeTab === 'students' && <StudentsView />}
          {activeTab === 'records' && <RecordsView />}
        </main>
      </div>
    </div>
  );
}
