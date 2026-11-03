import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { X, Server, RefreshCw, CheckCircle2, AlertCircle, Info, Sparkles, Terminal } from 'lucide-react';
import { api, DEFAULT_BACKEND_URL } from '../lib/api';

export const SettingsModal: React.FC = () => {
  const {
    settingsOpen,
    setSettingsOpen,
    backendUrl,
    updateBackendUrl,
    isDemoMode,
    toggleDemoMode,
    checkBackendConnection,
    connectionStatus,
  } = useApp();

  const [inputUrl, setInputUrl] = useState(backendUrl);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  if (!settingsOpen) return null;

  const handleSave = () => {
    updateBackendUrl(inputUrl);
    setTestResult(null);
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      // Temporarily test the input URL
      const tempUrl = inputUrl.replace(/\/+$/, '');
      const res = await fetch(`${tempUrl}/health`, { signal: AbortSignal.timeout(4000) });
      if (res.ok) {
        const data = await res.json();
        setTestResult({
          ok: true,
          message: `Connected successfully! Status: ${data.status}, Symbols: ${data.symbols?.join(', ')}`,
        });
      } else {
        setTestResult({
          ok: false,
          message: `HTTP ${res.status}: ${res.statusText}`,
        });
      }
    } catch (err: any) {
      setTestResult({
        ok: false,
        message: err.message || 'Connection refused or timed out',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleResetDefault = () => {
    setInputUrl(DEFAULT_BACKEND_URL);
    updateBackendUrl(DEFAULT_BACKEND_URL);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fadeIn">
      <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-lg w-full p-6 shadow-2xl space-y-6 relative text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
              <Server size={18} />
            </div>
            <div>
              <h2 className="font-semibold text-base text-slate-100">Environment & Pipeline Settings</h2>
              <p className="text-xs text-slate-400">Configure FastAPI backend connection or demo sandbox</p>
            </div>
          </div>
          <button
            onClick={() => setSettingsOpen(false)}
            className="p-1 rounded-md text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition cursor-pointer"
            aria-label="Close settings"
          >
            <X size={18} />
          </button>
        </div>

        {/* Demo vs Live Mode Toggle */}
        <div className="p-4 rounded-lg bg-slate-950/60 border border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-sm font-semibold text-slate-200">Data Source Mode</span>
              <p className="text-xs text-slate-400">
                {isDemoMode
                  ? 'Simulating Binance ticks, klines, features, and detector alerts'
                  : 'Connected to live FastAPI backend at configured URL'}
              </p>
            </div>
            <button
              onClick={() => toggleDemoMode()}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold transition cursor-pointer flex items-center gap-1.5 border ${
                isDemoMode
                  ? 'bg-purple-500/20 text-purple-300 border-purple-500/40 shadow-[0_0_10px_rgba(168,85,247,0.25)]'
                  : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 shadow-[0_0_10px_rgba(16,185,129,0.25)]'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  isDemoMode ? 'bg-purple-400' : 'bg-emerald-400 shadow-[0_0_6px_#34d399]'
                }`}
              />
              {isDemoMode ? 'DEMO MODE' : 'LIVE API'}
            </button>
          </div>
        </div>

        {/* Backend API Base URL */}
        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-300">
            FastAPI Backend Base URL
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={inputUrl}
              onChange={(e) => setInputUrl(e.target.value)}
              placeholder="http://localhost:8000"
              className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-100 placeholder-slate-600 focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500"
            />
            <button
              onClick={handleSave}
              className="px-3.5 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium transition cursor-pointer shadow-sm"
            >
              Apply
            </button>
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1">
            <span>Default: <code className="font-mono text-slate-300">{DEFAULT_BACKEND_URL}</code></span>
            <button
              onClick={handleResetDefault}
              className="text-cyan-400 hover:underline cursor-pointer"
            >
              Reset to Default
            </button>
          </div>
        </div>

        {/* Test Connection Button */}
        <div className="space-y-2">
          <button
            onClick={handleTest}
            disabled={testing}
            className="w-full py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700/80 text-slate-200 text-xs font-medium transition flex items-center justify-center gap-2 cursor-pointer border border-slate-700"
          >
            <RefreshCw size={13} className={testing ? 'animate-spin' : ''} />
            {testing ? 'Checking Connection...' : 'Test Backend Connection (GET /health)'}
          </button>

          {testResult && (
            <div
              className={`p-2.5 rounded-lg text-xs flex items-start gap-2 border ${
                testResult.ok
                  ? 'bg-emerald-950/40 border-emerald-800/60 text-emerald-200'
                  : 'bg-rose-950/40 border-rose-800/60 text-rose-200'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 size={15} className="text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle size={15} className="text-rose-400 shrink-0 mt-0.5" />
              )}
              <span className="font-mono text-[11px] break-all">{testResult.message}</span>
            </div>
          )}
        </div>

        {/* Local Setup Instructions */}
        <div className="p-3.5 rounded-lg bg-slate-950/70 border border-slate-800 text-xs space-y-2 text-slate-400">
          <div className="flex items-center gap-1.5 font-medium text-slate-300">
            <Terminal size={14} className="text-cyan-400" />
            <span>To start the Python backend locally:</span>
          </div>
          <pre className="p-2 rounded bg-slate-900 border border-slate-800 font-mono text-[11px] text-cyan-300 overflow-x-auto">
uvicorn backend.api.main:app --port 8000
          </pre>
          <p className="text-[11px] leading-relaxed">
            The API connects to Kafka for live ingestion and DuckDB for cached historical Parquet data.
          </p>
        </div>

        {/* Footer */}
        <div className="flex justify-end pt-2 border-t border-slate-800">
          <button
            onClick={() => setSettingsOpen(false)}
            className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
