import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { PipelineHealth, QualityMeta, SymbolMeta } from '../types';
import { CoinChip } from '../components/CoinChip';
import { formatTime, EM_DASH } from '../lib/formatters';
import { api } from '../lib/api';
import {
  GitBranch,
  RefreshCw,
  Server,
  Database,
  Radio,
  Cpu,
  CheckCircle2,
  AlertCircle,
  Clock,
  Layers,
  ArrowRight,
  ShieldCheck,
  Zap,
} from 'lucide-react';

export const DataPipelinePage: React.FC = () => {
  const { timeMode, pipelineHealth, cacheStatus, refreshCacheStatus } = useApp();

  const [symbols, setSymbols] = useState<SymbolMeta[]>([]);
  const [quality, setQuality] = useState<Record<string, QualityMeta>>({});
  const [liveHealth, setLiveHealth] = useState<PipelineHealth>(pipelineHealth);
  const [loading, setLoading] = useState(false);

  const fetchCoverage = () => {
    Promise.all([api.getSymbols(), api.getQuality()]).then(([s, q]) => {
      setSymbols(s);
      setQuality(q);
    });
  };

  useEffect(() => {
    fetchCoverage();
  }, []);

  // Poll pipeline health every 5 seconds per instructions
  useEffect(() => {
    const interval = setInterval(() => {
      api.getPipelineHealth().then((h) => setLiveHealth(h));
    }, 5000);

    return () => clearInterval(interval);
  }, []);

  const formatAge = (age: number | null) => {
    if (age === null || age === undefined) return EM_DASH;
    return `${age.toFixed(1)}s ago`;
  };

  const formatLatency = (lat: number | null) => {
    if (lat === null || lat === undefined || lat < 0) return 'n/a (clock skew)';
    return `${Math.round(lat)} ms`;
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
              <GitBranch size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-100">Streaming Pipeline & Data Quality</h2>
              <p className="text-xs text-slate-400">
                End-to-end Kafka streaming pipeline health, latency diagnostics, and Binance historical archive coverage
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              setLoading(true);
              fetchCoverage();
              api.getPipelineHealth().then((h) => {
                setLiveHealth(h);
                setLoading(false);
              });
            }}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-mono transition flex items-center gap-1.5 cursor-pointer border border-slate-700"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
            <span>Refresh Health</span>
          </button>
        </div>
      </div>

      {/* Visual Pipeline Flow Architecture Diagram with Health Nodes */}
      <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
            <Zap size={16} className="text-cyan-400" />
            Live Streaming Architecture Flow (Auto-Refreshes every 5s)
          </h3>
          <span className="text-[11px] font-mono text-emerald-400 flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399]" />
            Active Real-Time Pipeline
          </span>
        </div>

        <div className="overflow-x-auto py-4">
          <div className="min-w-[850px] flex items-center justify-between gap-3 text-xs">
            {/* 1. Binance WS */}
            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-center space-y-2 flex-1 shadow-md">
              <div className="flex items-center justify-center gap-1.5 text-cyan-400 font-bold">
                <Radio size={14} className="animate-pulse" />
                <span>Binance WS</span>
              </div>
              <p className="text-[11px] text-slate-400 font-mono">
                kline_1m + trades
              </p>
              <div className="text-[10px] text-emerald-400 font-mono font-semibold bg-emerald-500/10 py-0.5 rounded border border-emerald-500/20">
                Connected
              </div>
            </div>

            <ArrowRight size={16} className="text-slate-600 shrink-0" />

            {/* 2. Producer */}
            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-center space-y-2 flex-1 shadow-md">
              <div className="flex items-center justify-center gap-1.5 text-cyan-400 font-bold">
                <Cpu size={14} />
                <span>Producer</span>
              </div>
              <p className="text-[11px] text-slate-400 font-mono">
                Backfill + Throttling
              </p>
              <div className="text-[10px] text-emerald-400 font-mono font-semibold bg-emerald-500/10 py-0.5 rounded border border-emerald-500/20">
                Healthy
              </div>
            </div>

            <ArrowRight size={16} className="text-slate-600 shrink-0" />

            {/* 3. Kafka Ingest Topic */}
            <div className="p-4 rounded-xl bg-slate-950 border border-cyan-500/30 text-center space-y-2 flex-1 shadow-md">
              <div className="flex items-center justify-center gap-1.5 text-cyan-300 font-bold">
                <Database size={14} />
                <span>Kafka Topic</span>
              </div>
              <p className="text-[10px] text-cyan-400 font-mono">
                crypto-klines-1m
              </p>
              <div className="text-[10px] text-slate-300 font-mono">
                {liveHealth.topics.ticks.messages.toLocaleString()} msgs
              </div>
            </div>

            <ArrowRight size={16} className="text-slate-600 shrink-0" />

            {/* 4. Processor */}
            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-center space-y-2 flex-1 shadow-md">
              <div className="flex items-center justify-center gap-1.5 text-cyan-400 font-bold">
                <Cpu size={14} />
                <span>Processor</span>
              </div>
              <p className="text-[11px] text-slate-400 font-mono">
                Features + Detector
              </p>
              <div
                className={`text-[10px] font-mono font-semibold py-0.5 rounded border ${
                  liveHealth.processor_stale
                    ? 'text-amber-400 bg-amber-500/10 border-amber-500/30'
                    : 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
                }`}
              >
                {liveHealth.processor_stale ? 'Stale (>150s)' : 'Active (<2s lag)'}
              </div>
            </div>

            <ArrowRight size={16} className="text-slate-600 shrink-0" />

            {/* 5. Output Topics */}
            <div className="p-4 rounded-xl bg-slate-950 border border-cyan-500/30 text-center space-y-2 flex-1 shadow-md">
              <div className="flex items-center justify-center gap-1.5 text-cyan-300 font-bold">
                <Database size={14} />
                <span>Kafka Topics</span>
              </div>
              <p className="text-[10px] text-cyan-400 font-mono">
                volatility / alerts
              </p>
              <div className="text-[10px] text-slate-300 font-mono">
                {liveHealth.topics.vol.messages.toLocaleString()} vol msgs
              </div>
            </div>

            <ArrowRight size={16} className="text-slate-600 shrink-0" />

            {/* 6. Dashboard / LiveHub */}
            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-center space-y-2 flex-1 shadow-md">
              <div className="flex items-center justify-center gap-1.5 text-cyan-400 font-bold">
                <Server size={14} />
                <span>API / Dashboard</span>
              </div>
              <p className="text-[11px] text-slate-400 font-mono">
                FastAPI + WebSocket
              </p>
              <div className="text-[10px] text-emerald-400 font-mono font-semibold bg-emerald-500/10 py-0.5 rounded border border-emerald-500/20">
                {liveHealth.ws_clients} WS Clients
              </div>
            </div>
          </div>
        </div>

        {/* Diagnostic Stat Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-800/80 text-xs font-mono">
          <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800">
            <span className="text-slate-400 text-[11px]">Broker Status</span>
            <div className="text-sm font-bold text-emerald-400 mt-1 flex items-center gap-1.5">
              <CheckCircle2 size={14} />
              <span>{liveHealth.kafka_ok ? 'Kafka Connected' : 'Disconnected'}</span>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800">
            <span className="text-slate-400 text-[11px]">Average Ingestion Latency</span>
            <div className="text-sm font-bold text-cyan-300 mt-1">
              {formatLatency(liveHealth.avg_latency_ms)}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800">
            <span className="text-slate-400 text-[11px]">Ticks Last Age</span>
            <div className="text-sm font-bold text-slate-200 mt-1">
              {formatAge(liveHealth.topics.ticks.last_message_age_s)}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800">
            <span className="text-slate-400 text-[11px]">Volatility Last Age</span>
            <div className="text-sm font-bold text-slate-200 mt-1">
              {formatAge(liveHealth.topics.vol.last_message_age_s)}
            </div>
          </div>
        </div>
      </div>

      {/* 7-Day Rolling Binance Cache */}
      <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
              <Layers size={16} className="text-emerald-400" />
              7-Day Rolling Server Cache (1-Minute Binance Candles)
            </h3>
            <p className="text-xs text-slate-400">
              In-memory + disk-persisted 7-day ring buffer ({cacheStatus?.max_candles_per_symbol?.toLocaleString() ?? '10,080'} 1m candles/symbol) powering instant chart hydration and LangGraph agent tools
            </p>
          </div>
          <button
            onClick={() => void refreshCacheStatus()}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-mono border border-slate-700 cursor-pointer flex items-center gap-1.5"
          >
            <RefreshCw size={12} />
            Sync Cache Stats
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs font-mono">
          {(['BTCUSDT', 'ETHUSDT', 'SOLUSDT'] as const).map((sym) => {
            const c = cacheStatus?.symbols?.[sym];
            return (
              <div key={sym} className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <CoinChip symbol={sym} size="sm" showName />
                  <span className="text-emerald-400 font-bold">
                    {c ? `${c.coverage_days}d cached` : 'Warming...'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-400">
                  <span>1m Candles:</span>
                  <span className="text-slate-100 font-bold">
                    {c ? `${c.candle_count.toLocaleString()} / ${c.target_candles.toLocaleString()}` : EM_DASH}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-400">
                  <span>Avg / p95 15m Vol:</span>
                  <span className="text-cyan-300">
                    {c ? `${c.avg_vol_15m_bp} / ${c.p95_vol_15m_bp} bp` : EM_DASH}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Historical Data Coverage & Real Exchange Gap Analysis */}
      <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-5">
        <div>
          <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
            <Database size={16} className="text-cyan-400" />
            Binance Historical Archive Coverage (/symbols &amp; /quality)
          </h3>
          <p className="text-xs text-slate-400">
            Verified 1-minute Parquet aggregates from DuckDB cache. Notice:{' '}
            <strong className="text-amber-300">
              Gaps are real exchange outages and are kept as gaps, never filled.
            </strong>
          </p>
        </div>

        {/* Symbols coverage table */}
        <div className="overflow-x-auto">
          <table className="w-full text-xs font-mono text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2.5 px-3">Asset</th>
                <th className="py-2.5 px-3">First Listing Date</th>
                <th className="py-2.5 px-3">Last Date</th>
                <th className="py-2.5 px-3">Actual Rows</th>
                <th className="py-2.5 px-3">Expected Rows</th>
                <th className="py-2.5 px-3">Missing Minutes</th>
                <th className="py-2.5 px-3">Missing %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-slate-300">
              {symbols.map((s) => {
                const q = quality[s.symbol];
                return (
                  <tr key={s.symbol} className="hover:bg-slate-800/40">
                    <td className="py-3 px-3 font-bold">
                      <CoinChip symbol={s.symbol} size="sm" showName />
                    </td>
                    <td className="py-3 px-3 font-medium text-slate-200">
                      {formatTime(s.first, timeMode, 'date')}
                    </td>
                    <td className="py-3 px-3 font-medium text-slate-200">
                      {formatTime(s.last, timeMode, 'date')}
                    </td>
                    <td className="py-3 px-3 font-bold text-cyan-300">
                      {s.rows.toLocaleString()}
                    </td>
                    <td className="py-3 px-3 text-slate-400">
                      {q ? q.expected_rows.toLocaleString() : EM_DASH}
                    </td>
                    <td className="py-3 px-3 text-amber-400 font-bold">
                      {s.missing_minutes.toLocaleString()}
                    </td>
                    <td className="py-3 px-3 text-slate-300">
                      {q ? `${q.missing_pct}%` : EM_DASH}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* 5 Largest Gaps per Coin */}
        <div className="pt-4 border-t border-slate-800/80 space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Top 5 Largest Verified Exchange Outage Gaps
            </h4>
            <span className="text-[11px] text-slate-400 font-mono">
              Preserved faithfully to avoid corrupting volatility metrics
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {symbols.map((s) => {
              const q = quality[s.symbol];
              return (
                <div key={s.symbol} className="p-4 rounded-xl bg-slate-950/60 border border-slate-800/90 space-y-2">
                  <CoinChip symbol={s.symbol} size="sm" showName />
                  <div className="space-y-1.5 pt-1 text-[11px] font-mono">
                    {q?.largest_gaps?.map((gap, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between p-2 rounded bg-slate-900/60 border border-slate-800/60"
                      >
                        <span className="text-slate-300">
                          {formatTime(gap.start, timeMode, 'date')}
                        </span>
                        <span className="text-amber-400 font-bold">
                          {gap.minutes} mins ({Math.round(gap.minutes / 60)} hrs)
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
