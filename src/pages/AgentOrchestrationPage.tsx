import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { CoinChip } from '../components/CoinChip';
import { TierBadge } from '../components/TierBadge';
import { formatBpMin, formatPrice, formatTime, formatZScore, EM_DASH } from '../lib/formatters';
import type {
  AgentTimelineEntry,
  AlertItem,
  CoinSymbol,
  InvestigationReportPayload,
} from '../types';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  ExternalLink,
  FileText,
  Flame,
  ListChecks,
  LogIn,
  LogOut,
  Newspaper,
  Play,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldAlert,
  Sliders,
  Sparkles,
  TrendingUp,
} from 'lucide-react';

const COINS: CoinSymbol[] = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'];

export const AgentOrchestrationPage: React.FC = () => {
  const {
    liveState,
    timeMode,
    selectedCoin,
    cacheStatus,
    refreshCacheStatus,
    applyThresholds,
    user,
    authReady,
    signInWithGoogle,
    signOutUser,
    savedInvestigations,
    cacheSnapshots,
    detectorConfigLogs,
    persistInvestigation,
    persistCacheSnapshot,
    pendingInvestigationAlert,
    clearPendingInvestigationAlert,
  } = useApp();

  const initialSymbol: CoinSymbol = selectedCoin === 'ALL' ? 'BTCUSDT' : selectedCoin;
  const [targetSymbol, setTargetSymbol] = useState<CoinSymbol>(initialSymbol);
  const [selectedAlert, setSelectedAlert] = useState<AlertItem | null>(null);
  const [includeNews, setIncludeNews] = useState(true);
  const [provider, setProvider] = useState<'auto' | 'gemini' | 'openrouter'>('auto');

  const [running, setRunning] = useState(false);
  const [activeNode, setActiveNode] = useState<string | null>(null);
  const [liveTimeline, setLiveTimeline] = useState<AgentTimelineEntry[]>([]);
  const [supervisorPlan, setSupervisorPlan] = useState<string>('');
  const [activatedAgents, setActivatedAgents] = useState<string[]>([]);
  const [report, setReport] = useState<InvestigationReportPayload | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [savingDb, setSavingDb] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [feedbackSaving, setFeedbackSaving] = useState(false);
  const [feedbackAppliedId, setFeedbackAppliedId] = useState<string | null>(null);
  const [snapshotting, setSnapshotting] = useState(false);

  const runInvestigation = async (
    sym: CoinSymbol,
    triggerType: 'alert' | 'manual',
    alertObj: AlertItem | null
  ) => {
    setRunning(true);
    setErrorMsg(null);
    setSavedNotice(null);
    setReport(null);
    setLiveTimeline([]);
    setSupervisorPlan('');
    setActivatedAgents([]);
    setActiveNode('supervisor');

    try {
      const finalReport = await api.runAgentInvestigation(
        {
          symbol: sym,
          triggerType,
          alert: alertObj,
          includeNews,
          provider,
        },
        {
          onProgress: (ev) => {
            setActiveNode(ev.node);
            if (ev.supervisorPlan) setSupervisorPlan(ev.supervisorPlan);
            if (ev.activatedAgents) setActivatedAgents(ev.activatedAgents);
            if (ev.timelineEntry) {
              setLiveTimeline((prev) => [...prev, ev.timelineEntry!]);
            }
          },
        }
      );
      setReport(finalReport);
      setLiveTimeline(finalReport.timeline);
      setActiveNode(null);

      // Auto-persist if user is signed in to Firestore
      if (user) {
        try {
          await persistInvestigation(finalReport);
          setSavedNotice('Report automatically stored in Firestore.');
        } catch (dbErr: any) {
          console.warn('Auto-save to Firestore skipped:', dbErr?.message);
        }
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to complete LangGraph investigation.');
      setActiveNode(null);
    } finally {
      setRunning(false);
    }
  };

  // Auto-trigger if navigated here from an alert "Investigate with Agents" CTA
  useEffect(() => {
    if (pendingInvestigationAlert) {
      const sym =
        pendingInvestigationAlert.symbol === 'ETHUSDT' ||
        pendingInvestigationAlert.symbol === 'SOLUSDT'
          ? pendingInvestigationAlert.symbol
          : 'BTCUSDT';
      setTargetSymbol(sym);
      setSelectedAlert(pendingInvestigationAlert);
      const alertToRun = pendingInvestigationAlert;
      clearPendingInvestigationAlert();
      void runInvestigation(sym, 'alert', alertToRun);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingInvestigationAlert]);

  const handleSaveReport = async () => {
    if (!report || !user) return;
    setSavingDb(true);
    setSavedNotice(null);
    try {
      await persistInvestigation(report);
      setSavedNotice('Investigation report saved to Firestore.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save report to Firestore.');
    } finally {
      setSavingDb(false);
    }
  };

  const handleApplyFeedback = async () => {
    if (!report?.suggested_thresholds) return;
    setFeedbackSaving(true);
    try {
      await applyThresholds(
        {
          elevated_z: report.suggested_thresholds.elevated_z,
          high_z: report.suggested_thresholds.high_z,
          exit_z: report.suggested_thresholds.exit_z,
          cooldown_minutes: report.suggested_thresholds.cooldown_minutes,
        },
        'agent_feedback',
        report.suggested_thresholds.rationale,
        user ? report.investigation_id : undefined
      );
      setFeedbackAppliedId(report.investigation_id);
      setSavedNotice('Detector thresholds updated via Optional Feedback Loop.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to apply threshold feedback.');
    } finally {
      setFeedbackSaving(false);
    }
  };

  const handleSnapshotCache = async () => {
    if (!user) return;
    setSnapshotting(true);
    try {
      await persistCacheSnapshot(targetSymbol);
      setSavedNotice(`Saved 7-day ${targetSymbol} cache checkpoint to Firestore.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to persist cache snapshot.');
    } finally {
      setSnapshotting(false);
    }
  };

  const riskBadgeClass = (level?: string) => {
    if (level === 'Critical' || level === 'High') {
      return 'bg-rose-500/20 text-rose-300 border-rose-500/50';
    }
    if (level === 'Medium') {
      return 'bg-amber-500/20 text-amber-300 border-amber-500/50';
    }
    return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50';
  };

  const isNodeCompleted = (agentTitle: AgentTimelineEntry['agent']) =>
    liveTimeline.some((t) => t.agent === agentTitle);

  const isNodeRunning = (nodeId: string) =>
    running && (activeNode === nodeId || (activeNode && activeNode.includes(nodeId)));

  const currentCacheSym = cacheStatus?.symbols?.[targetSymbol];
  const liveSym = liveState.symbols[targetSymbol];

  return (
    <div className="space-y-6">
      {/* Header & Auth / Database Persistence Strip */}
      <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-purple-500/15 text-purple-300 border border-purple-500/40 shadow-[0_0_15px_rgba(168,85,247,0.2)]">
              <Bot size={22} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-bold text-slate-100">
                  Agent Orchestration &amp; 7-Day Cache Investigation Layer
                </h2>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase bg-purple-500/15 text-purple-300 border border-purple-500/30">
                  LangGraph StateGraph
                </span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                  7-Day Binance Cache
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Supervisor-coordinated multi-agent workflow validating anomalies, market structure, live news catalysts, and risk scoring with Firestore persistence.
              </p>
            </div>
          </div>

          {/* Google Sign-In / Firestore Sync Control */}
          <div className="flex items-center gap-2 shrink-0">
            {authReady && user ? (
              <div className="flex items-center gap-2 bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5">
                <Database size={14} className="text-emerald-400" />
                <div className="text-xs">
                  <div className="font-semibold text-slate-200 leading-tight">
                    {user.displayName || user.email}
                  </div>
                  <div className="text-[10px] font-mono text-emerald-400">
                    Firestore Sync Active
                  </div>
                </div>
                <button
                  onClick={handleSnapshotCache}
                  disabled={snapshotting || !cacheStatus}
                  className="ml-2 px-2.5 py-1 rounded bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-300 border border-cyan-500/30 text-[11px] font-mono cursor-pointer transition flex items-center gap-1"
                  title="Store current 7-day cache stats snapshot to Firestore"
                >
                  <Save size={12} />
                  {snapshotting ? 'Saving...' : 'Checkpoint Cache'}
                </button>
                <button
                  onClick={() => void signOutUser()}
                  className="p-1.5 rounded text-slate-400 hover:text-rose-300 hover:bg-slate-800 transition cursor-pointer"
                  title="Sign out"
                >
                  <LogOut size={14} />
                </button>
              </div>
            ) : (
              <button
                onClick={() => void signInWithGoogle()}
                className="px-3.5 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold transition flex items-center gap-2 cursor-pointer shadow-sm"
              >
                <LogIn size={14} />
                <span>Sign in with Google to Store Results</span>
              </button>
            )}
          </div>
        </div>

        {/* 7-Day Rolling Binance Cache Health Strip */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-3 border-t border-slate-800/80">
          {COINS.map((sym) => {
            const c = cacheStatus?.symbols?.[sym];
            const pct = c ? Math.min(100, Math.round((c.candle_count / c.target_candles) * 100)) : 0;
            return (
              <div
                key={sym}
                onClick={() => setTargetSymbol(sym)}
                className={`p-3 rounded-lg border transition cursor-pointer ${
                  targetSymbol === sym
                    ? 'bg-slate-950 border-cyan-500/50 shadow-[0_0_10px_rgba(6,182,212,0.12)]'
                    : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between">
                  <CoinChip symbol={sym} size="sm" />
                  <span className="text-[10px] font-mono text-emerald-400">
                    {c ? `${c.coverage_days}d / 7d` : 'Syncing...'}
                  </span>
                </div>
                <div className="mt-2 flex items-baseline justify-between font-mono">
                  <span className="text-sm font-bold text-slate-100">
                    {c ? c.candle_count.toLocaleString() : EM_DASH}
                    <span className="text-[10px] text-slate-500 font-normal"> / 10,080 1m</span>
                  </span>
                  <span className="text-xs text-cyan-300">
                    ${formatPrice(liveState.symbols[sym]?.price ?? c?.latest_close, sym)}
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-cyan-500 to-emerald-400 transition-all duration-500"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}

          {/* Active Detector Thresholds Card */}
          <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1">
                <Sliders size={12} className="text-amber-400" />
                Detector Thresholds
              </span>
              <button
                onClick={() => void refreshCacheStatus()}
                className="text-slate-400 hover:text-cyan-300 cursor-pointer"
                title="Refresh cache status"
              >
                <RefreshCw size={12} />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1.5 font-mono text-xs pt-0.5">
              <div className="bg-slate-900/90 px-2 py-1 rounded border border-slate-800">
                <div className="text-[9px] text-slate-400">Elevated</div>
                <div className="font-bold text-amber-300">
                  {cacheStatus?.thresholds?.elevated_z ?? 3.0}σ
                </div>
              </div>
              <div className="bg-slate-900/90 px-2 py-1 rounded border border-slate-800">
                <div className="text-[9px] text-slate-400">High</div>
                <div className="font-bold text-rose-300">
                  {cacheStatus?.thresholds?.high_z ?? 5.0}σ
                </div>
              </div>
              <div className="bg-slate-900/90 px-2 py-1 rounded border border-slate-800">
                <div className="text-[9px] text-slate-400">Cooldown</div>
                <div className="font-bold text-cyan-300">
                  {cacheStatus?.thresholds?.cooldown_minutes ?? 30}m
                </div>
              </div>
            </div>
            <div className="text-[10px] font-mono text-slate-400 truncate">
              Source: {cacheStatus?.thresholds?.source ?? 'default'} • WS:{' '}
              {cacheStatus?.ws_connected ? 'Live' : 'Reconnecting'}
            </div>
          </div>
        </div>
      </div>

      {/* Live LangGraph Architecture Topology */}
      <div className="p-5 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
            <Cpu size={14} className="text-purple-400" />
            LangGraph Agent Orchestration Pipeline
          </h3>
          <span className="text-[11px] font-mono text-slate-400">
            {running
              ? `Executing: ${activeNode || 'supervisor'}...`
              : report
              ? `Completed in ${(report.total_duration_ms / 1000).toFixed(1)}s`
              : 'Ready to investigate'}
          </span>
        </div>

        <div className="overflow-x-auto pb-1">
          <div className="min-w-[900px] flex items-center justify-between gap-2 text-xs">
            {/* Existing System */}
            <div className="p-3 rounded-xl bg-slate-950 border border-cyan-500/30 w-44 shrink-0 space-y-1.5">
              <div className="text-[10px] font-mono uppercase text-cyan-400 font-bold">
                1. Existing System
              </div>
              <div className="text-xs font-semibold text-slate-100">Binance + 7d Cache</div>
              <div className="text-[10px] font-mono text-slate-400">
                {currentCacheSym ? `${currentCacheSym.candle_count} candles` : 'Live stream'} • z={formatZScore(liveSym?.vol?.z)}
              </div>
            </div>

            <ArrowRight size={16} className="text-slate-600 shrink-0" />

            {/* Supervisor */}
            <div
              className={`p-3 rounded-xl border w-44 shrink-0 space-y-1.5 transition ${
                isNodeRunning('supervisor')
                  ? 'bg-purple-950/50 border-purple-400 shadow-[0_0_15px_rgba(168,85,247,0.35)]'
                  : isNodeCompleted('Supervisor Agent')
                  ? 'bg-purple-950/25 border-purple-500/50'
                  : 'bg-slate-950 border-slate-800'
              }`}
            >
              <div className="text-[10px] font-mono uppercase text-purple-300 font-bold flex items-center justify-between">
                <span>2. Supervisor</span>
                {isNodeCompleted('Supervisor Agent') && <CheckCircle2 size={12} className="text-emerald-400" />}
              </div>
              <div className="text-xs font-semibold text-slate-100">Supervisor Agent</div>
              <div className="text-[10px] font-mono text-slate-400">
                Coordinates &amp; routes
              </div>
            </div>

            <ArrowRight size={16} className="text-slate-600 shrink-0" />

            {/* 4 Specialist Agents */}
            <div className="grid grid-cols-2 gap-2 flex-1">
              {[
                {
                  id: 'anomaly_investigator',
                  title: 'Anomaly Investigator' as const,
                  desc: 'Stats & 7d baseline',
                  color: 'cyan',
                },
                {
                  id: 'market_analyst',
                  title: 'Market Analyst' as const,
                  desc: 'Price, vol & correlation',
                  color: 'emerald',
                },
                {
                  id: 'news_intelligence',
                  title: 'News Intelligence' as const,
                  desc: 'Search grounding',
                  color: 'amber',
                },
                {
                  id: 'risk_assessment',
                  title: 'Risk Assessment' as const,
                  desc: 'Severity & thresholds',
                  color: 'rose',
                },
              ].map((sp) => {
                const active = isNodeRunning(sp.id);
                const done = isNodeCompleted(sp.title);
                return (
                  <div
                    key={sp.id}
                    className={`p-2.5 rounded-lg border transition ${
                      active
                        ? 'bg-cyan-950/50 border-cyan-400 shadow-[0_0_12px_rgba(6,182,212,0.3)]'
                        : done
                        ? 'bg-slate-900 border-emerald-500/40'
                        : 'bg-slate-950 border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-100">{sp.title}</span>
                      {done && <CheckCircle2 size={12} className="text-emerald-400" />}
                    </div>
                    <div className="text-[10px] font-mono text-slate-400">{sp.desc}</div>
                  </div>
                );
              })}
            </div>

            <ArrowRight size={16} className="text-slate-600 shrink-0" />

            {/* Outputs */}
            <div
              className={`p-3 rounded-xl border w-48 shrink-0 space-y-1.5 transition ${
                isNodeCompleted('Actions & Outputs')
                  ? 'bg-emerald-950/25 border-emerald-500/50'
                  : 'bg-slate-950 border-slate-800'
              }`}
            >
              <div className="text-[10px] font-mono uppercase text-emerald-400 font-bold">
                3. Actions &amp; Outputs
              </div>
              <div className="text-xs font-semibold text-slate-100">Report • DB • Telegram</div>
              <div className="text-[10px] font-mono text-slate-400">
                Timeline + Feedback Loop
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Trigger Controls */}
      <div className="p-5 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider mr-1">
              Target Asset:
            </span>
            {COINS.map((sym) => (
              <CoinChip
                key={sym}
                symbol={sym}
                size="md"
                active={targetSymbol === sym}
                onClick={() => {
                  setTargetSymbol(sym);
                  setSelectedAlert(null);
                }}
                showName
              />
            ))}

            <label className="ml-2 inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer bg-slate-950 px-3 py-1.5 rounded-lg border border-slate-800">
              <input
                type="checkbox"
                checked={includeNews}
                onChange={(e) => setIncludeNews(e.target.checked)}
                className="accent-cyan-500"
              />
              <span>Include News Intelligence (Search Grounding)</span>
            </label>

            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as 'auto' | 'gemini' | 'openrouter')}
              aria-label="Model provider"
              className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 font-mono focus:outline-none focus:border-cyan-500/60"
            >
              <option value="auto">Model: Auto (Gemini → OpenRouter)</option>
              <option value="gemini">Model: Gemini Direct</option>
              <option value="openrouter">Model: OpenRouter (~gemini-hydrogen-latest)</option>
            </select>
          </div>

          <button
            onClick={() =>
              void runInvestigation(
                targetSymbol,
                selectedAlert ? 'alert' : 'manual',
                selectedAlert
              )
            }
            disabled={running}
            className="px-4 py-2.5 rounded-lg bg-gradient-to-r from-purple-600 to-cyan-600 hover:from-purple-500 hover:to-cyan-500 disabled:opacity-60 text-white text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer shadow-lg"
          >
            {running ? (
              <>
                <RefreshCw size={14} className="animate-spin" />
                <span>Running LangGraph Agents...</span>
              </>
            ) : (
              <>
                <Play size={14} />
                <span>
                  {selectedAlert
                    ? `Investigate ${selectedAlert.symbol} Alert`
                    : `Run Supervisor Investigation (${targetSymbol})`}
                </span>
              </>
            )}
          </button>
        </div>

        {/* Quick Alert Trigger Chips */}
        {liveState.alerts.length > 0 && (
          <div className="pt-3 border-t border-slate-800/80 space-y-2">
            <div className="text-[11px] font-mono text-slate-400">
              Or trigger investigation directly from a live volatility spike alert:
            </div>
            <div className="flex flex-wrap gap-2">
              {liveState.alerts.slice(0, 4).map((al) => (
                <button
                  key={al.id}
                  onClick={() => {
                    const sym: CoinSymbol =
                      al.symbol === 'ETHUSDT' || al.symbol === 'SOLUSDT' ? al.symbol : 'BTCUSDT';
                    setTargetSymbol(sym);
                    setSelectedAlert(al);
                    void runInvestigation(sym, 'alert', al);
                  }}
                  disabled={running}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs font-mono flex items-center gap-2 cursor-pointer transition"
                >
                  <Flame size={12} className={al.tier === 'High' ? 'text-rose-400' : 'text-amber-400'} />
                  <span className="font-bold text-slate-200">{al.symbol}</span>
                  <TierBadge tier={al.tier} size="sm" />
                  <span className="text-slate-400">{formatZScore(al.z)}</span>
                  <span className="text-slate-500">{formatTime(al.time, timeMode, 'time')}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-lg bg-rose-950/50 border border-rose-500/40 text-xs text-rose-200 flex items-start gap-2">
            <AlertCircle size={16} className="text-rose-400 shrink-0 mt-0.5" />
            <span className="font-mono">{errorMsg}</span>
          </div>
        )}

        {savedNotice && (
          <div className="p-3 rounded-lg bg-emerald-950/40 border border-emerald-500/40 text-xs text-emerald-200 flex items-center gap-2">
            <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
            <span>{savedNotice}</span>
          </div>
        )}
      </div>

      {/* Main Investigation Workspace: Execution Timeline + Final Report & 4 Specialist Cards */}
      {(liveTimeline.length > 0 || report) && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Column: Execution Timeline */}
          <div className="p-5 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <ListChecks size={15} className="text-cyan-400" />
                Execution Timeline
              </h3>
              <span className="text-[11px] font-mono text-slate-400">
                {liveTimeline.length} steps
              </span>
            </div>

            {supervisorPlan && (
              <div className="p-3 rounded-lg bg-purple-950/30 border border-purple-500/30 text-xs space-y-1">
                <div className="text-[10px] font-mono uppercase text-purple-300 font-bold">
                  Supervisor Plan ({activatedAgents.length} agents)
                </div>
                <p className="text-slate-200 leading-relaxed">{supervisorPlan}</p>
              </div>
            )}

            <div className="space-y-3">
              {liveTimeline.map((entry, idx) => (
                <div
                  key={`${entry.step}-${idx}`}
                  className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-100 flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 flex items-center justify-center text-[10px] font-mono">
                        {entry.step}
                      </span>
                      {entry.agent}
                    </span>
                    <span className="text-[10px] font-mono text-slate-400 flex items-center gap-1">
                      <Clock size={10} />
                      {entry.duration_ms}ms
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {entry.tools_used.map((tool) => (
                      <span
                        key={tool}
                        className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-[10px] font-mono text-cyan-300"
                      >
                        {tool}
                      </span>
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">{entry.summary}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Right 2 Columns: Final Report + 4 Specialist Findings */}
          <div className="lg:col-span-2 space-y-6">
            {report && (
              <>
                {/* Final Investigation Report */}
                <div className="p-6 rounded-xl bg-slate-900/90 border border-purple-500/40 shadow-xl space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <FileText size={16} className="text-purple-400" />
                        <span className="text-xs font-bold uppercase tracking-wider text-purple-300">
                          Final Investigation Report
                        </span>
                        <CoinChip symbol={report.symbol} size="sm" />
                        <span
                          className={`px-2 py-0.5 rounded text-xs font-mono font-bold border ${riskBadgeClass(
                            report.risk_level
                          )}`}
                        >
                          {report.risk_level} Risk ({report.risk_score}/100)
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-slate-100">{report.headline}</h3>
                    </div>

                    {user && (
                      <button
                        onClick={handleSaveReport}
                        disabled={savingDb}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-mono flex items-center gap-1.5 border border-slate-700 cursor-pointer"
                      >
                        <Save size={13} />
                        {savingDb ? 'Saving...' : 'Save to Firestore'}
                      </button>
                    )}
                  </div>

                  <p className="text-sm text-slate-200 leading-relaxed bg-slate-950/70 p-4 rounded-lg border border-slate-800">
                    {report.executive_summary}
                  </p>

                  {/* Recommended Actions + Telegram Status */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-3.5 rounded-lg bg-slate-950/60 border border-slate-800 space-y-2">
                      <div className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                        Recommended Actions
                      </div>
                      <ul className="space-y-1.5 text-xs text-slate-300">
                        {report.recommended_actions.map((act, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <CheckCircle2 size={13} className="text-emerald-400 shrink-0 mt-0.5" />
                            <span>{act}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="p-3.5 rounded-lg bg-slate-950/60 border border-slate-800 space-y-2">
                      <div className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                        <Send size={12} className="text-cyan-400" />
                        Telegram Alert Dispatch
                      </div>
                      <p className="text-xs font-mono text-slate-400 leading-relaxed">
                        {report.telegram_status.detail}
                      </p>
                    </div>
                  </div>

                  {/* Optional Feedback Loop */}
                  {report.suggested_thresholds && (
                    <div className="p-4 rounded-lg bg-emerald-950/20 border border-emerald-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                          <Sparkles size={14} />
                          Optional Feedback Loop — Detector Threshold Suggestion
                        </div>
                        <p className="text-xs text-slate-300">{report.threshold_recommendation}</p>
                        <div className="text-[11px] font-mono text-emerald-300/90">
                          Proposed: Elevated {report.suggested_thresholds.elevated_z}σ • High{' '}
                          {report.suggested_thresholds.high_z}σ • Exit{' '}
                          {report.suggested_thresholds.exit_z}σ • Cooldown{' '}
                          {report.suggested_thresholds.cooldown_minutes}m
                        </div>
                      </div>
                      <button
                        onClick={handleApplyFeedback}
                        disabled={
                          feedbackSaving || feedbackAppliedId === report.investigation_id
                        }
                        className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-semibold shrink-0 cursor-pointer transition"
                      >
                        {feedbackAppliedId === report.investigation_id
                          ? 'Applied to Detector'
                          : feedbackSaving
                          ? 'Applying...'
                          : 'Apply Threshold Tuning'}
                      </button>
                    </div>
                  )}
                </div>

                {/* 4 Specialist Agent Output Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Anomaly Investigator */}
                  <div className="p-4 rounded-xl bg-slate-900/80 border border-cyan-500/30 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
                        <Search size={14} />
                        Anomaly Investigator
                      </span>
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                          report.anomaly_findings.is_statistically_significant
                            ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                            : 'bg-slate-800 text-slate-300 border-slate-700'
                        }`}
                      >
                        {report.anomaly_findings.is_statistically_significant
                          ? 'Significant Break'
                          : 'Within Baseline'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {report.anomaly_findings.summary}
                    </p>
                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800/70 text-[11px] font-mono">
                      <div>
                        <span className="text-slate-500">15m Vol</span>
                        <div className="text-slate-200 font-bold">
                          {String(report.anomaly_findings.metrics?.vol_15m_bp ?? EM_DASH)} bp
                        </div>
                      </div>
                      <div>
                        <span className="text-slate-500">Z-Score</span>
                        <div className="text-slate-200 font-bold">
                          {String(report.anomaly_findings.metrics?.z_score ?? EM_DASH)}σ
                        </div>
                      </div>
                      <div>
                        <span className="text-slate-500">24h %ile</span>
                        <div className="text-slate-200 font-bold">
                          {String(report.anomaly_findings.metrics?.percentile_24h ?? EM_DASH)}%
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Market Analyst */}
                  <div className="p-4 rounded-xl bg-slate-900/80 border border-emerald-500/30 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                        <TrendingUp size={14} />
                        Market Analyst
                      </span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                        {report.market_findings.regime_note}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {report.market_findings.summary}
                    </p>
                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800/70 text-[11px] font-mono">
                      <div>
                        <span className="text-slate-500">1h Ret</span>
                        <div className="text-slate-200 font-bold">
                          {String(report.market_findings.metrics?.return_1h_pct ?? EM_DASH)}%
                        </div>
                      </div>
                      <div>
                        <span className="text-slate-500">24h Ret</span>
                        <div className="text-slate-200 font-bold">
                          {String(report.market_findings.metrics?.return_24h_pct ?? EM_DASH)}%
                        </div>
                      </div>
                      <div>
                        <span className="text-slate-500">Vol Surge</span>
                        <div className="text-slate-200 font-bold">
                          {String(report.market_findings.metrics?.volume_ratio_1h_vs_24h_avg ?? EM_DASH)}x
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* News Intelligence */}
                  <div className="p-4 rounded-xl bg-slate-900/80 border border-amber-500/30 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                        <Newspaper size={14} />
                        News Intelligence
                      </span>
                      <span className="text-[10px] font-mono text-amber-300/80">
                        {report.news_findings.sources.length} grounded sources
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {report.news_findings.summary}
                    </p>
                    {report.news_findings.sources.length > 0 && (
                      <div className="pt-2 border-t border-slate-800/70 flex flex-wrap gap-1.5">
                        {report.news_findings.sources.map((src, i) => (
                          <a
                            key={i}
                            href={src.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-950 border border-slate-800 hover:border-amber-500/40 text-[10px] font-mono text-amber-300 max-w-[200px] truncate"
                          >
                            <ExternalLink size={10} className="shrink-0" />
                            <span className="truncate">{src.title}</span>
                          </a>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Risk Assessment */}
                  <div className="p-4 rounded-xl bg-slate-900/80 border border-rose-500/30 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-rose-300 flex items-center gap-1.5">
                        <ShieldAlert size={14} />
                        Risk Assessment
                      </span>
                      <span
                        className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ${riskBadgeClass(
                          report.risk_findings.risk_level
                        )}`}
                      >
                        Score {report.risk_findings.risk_score}/100
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-950 overflow-hidden border border-slate-800">
                      <div
                        className={`h-full transition-all ${
                          report.risk_findings.risk_score >= 70
                            ? 'bg-rose-500'
                            : report.risk_findings.risk_score >= 40
                            ? 'bg-amber-500'
                            : 'bg-emerald-500'
                        }`}
                        style={{ width: `${report.risk_findings.risk_score}%` }}
                      />
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {report.risk_findings.summary}
                    </p>
                    <div className="text-[11px] font-mono text-slate-400 pt-1 border-t border-slate-800/70">
                      Routing: <span className="text-slate-200">{report.risk_findings.alert_action}</span>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Stored Results Archive (Firestore) */}
      <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
            <Database size={16} className="text-cyan-400" />
            Stored Investigation Reports &amp; Cache Checkpoints (Firestore)
          </h3>
          <span className="text-xs font-mono text-slate-400">
            {user
              ? `${savedInvestigations.length} investigations • ${cacheSnapshots.length} cache snapshots • ${detectorConfigLogs.length} threshold updates`
              : 'Sign in with Google above to persist & sync history across sessions'}
          </span>
        </div>

        {!user ? (
          <div className="p-6 rounded-lg bg-slate-950/60 border border-slate-800 text-center space-y-2">
            <p className="text-xs text-slate-400">
              Your 7-day Binance cache runs continuously on the server. Sign in with Google to save investigation reports, alerts, and 7-day cache checkpoints to your Firestore database.
            </p>
          </div>
        ) : savedInvestigations.length === 0 && cacheSnapshots.length === 0 ? (
          <div className="p-6 rounded-lg bg-slate-950/60 border border-slate-800 text-center text-xs text-slate-400 font-mono">
            No stored records yet. Run a Supervisor Investigation or click Checkpoint Cache above.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Stored Investigations */}
            <div className="space-y-2">
              <div className="text-[11px] font-mono uppercase text-slate-400">
                Recent Saved Investigations
              </div>
              {savedInvestigations.slice(0, 6).map((inv) => (
                <div
                  key={inv.investigationId}
                  className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <CoinChip symbol={inv.symbol} size="sm" />
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${riskBadgeClass(
                          inv.riskLevel
                        )}`}
                      >
                        {inv.riskLevel} ({inv.riskScore})
                      </span>
                    </div>
                    <span className="text-[10px] font-mono text-slate-500">
                      {inv.timelineSteps} steps • {(inv.totalDurationMs / 1000).toFixed(1)}s
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-slate-200">{inv.headline}</div>
                  <p className="text-[11px] text-slate-400 line-clamp-2">{inv.executiveSummary}</p>
                </div>
              ))}
            </div>

            {/* Stored Cache Checkpoints & Threshold Logs */}
            <div className="space-y-3">
              <div className="text-[11px] font-mono uppercase text-slate-400">
                7-Day Cache Checkpoints &amp; Feedback Logs
              </div>
              {cacheSnapshots.slice(0, 4).map((snap) => (
                <div
                  key={snap.snapshotId}
                  className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 flex items-center justify-between text-xs font-mono"
                >
                  <div className="flex items-center gap-2">
                    <CoinChip symbol={snap.symbol} size="sm" />
                    <span className="text-slate-300">{snap.candleCount.toLocaleString()} candles</span>
                  </div>
                  <div className="text-cyan-300">
                    avg {snap.avgVol15mBp} bp • p95 {snap.p95Vol15mBp} bp
                  </div>
                </div>
              ))}

              {detectorConfigLogs.slice(0, 3).map((cfg) => (
                <div
                  key={cfg.configId}
                  className="p-3 rounded-lg bg-emerald-950/15 border border-emerald-500/20 text-[11px] font-mono space-y-1"
                >
                  <div className="flex items-center justify-between text-emerald-300">
                    <span>Threshold Update ({cfg.source})</span>
                    <span>
                      Elev {cfg.elevatedZ}σ / High {cfg.highZ}σ / Exit {cfg.exitZ}σ
                    </span>
                  </div>
                  <div className="text-slate-400">{cfg.note}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
