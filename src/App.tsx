import React, { useEffect, useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Header, PageId } from './components/Header';
import { Footer } from './components/Footer';
import { SettingsModal } from './components/SettingsModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LiveMonitorPage } from './pages/LiveMonitorPage';
import { AgentOrchestrationPage } from './pages/AgentOrchestrationPage';
import { HistoricalExplorerPage } from './pages/HistoricalExplorerPage';
import { EventStudyPage } from './pages/EventStudyPage';
import { ComparePage } from './pages/ComparePage';
import { AlertsLogPage } from './pages/AlertsLogPage';
import { DataPipelinePage } from './pages/DataPipelinePage';
import { AboutMethodologyPage } from './pages/AboutMethodologyPage';
import { CoinChip } from './components/CoinChip';
import { TierBadge } from './components/TierBadge';
import { formatZScore, formatTime } from './lib/formatters';
import { Bot, Flame, X } from 'lucide-react';

const MainContent: React.FC = () => {
  const [activePage, setActivePage] = useState<PageId>('live');
  const {
    latestAlert,
    clearLatestAlertToast,
    timeMode,
    registerNavigateToAgents,
    requestAgentInvestigation,
  } = useApp();

  useEffect(() => {
    registerNavigateToAgents(() => setActivePage('agents'));
  }, [registerNavigateToAgents]);

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100 transition-colors">
      <Header activePage={activePage} onPageChange={setActivePage} />

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        {activePage === 'live' && <LiveMonitorPage />}
        {activePage === 'agents' && <AgentOrchestrationPage />}
        {activePage === 'historical' && <HistoricalExplorerPage />}
        {activePage === 'event-study' && <EventStudyPage />}
        {activePage === 'compare' && <ComparePage />}
        {activePage === 'alerts' && <AlertsLogPage />}
        {activePage === 'pipeline' && <DataPipelinePage />}
        {activePage === 'about' && <AboutMethodologyPage />}
      </main>

      {/* Real-time Alert Toast Notification */}
      {latestAlert && (
        <div className="fixed bottom-6 right-6 z-50 max-w-md w-full animate-slideUp">
          <div
            className={`p-4 rounded-xl border shadow-2xl backdrop-blur-md flex items-start justify-between gap-3 ${
              latestAlert.tier === 'High'
                ? 'bg-rose-950/90 border-rose-600/70 text-rose-100'
                : 'bg-amber-950/90 border-amber-600/70 text-amber-100'
            }`}
          >
            <div className="flex items-start gap-3">
              <div
                className={`p-2 rounded-lg shrink-0 ${
                  latestAlert.tier === 'High'
                    ? 'bg-rose-500/25 text-rose-300'
                    : 'bg-amber-500/25 text-amber-300'
                }`}
              >
                <Flame size={18} />
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-xs uppercase tracking-wider">
                    {latestAlert.escalated ? 'Tier Escalation Detected' : 'New Volatility Alert'}
                  </span>
                  <CoinChip symbol={latestAlert.symbol} size="sm" />
                  <TierBadge tier={latestAlert.tier} size="sm" />
                </div>
                <p className="text-xs font-mono leading-relaxed">{latestAlert.reason}</p>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[10px] font-mono opacity-80">
                    Time: {formatTime(latestAlert.time, timeMode, 'time')} | Z-Score:{' '}
                    {formatZScore(latestAlert.z)}
                  </span>
                  <button
                    onClick={() => {
                      const al = latestAlert;
                      clearLatestAlertToast();
                      requestAgentInvestigation(al);
                    }}
                    className="px-2 py-1 rounded bg-purple-600 hover:bg-purple-500 text-white text-[10px] font-mono font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Bot size={11} />
                    Investigate
                  </button>
                </div>
              </div>
            </div>

            <button
              onClick={clearLatestAlertToast}
              className="p-1 rounded text-slate-300 hover:text-white transition cursor-pointer shrink-0"
              aria-label="Dismiss alert toast"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      <Footer />
      <SettingsModal />
    </div>
  );
};

export function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <MainContent />
      </AppProvider>
    </ErrorBoundary>
  );
}

export default App;
