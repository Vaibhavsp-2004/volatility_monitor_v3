import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { X, Server, RefreshCw, CheckCircle2, AlertCircle, Radio, Terminal, Sparkles, Database } from 'lucide-react';
import { DEFAULT_BACKEND_URL } from '../lib/api';
import { DataSourceMode } from '../types';

export const SettingsModal: React.FC = () => {
  const {
    settingsOpen,
    setSettingsOpen,
    backendUrl,
    updateBackendUrl,
    dataMode,
    setDataMode,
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
      <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-xl w-full p-6 shadow-2xl space-y-6 relative text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
              <Server size={18} />
            </div>
            <div>
              <h2 className="font-semibold text-base text-slate-100">Data Source & Environment Settings</h2>
              <p className="text-xs text-slate-400">Configure real Binance live ingestion, FastAPI backend, or demo</p>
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

        {/* 3 Data Source Modes */}
        <div className="space-y-3">
          <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider">
            Select Data Source Pipeline
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* 1. Real Binance Live */}
            <button
              onClick={() => setDataMode('binance')}
              className={`p-3.5 rounded-xl border text-left space-y-1.5 transition cursor-pointer relative ${
                dataMode === 'binance'
                  ? 'bg-emerald-500/15 border-emerald-500/60 shadow-[0_0_12px_rgba(16,185,129,0.2)]'
                  : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-xs text-emerald-400 flex items-center gap-1.5">
                  <Radio size={14} className="animate-pulse" />
                  Binance Live
                </span>
                {dataMode === 'binance' && (
                  <CheckCircle2 size={14} className="text-emerald-400" />
                )}
              </div>
              <p className="text-[11px] text-slate-300 font-sans leading-tight">
                Real public trades &amp; 1m candles from Binance WebSocket + REST.
              </p>
              <div className="text-[10px] text-emerald-300/80 font-mono font-medium pt-1">
                Active / Recommended
              </div>
            </button>

            {/* 2. FastAPI Backend */}
            <button
              onClick={() => setDataMode('fastapi')}
              className={`p-3.5 rounded-xl border text-left space-y-1.5 transition cursor-pointer ${
                dataMode === 'fastapi'
                  ? 'bg-cyan-500/15 border-cyan-500/60 shadow-[0_0_12px_rgba(6,182,212,0.2)]'
                  : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-xs text-cyan-400 flex items-center gap-1.5">
                  <Server size={14} />
                  FastAPI API
                </span>
                {dataMode === 'fastapi' && (
                  <CheckCircle2 size={14} className="text-cyan-400" />
                )}
              </div>
              <p className="text-[11px] text-slate-300 font-sans leading-tight">
                Localhost or remote Python Kafka + DuckDB service.
              </p>
              <div className="text-[10px] text-slate-400 font-mono font-medium pt-1">
                ws://localhost:8000
              </div>
            </button>

            {/* 3. Demo Sandbox */}
            <button
              onClick={() => setDataMode('demo')}
              className={`p-3.5 rounded-xl border text-left space-y-1.5 transition cursor-pointer ${
                dataMode === 'demo'
                  ? 'bg-purple-500/15 border-purple-500/60 shadow-[0_0_12px_rgba(168,85,247,0.2)]'
                  : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-xs text-purple-400 flex items-center gap-1.5">
                  <Sparkles size={14} />
                  Demo Mode
                </span>
                {dataMode === 'demo' && (
                  <CheckCircle2 size={14} className="text-purple-400" />
                )}
              </div>
              <p className="text-[11px] text-slate-300 font-sans leading-tight">
                Simulated synthetic stream for offline tests.
              </p>
              <div className="text-[10px] text-slate-400 font-mono font-medium pt-1">
                Offline mock
              </div>
            </button>
          </div>
        </div>

        {/* Backend API Base URL (if using FastAPI mode) */}
        {dataMode === 'fastapi' && (
          <div className="space-y-2 pt-2 border-t border-slate-800">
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
                Reset
              </button>
            </div>

            <div className="pt-2">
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
                  className={`mt-2 p-2.5 rounded-lg text-xs flex items-start gap-2 border ${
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
          </div>
        )}

        {/* Binance Direct Stream Information */}
        {dataMode === 'binance' && (
          <div className="p-3.5 rounded-lg bg-emerald-950/20 border border-emerald-500/30 text-xs space-y-1.5 text-slate-300">
            <div className="flex items-center gap-1.5 font-bold text-emerald-400">
              <Radio size={14} className="animate-pulse" />
              <span>Direct Binance Public WebSocket + REST Connected</span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed font-sans">
              The application connects directly to Binance&apos;s public market endpoints (<code className="font-mono text-emerald-300">stream.binance.com:9443</code> and <code className="font-mono text-emerald-300">api.binance.com</code>).
              Closed 1-minute candles are buffered locally, and multi-horizon realized volatility, EWMA, Parkinson, and baseline Z-score spikes are computed live in real-time.
            </p>
          </div>
        )}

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
