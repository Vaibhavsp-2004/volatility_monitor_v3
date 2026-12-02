import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import {
  Activity,
  BarChart3,
  CalendarSearch,
  Scale,
  BellRing,
  GitBranch,
  Info,
  Clock,
  Sun,
  Moon,
  Settings,
  Wifi,
  WifiOff,
  RefreshCw,
  AlertCircle,
  X,
  Menu,
  Bot,
  LucideIcon,
} from 'lucide-react';

export type PageId =
  | 'live'
  | 'agents'
  | 'historical'
  | 'event-study'
  | 'compare'
  | 'alerts'
  | 'pipeline'
  | 'about';

interface HeaderProps {
  activePage: PageId;
  onPageChange: (page: PageId) => void;
}

export const Header: React.FC<HeaderProps> = ({ activePage, onPageChange }) => {
  const {
    timeMode,
    toggleTimeMode,
    theme,
    toggleTheme,
    connectionStatus,
    dataMode,
    isDemoMode,
    backendUrl,
    setSettingsOpen,
    showBackendUnreachableBanner,
    dismissBackendBanner,
    checkBackendConnection,
  } = useApp();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const navItems: { id: PageId; label: string; icon: LucideIcon }[] = [
    { id: 'live', label: 'Live Monitor', icon: Activity },
    { id: 'agents', label: 'Agents', icon: Bot },
    { id: 'historical', label: 'Historical', icon: BarChart3 },
    { id: 'event-study', label: 'Event Study', icon: CalendarSearch },
    { id: 'compare', label: 'Compare', icon: Scale },
    { id: 'alerts', label: 'Alerts Log', icon: BellRing },
    { id: 'pipeline', label: 'Pipeline', icon: GitBranch },
    { id: 'about', label: 'Methodology', icon: Info },
  ];

  const handleRetry = async () => {
    setRetrying(true);
    await checkBackendConnection();
    setRetrying(false);
  };

  return (
    <header className="sticky top-0 z-40 bg-slate-950/85 dark:bg-slate-950/85 backdrop-blur-md border-b border-slate-800/80 transition-colors">
      {/* Backend unreachable banner */}
      {showBackendUnreachableBanner && (
        <div className="bg-amber-950/70 border-b border-amber-800/60 px-4 py-2 text-xs text-amber-200 flex items-center justify-between gap-3 animate-fadeIn">
          <div className="flex items-center gap-2">
            <AlertCircle size={15} className="text-amber-400 shrink-0" />
            <span>
              Backend not reachable at{' '}
              <code className="px-1.5 py-0.5 rounded bg-amber-900/40 text-amber-300 font-mono">
                {backendUrl}
              </code>
              . Showing demo data with synthetic Binance stream.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={handleRetry}
              disabled={retrying}
              className="px-2.5 py-1 rounded bg-amber-800/60 hover:bg-amber-700/60 text-amber-100 font-medium transition flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw size={12} className={retrying ? 'animate-spin' : ''} />
              Retry
            </button>
            <button
              onClick={dismissBackendBanner}
              className="p-1 text-amber-400 hover:text-amber-200 transition cursor-pointer"
              aria-label="Dismiss banner"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Main bar */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6">
        <div className="flex items-center justify-between h-16 gap-2">
          {/* Left: Branding & Team */}
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-cyan-500/20 to-blue-600/30 border border-cyan-500/40 flex items-center justify-center shadow-[0_0_15px_rgba(6,182,212,0.25)]">
              <Activity size={20} className="text-cyan-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-100 tracking-tight text-base sm:text-lg">
                  Crypto Volatility Monitor
                </span>
                {isDemoMode && (
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wider bg-purple-500/15 text-purple-300 border border-purple-500/30">
                    Demo Data
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-400 hidden sm:block">
                RV College of Engineering • Team 13 (Stream Processing & Analytics)
              </div>
            </div>
          </div>

          {/* Center: Desktop Navigation */}
          <nav className="hidden lg:flex items-center gap-1 bg-slate-900/60 p-1 rounded-lg border border-slate-800/60">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activePage === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onPageChange(item.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition flex items-center gap-1.5 cursor-pointer ${
                    isActive
                      ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 shadow-[0_0_8px_rgba(6,182,212,0.2)]'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
                  }`}
                >
                  <Icon size={14} className={isActive ? 'text-cyan-400' : 'text-slate-400'} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right: Controls & Badges */}
          <div className="flex items-center gap-2">
            {/* Interactive Data Source Mode Pill / Button */}
            <button
              onClick={() => setSettingsOpen(true)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono font-bold border transition cursor-pointer shadow-sm ${
                dataMode === 'binance'
                  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40 shadow-[0_0_12px_rgba(16,185,129,0.25)] hover:bg-emerald-500/25'
                  : dataMode === 'fastapi'
                  ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40 hover:bg-cyan-500/25'
                  : 'bg-purple-500/15 text-purple-300 border-purple-500/40 hover:bg-purple-500/25'
              }`}
              title="Click to switch between Binance Live, FastAPI backend, or Demo"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  dataMode === 'binance'
                    ? 'bg-emerald-400 shadow-[0_0_8px_#34d399] animate-pulse'
                    : dataMode === 'fastapi'
                    ? 'bg-cyan-400'
                    : 'bg-purple-400'
                }`}
              />
              <span>
                {dataMode === 'binance'
                  ? 'Binance Live'
                  : dataMode === 'fastapi'
                  ? 'FastAPI'
                  : 'Demo Mode'}
              </span>
            </button>

            {/* Time Mode Toggle */}
            <button
              onClick={toggleTimeMode}
              className="px-2.5 py-1.5 rounded-md text-xs font-mono font-semibold bg-slate-900 border border-slate-800 text-slate-300 hover:text-cyan-300 hover:border-slate-700 transition flex items-center gap-1.5 cursor-pointer shadow-sm"
              title={`Switch time display (current: ${timeMode})`}
            >
              <Clock size={13} className="text-slate-400" />
              <span>{timeMode}</span>
            </button>

            {/* Theme Toggle */}
            <button
              onClick={toggleTheme}
              className="p-1.5 rounded-md bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700 transition cursor-pointer"
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>

            {/* Settings Button */}
            <button
              onClick={() => setSettingsOpen(true)}
              className="p-1.5 rounded-md bg-slate-900 border border-slate-800 text-slate-400 hover:text-cyan-300 hover:border-slate-700 transition cursor-pointer"
              title="Connection and app settings"
              aria-label="Open settings"
            >
              <Settings size={15} />
            </button>

            {/* Mobile menu toggle */}
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="lg:hidden p-1.5 rounded-md bg-slate-900 border border-slate-800 text-slate-300 hover:text-white"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile nav drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-t border-slate-800 bg-slate-950 px-4 py-3 space-y-1">
          {/* Mobile connection status */}
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-800/80 text-xs">
            <span className="text-slate-400">Connection Status:</span>
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded font-mono text-[11px] font-medium border ${
                connectionStatus === 'Live' || connectionStatus === 'Binance Live'
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                  : connectionStatus === 'Demo'
                  ? 'bg-purple-500/10 text-purple-400 border-purple-500/30'
                  : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-current" />
              {connectionStatus}
            </span>
          </div>

          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  onPageChange(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full px-3 py-2 rounded-md text-xs font-medium transition flex items-center gap-2 cursor-pointer ${
                  isActive
                    ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                }`}
              >
                <Icon size={16} className={isActive ? 'text-cyan-400' : 'text-slate-400'} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </header>
  );
};
