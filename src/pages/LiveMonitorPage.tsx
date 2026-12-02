import React, { useEffect, useState, useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { CoinSymbol, VolRow, AlertItem, HistoryDistributionResponse } from '../types';
import { CoinChip, COIN_CONFIG } from '../components/CoinChip';
import { TierBadge } from '../components/TierBadge';
import {
  formatPrice,
  formatBpMin,
  formatPercent,
  formatZScore,
  formatTime,
  formatRelativeTime,
  safeNum,
  EM_DASH,
} from '../lib/formatters';
import { api } from '../lib/api';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
  BarChart,
  Bar,
  ReferenceLine,
  Cell,
  Area,
  AreaChart,
} from 'recharts';
import {
  TrendingUp,
  TrendingDown,
  Activity,
  AlertTriangle,
  Flame,
  Radio,
  Clock,
  HelpCircle,
  Volume2,
  ChevronRight,
  ChevronDown,
  Layers,
  ArrowUpRight,
  ArrowDownRight,
  Info,
  Maximize2,
  Bot,
  Save,
} from 'lucide-react';

export const LiveMonitorPage: React.FC = () => {
  const {
    liveState,
    pipelineHealth,
    timeMode,
    selectedCoin,
    setSelectedCoin,
    dataMode,
    setSettingsOpen,
    isDemoMode,
    requestAgentInvestigation,
    user,
    persistAlert,
  } = useApp();

  const [distributionData, setDistributionData] = useState<HistoryDistributionResponse | null>(null);
  const [distLoading, setDistLoading] = useState(false);
  const [expandedAlertId, setExpandedAlertId] = useState<string | null>(null);

  const activeCoin = selectedCoin === 'ALL' ? 'BTCUSDT' : selectedCoin;
  const activeSymbolState = liveState.symbols[activeCoin];
  const activeRecent = liveState.recent[activeCoin] || [];
  const activeVol = activeSymbolState?.vol;

  // Load distribution when activeCoin changes
  useEffect(() => {
    let isCurrent = true;
    const fetchDist = async () => {
      setDistLoading(true);
      try {
        const data = await api.getDistribution(activeCoin);
        if (isCurrent) setDistributionData(data);
      } catch (err) {
        console.error('Failed to load distribution', err);
      } finally {
        if (isCurrent) setDistLoading(false);
      }
    };
    fetchDist();
    return () => {
      isCurrent = false;
    };
  }, [activeCoin]);

  // Transform recent rows for chart
  const chartData = useMemo(() => {
    return activeRecent.map((r, idx) => ({
      index: idx,
      time: r.time,
      open_time: r.open_time,
      close: r.close,
      vol_15m_bp: r.vol_15m !== null ? Number((r.vol_15m * 10000).toFixed(2)) : null,
      baseline_bp: r.baseline_mean !== null ? Number((r.baseline_mean * 10000).toFixed(2)) : null,
      z: r.z,
      tier: r.tier,
      isSpike: r.tier !== 'Normal',
      isHigh: r.tier === 'High',
    }));
  }, [activeRecent]);

  // Histogram points formatted for Recharts
  const histogramChartData = useMemo(() => {
    if (!distributionData || !distributionData.counts || !distributionData.bin_edges) return [];
    return distributionData.counts.map((cnt, i) => {
      const edge = distributionData.bin_edges[i];
      const nextEdge = distributionData.bin_edges[i + 1] || edge;
      const midBp = ((edge + nextEdge) / 2) * 10000;
      return {
        bin: midBp.toFixed(1),
        count: cnt,
        rawMid: (edge + nextEdge) / 2,
      };
    });
  }, [distributionData]);

  // Price flash color styling
  const priceDirection = activeSymbolState?.price_direction || 'same';
  const priceFlashClass =
    priceDirection === 'up'
      ? 'text-emerald-400 bg-emerald-500/10'
      : priceDirection === 'down'
      ? 'text-rose-400 bg-rose-500/10'
      : 'text-slate-100';

  return (
    <div className="space-y-6">
      {/* Processor Stale Alert Notice */}
      {pipelineHealth.processor_stale && (
        <div className="p-3 rounded-lg bg-amber-950/60 border border-amber-800 text-amber-300 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle size={16} className="text-amber-400 shrink-0" />
            <span className="font-semibold">Pipeline Notice:</span>
            <span>Processor not producing data (last vol message &gt; 150s ago). Market stream may be delayed.</span>
          </div>
          <span className="font-mono text-[11px] text-amber-400/80">Check Kafka topics in Data & Pipeline</span>
        </div>
      )}

      {/* Top Controls: Coin Switcher + Freshness */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-800/80">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider mr-1">Asset:</span>
          {(['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'ALL'] as const).map((coin) => {
            const isSelected = selectedCoin === coin;
            if (coin === 'ALL') {
              return (
                <button
                  key={coin}
                  onClick={() => setSelectedCoin('ALL')}
                  className={`px-3 py-1.5 rounded-md text-xs font-mono font-bold transition cursor-pointer border ${
                    isSelected
                      ? 'bg-slate-100 text-slate-900 border-white shadow-sm'
                      : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
                  }`}
                >
                  ALL ASSETS
                </button>
              );
            }
            return (
              <CoinChip
                key={coin}
                symbol={coin}
                size="md"
                active={isSelected}
                onClick={() => setSelectedCoin(coin)}
                showName={true}
              />
            );
          })}

          {/* Quick source indicator */}
          <button
            onClick={() => setSettingsOpen(true)}
            className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold border transition cursor-pointer ml-1 ${
              dataMode === 'binance'
                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20'
                : dataMode === 'fastapi'
                ? 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30'
                : 'bg-purple-500/10 text-purple-400 border-purple-500/30'
            }`}
            title="Click to configure data source"
          >
            <Radio size={11} className={dataMode === 'binance' ? 'animate-pulse text-emerald-400' : ''} />
            <span>{dataMode === 'binance' ? 'Live Binance Stream' : dataMode === 'fastapi' ? 'FastAPI' : 'Demo Sandbox'}</span>
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-400">
          <div className="flex items-center gap-1.5 font-mono">
            <Radio size={12} className="text-emerald-400 animate-pulse" />
            <span>Last tick:</span>
            <span className="text-slate-200">
              {formatRelativeTime(activeSymbolState?.price_time || liveState.server_time)}
            </span>
          </div>
          <span className="text-slate-700">•</span>
          <span className="font-mono text-[11px] text-slate-400">
            {formatTime(liveState.server_time, timeMode, 'time')}
          </span>
        </div>
      </div>

      {/* "ALL" VIEW: Compact 3-Coin Cards Side-by-Side */}
      {selectedCoin === 'ALL' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(['BTCUSDT', 'ETHUSDT', 'SOLUSDT'] as const).map((sym) => {
            const st = liveState.symbols[sym];
            const v = st?.vol;
            const dir = st?.price_direction || 'same';
            return (
              <div
                key={sym}
                onClick={() => setSelectedCoin(sym)}
                className="p-5 rounded-xl bg-slate-900/70 border border-slate-800/80 hover:border-slate-700 transition cursor-pointer space-y-4 hover:shadow-lg relative overflow-hidden"
              >
                <div className="flex items-center justify-between">
                  <CoinChip symbol={sym} size="md" showName />
                  <TierBadge tier={v?.tier} size="sm" />
                </div>

                <div>
                  <div className="text-xs text-slate-400">Live Price</div>
                  <div
                    className={`font-mono font-bold text-2xl tracking-tight transition-colors duration-300 rounded px-1 -mx-1 inline-block ${
                      dir === 'up'
                        ? 'text-emerald-400'
                        : dir === 'down'
                        ? 'text-rose-400'
                        : 'text-slate-100'
                    }`}
                  >
                    ${formatPrice(st?.price, sym)}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800/60 text-xs">
                  <div>
                    <span className="text-slate-400 text-[11px]">15m Vol</span>
                    <div className="font-mono font-semibold text-slate-200">
                      {formatBpMin(v?.vol_15m)}
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[11px]">Z-Score</span>
                    <div className="font-mono font-semibold text-slate-200">
                      {formatZScore(v?.z)}
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[11px]">1h Percentile</span>
                    <div className="font-mono font-semibold text-slate-200">
                      {v?.percentile_1h !== null && v?.percentile_1h !== undefined
                        ? `${v.percentile_1h.toFixed(1)}%`
                        : EM_DASH}
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[11px]">Episode</span>
                    <div className="font-mono font-semibold text-slate-200">
                      {v?.in_episode ? (
                        <span className="text-amber-400 font-bold">Active</span>
                      ) : (
                        <span className="text-slate-400">None</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="text-[11px] text-cyan-400 font-medium flex items-center justify-between pt-1">
                  <span>Open Deep Dive</span>
                  <ChevronRight size={14} />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* SINGLE COIN VIEW */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Cols: Main metrics, Live Price, Volatility Gauges, and Live Charts */}
        <div className="lg:col-span-2 space-y-6">
          {/* Main Price & Status Banner Card */}
          <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <CoinChip symbol={activeCoin} size="lg" showName />
                <TierBadge tier={activeVol?.tier} size="lg" />
                {activeVol?.in_episode && (
                  <span className="px-2.5 py-1 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-xs font-mono font-semibold animate-pulse">
                    IN EPISODE
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400 font-mono">Z-SCORE:</span>
                <span
                  className={`text-sm font-mono font-bold px-2 py-0.5 rounded border ${
                    (activeVol?.z || 0) >= 5
                      ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                      : (activeVol?.z || 0) >= 3
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                      : 'bg-slate-800 text-slate-300 border-slate-700'
                  }`}
                >
                  {formatZScore(activeVol?.z)}
                </span>
              </div>
            </div>

            {/* Live Price with Tick Flashes */}
            <div className="flex flex-wrap items-baseline gap-4">
              <span className="text-xs text-slate-400 uppercase tracking-wider font-semibold">
                Live Price:
              </span>
              <div
                className={`font-mono font-extrabold text-4xl sm:text-5xl tracking-tight transition-all duration-300 px-2 py-0.5 rounded ${priceFlashClass}`}
              >
                ${formatPrice(activeSymbolState?.price, activeCoin)}
              </div>
              <div className="text-xs text-slate-400 font-mono">
                {priceDirection === 'up' && (
                  <span className="text-emerald-400 flex items-center gap-1 font-semibold">
                    <ArrowUpRight size={15} /> Uptick
                  </span>
                )}
                {priceDirection === 'down' && (
                  <span className="text-rose-400 flex items-center gap-1 font-semibold">
                    <ArrowDownRight size={15} /> Downtick
                  </span>
                )}
              </div>
            </div>

            {/* Volatility Gauges (5m, 15m, 1h in bp/min) */}
            <div className="pt-3 border-t border-slate-800/80">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                  <Activity size={14} className="text-cyan-400" />
                  Realized Volatility Gauges
                </span>
                <span
                  className="text-[11px] text-slate-400 flex items-center gap-1 cursor-help"
                  title="Standard deviation of 1-minute log returns over the window"
                >
                  <HelpCircle size={12} />
                  Basis points per minute (value × 10,000)
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {/* 5m Vol */}
                <div className="p-3.5 rounded-lg bg-slate-950/70 border border-slate-800/90 space-y-1">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>5-min Realized</span>
                    <span className="font-mono text-[10px] text-slate-400">5 candles</span>
                  </div>
                  <div className="font-mono text-xl font-bold text-cyan-300">
                    {formatBpMin(activeVol?.vol_5m)}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono">
                    Ann: {formatPercent((activeVol?.vol_5m || 0) * Math.sqrt(525600), 1)}
                  </div>
                </div>

                {/* 15m Vol (Detector Benchmark) */}
                <div className="p-3.5 rounded-lg bg-slate-950/70 border border-cyan-500/30 space-y-1 shadow-[0_0_10px_rgba(6,182,212,0.1)]">
                  <div className="flex items-center justify-between text-xs text-cyan-400 font-semibold">
                    <span>15-min Realized</span>
                    <span className="text-[10px] uppercase bg-cyan-500/20 text-cyan-300 px-1 rounded">Detector</span>
                  </div>
                  <div className="font-mono text-xl font-bold text-slate-100">
                    {formatBpMin(activeVol?.vol_15m)}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono">
                    Ann: {formatPercent((activeVol?.vol_15m || 0) * Math.sqrt(525600), 1)}
                  </div>
                </div>

                {/* 1h Vol */}
                <div className="p-3.5 rounded-lg bg-slate-950/70 border border-slate-800/90 space-y-1">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>1-hour Realized</span>
                    <span className="font-mono text-[10px] text-slate-400">60 candles</span>
                  </div>
                  <div className="font-mono text-xl font-bold text-cyan-300">
                    {formatBpMin(activeVol?.vol_1h)}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono">
                    Ann: {formatPercent((activeVol?.vol_1h || 0) * Math.sqrt(525600), 1)}
                  </div>
                </div>
              </div>

              {/* Multi-horizon stat tiles: 24h vol, EWMA, Parkinson */}
              <div className="grid grid-cols-3 gap-2 mt-3 pt-2 text-xs">
                <div className="p-2.5 rounded bg-slate-950/40 border border-slate-800/60 flex flex-col">
                  <span className="text-slate-400 text-[11px]">24h Realized Vol</span>
                  <span className="font-mono font-semibold text-slate-200 mt-0.5">
                    {formatBpMin(activeVol?.vol_24h)}
                  </span>
                </div>
                <div
                  className="p-2.5 rounded bg-slate-950/40 border border-slate-800/60 flex flex-col cursor-help"
                  title="EWMA with lambda = 0.94 (RiskMetrics standard)"
                >
                  <span className="text-slate-400 text-[11px]">EWMA Vol (λ=0.94)</span>
                  <span className="font-mono font-semibold text-slate-200 mt-0.5">
                    {formatBpMin(activeVol?.ewma)}
                  </span>
                </div>
                <div
                  className="p-2.5 rounded bg-slate-950/40 border border-slate-800/60 flex flex-col cursor-help"
                  title="Parkinson high-low volatility estimator over 15m"
                >
                  <span className="text-slate-400 text-[11px]">Parkinson (15m HL)</span>
                  <span className="font-mono font-semibold text-slate-200 mt-0.5">
                    {formatBpMin(activeVol?.parkinson)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Live Charts (Synced 3-tier Panes): Price, 15m Vol vs Baseline, Z-Score */}
          <div className="p-5 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                  <Activity size={16} className="text-cyan-400" />
                  Live Multi-Pane Stream (Last ~4 Hours, 240 mins)
                </h3>
                <p className="text-xs text-slate-400">
                  Synced 1-minute close price, 15m realized volatility vs 24h baseline mean, and Z-score
                </p>
              </div>
              <div className="flex items-center gap-3 text-xs font-mono">
                <span className="flex items-center gap-1.5 text-cyan-300">
                  <span className="w-2.5 h-0.5 bg-cyan-400"></span> 15m Vol
                </span>
                <span className="flex items-center gap-1.5 text-slate-400">
                  <span className="w-2.5 h-0.5 bg-slate-400"></span> 24h Baseline
                </span>
                <span className="flex items-center gap-1.5 text-rose-400">
                  <span className="w-2 h-2 rounded-full bg-rose-500"></span> Spike (Tier ≠ Normal)
                </span>
              </div>
            </div>

            {/* Pane 1: Close Price */}
            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData}>
                  <defs>
                    <linearGradient id="priceGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#38bdf8" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="index" hide />
                  <YAxis
                    domain={['auto', 'auto']}
                    orientation="right"
                    tick={{ fill: '#64748b', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                    tickFormatter={(v) => `$${formatPrice(v, activeCoin)}`}
                    width={75}
                  />
                  <RechartsTooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: 6,
                      fontSize: 12,
                      fontFamily: 'JetBrains Mono',
                    }}
                    formatter={(val: any) => [`$${formatPrice(Number(val), activeCoin)}`, 'Close Price']}
                    labelFormatter={(idx: any) => {
                      const item = chartData[idx];
                      return item ? formatTime(item.time, timeMode, 'time') : '';
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="close"
                    stroke="#38bdf8"
                    strokeWidth={1.75}
                    fillOpacity={1}
                    fill="url(#priceGrad)"
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            {/* Pane 2: Vol 15m vs Baseline Mean */}
            <div className="h-36 w-full pt-2 border-t border-slate-800/80">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <XAxis dataKey="index" hide />
                  <YAxis
                    domain={[0, 'auto']}
                    orientation="right"
                    tick={{ fill: '#64748b', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                    tickFormatter={(v) => `${v} bp`}
                    width={75}
                  />
                  <RechartsTooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: 6,
                      fontSize: 12,
                      fontFamily: 'JetBrains Mono',
                    }}
                    formatter={(val: any, name: any) => [
                      `${val} bp/min`,
                      name === 'vol_15m_bp' ? '15m Vol' : '24h Baseline',
                    ]}
                    labelFormatter={(idx: any) => {
                      const item = chartData[idx];
                      return item ? formatTime(item.time, timeMode, 'time') : '';
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="baseline_bp"
                    stroke="#94a3b8"
                    strokeDasharray="3 3"
                    strokeWidth={1.5}
                    dot={false}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="vol_15m_bp"
                    stroke="#06b6d4"
                    strokeWidth={2}
                    dot={(props: any) => {
                      const { payload, cx, cy } = props;
                      if (!payload.isSpike) return null;
                      return (
                        <circle
                          key={`dot-${payload.index}`}
                          cx={cx}
                          cy={cy}
                          r={payload.isHigh ? 4 : 3}
                          fill={payload.isHigh ? '#f43f5e' : '#f59e0b'}
                          stroke="#0f172a"
                          strokeWidth={1.5}
                        />
                      );
                    }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>

            {/* Pane 3: Z-Score with threshold reference lines at 3 (Elevated) and 5 (High) */}
            <div className="h-28 w-full pt-2 border-t border-slate-800/80">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <XAxis
                    dataKey="index"
                    tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                    tickFormatter={(idx) => {
                      const item = chartData[idx];
                      return item ? formatTime(item.time, timeMode, 'time').split(' ')[0] : '';
                    }}
                  />
                  <YAxis
                    domain={[-1, 'auto']}
                    orientation="right"
                    tick={{ fill: '#64748b', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                    tickFormatter={(v) => `${v}σ`}
                    width={75}
                  />
                  <ReferenceLine
                    y={3}
                    stroke="#f59e0b"
                    strokeDasharray="2 2"
                    label={{ value: '+3σ Elevated', fill: '#f59e0b', fontSize: 10, position: 'insideTopLeft' }}
                  />
                  <ReferenceLine
                    y={5}
                    stroke="#f43f5e"
                    strokeDasharray="2 2"
                    label={{ value: '+5σ High', fill: '#f43f5e', fontSize: 10, position: 'insideTopLeft' }}
                  />
                  <RechartsTooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: 6,
                      fontSize: 12,
                      fontFamily: 'JetBrains Mono',
                    }}
                    formatter={(val: any) => [`${Number(val).toFixed(2)}σ`, 'Z-Score']}
                  />
                  <Line
                    type="monotone"
                    dataKey="z"
                    stroke="#a855f7"
                    strokeWidth={1.5}
                    dot={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Right Column: Baseline card, Percentile, Distribution Histogram, Volume Tiles, & Live Alert Feed */}
        <div className="space-y-6">
          {/* "vs Baseline" Context Card */}
          <div className="p-5 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <Activity size={14} className="text-cyan-400" />
                vs Baseline Context
              </h3>
              <span
                className="text-slate-400 cursor-help"
                title="Baseline is the previous 24 hours of 15m realized volatility values (1440 points)"
              >
                <HelpCircle size={13} />
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-2.5 rounded bg-slate-950/70 border border-slate-800/80">
                <span className="text-slate-400 text-[11px]">15m Vol</span>
                <div className="font-mono text-base font-bold text-slate-100">
                  {formatBpMin(activeVol?.vol_15m)}
                </div>
              </div>
              <div className="p-2.5 rounded bg-slate-950/70 border border-slate-800/80">
                <span className="text-slate-400 text-[11px]">Baseline Mean (24h)</span>
                <div className="font-mono text-base font-bold text-slate-300">
                  {formatBpMin(activeVol?.baseline_mean)}
                </div>
              </div>
              <div className="p-2.5 rounded bg-slate-950/70 border border-slate-800/80">
                <span className="text-slate-400 text-[11px]">Baseline Std</span>
                <div className="font-mono text-base font-bold text-slate-300">
                  {formatBpMin(activeVol?.baseline_std)}
                </div>
              </div>
              <div className="p-2.5 rounded bg-slate-950/70 border border-slate-800/80">
                <span className="text-slate-400 text-[11px]">Sigma Distance</span>
                <div
                  className={`font-mono text-base font-bold ${
                    (activeVol?.z || 0) >= 3 ? 'text-amber-400' : 'text-slate-300'
                  }`}
                >
                  {formatZScore(activeVol?.z)}
                </div>
              </div>
            </div>

            {/* Latest alert reason snippet if available */}
            {liveState.alerts.find((a) => a.symbol === activeCoin) && (
              <div className="p-2.5 rounded bg-amber-950/30 border border-amber-800/50 text-[11px] text-amber-300 font-mono">
                <span className="font-bold">Latest Alert Reason:</span>{' '}
                {liveState.alerts.find((a) => a.symbol === activeCoin)?.reason}
              </div>
            )}
          </div>

          {/* Historical Percentile Card */}
          <div className="p-5 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Historical Percentile (1h Vol)
            </span>
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-3xl font-extrabold text-cyan-300">
                {activeVol?.percentile_1h !== null && activeVol?.percentile_1h !== undefined
                  ? `${activeVol.percentile_1h.toFixed(1)}%`
                  : EM_DASH}
              </span>
              <span className="text-xs text-slate-400">vs full listing history</span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              This hour&apos;s realized volatility is higher than{' '}
              <strong className="text-slate-200">
                {activeVol?.percentile_1h ? activeVol.percentile_1h.toFixed(1) : 50}%
              </strong>{' '}
              of all recorded hours since listing.
            </p>
          </div>

          {/* Volume Tiles */}
          <div className="grid grid-cols-2 gap-3">
            <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1">
              <span className="text-xs text-slate-400 flex items-center gap-1">
                <Volume2 size={13} className="text-cyan-400" />
                1-Min Volume
              </span>
              <div className="font-mono font-bold text-lg text-slate-200">
                {activeVol?.volume_1m !== null && activeVol?.volume_1m !== undefined
                  ? `$${new Intl.NumberFormat('en-US', { notation: 'compact' }).format(activeVol.volume_1m)}`
                  : EM_DASH}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1">
              <span className="text-xs text-slate-400">Vol Change (vs 60m)</span>
              <div
                className={`font-mono font-bold text-lg flex items-center gap-1 ${
                  (activeVol?.volume_change_pct || 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {(activeVol?.volume_change_pct || 0) >= 0 ? (
                  <TrendingUp size={16} />
                ) : (
                  <TrendingDown size={16} />
                )}
                {formatPercent(activeVol?.volume_change_pct, 1, 100, true)}
              </div>
            </div>
          </div>

          {/* Historical Distribution Histogram */}
          <div className="p-5 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Historical Vol Distribution (60 Log Bins)
                </h3>
                <p className="text-[11px] text-slate-400">
                  Hourly vol histogram with median, p90, p99, and live NOW marker
                </p>
              </div>
            </div>

            <div className="h-36 w-full">
              {distLoading ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-400 font-mono">
                  Loading distribution...
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={histogramChartData}>
                    <XAxis
                      dataKey="bin"
                      tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                      tickFormatter={(v, i) => (i % 15 === 0 ? `${v} bp` : '')}
                    />
                    <YAxis hide />
                    <RechartsTooltip
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        borderColor: '#334155',
                        borderRadius: 6,
                        fontSize: 11,
                        fontFamily: 'JetBrains Mono',
                      }}
                      formatter={(val: any) => [val, 'Hours count']}
                      labelFormatter={(l) => `${l} bp/min`}
                    />
                    <Bar dataKey="count" fill="#334155">
                      {histogramChartData.map((entry, index) => {
                        const nowBp = (distributionData?.now || 0) * 10000;
                        const isCloseToNow = Math.abs(parseFloat(entry.bin) - nowBp) < 1.0;
                        return (
                          <Cell
                            key={`cell-${index}`}
                            fill={isCloseToNow ? '#38bdf8' : '#334155'}
                          />
                        );
                      })}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>

            {distributionData && (
              <div className="pt-2 border-t border-slate-800/60 flex items-center justify-between text-[11px] font-mono text-slate-400">
                <span>p50: {(distributionData.quantiles['0.5'] * 10000).toFixed(1)} bp</span>
                <span>p90: {(distributionData.quantiles['0.9'] * 10000).toFixed(1)} bp</span>
                <span>p99: {(distributionData.quantiles['0.99'] * 10000).toFixed(1)} bp</span>
                <span className="text-cyan-400 font-bold">
                  NOW: {distributionData.now_percentile?.toFixed(1)}%ile
                </span>
              </div>
            )}
          </div>

          {/* Live Alert Feed */}
          <div className="p-5 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <Flame size={15} className="text-rose-400" />
                Live Anomaly Alert Feed
              </h3>
              <span className="text-[11px] font-mono text-slate-400">
                {liveState.alerts.length} episodes
              </span>
            </div>

            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {liveState.alerts.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400 font-mono">
                  No alerts yet. A calm market is normal.
                </div>
              ) : (
                liveState.alerts.map((alert) => {
                  const isExpanded = expandedAlertId === alert.id;
                  return (
                    <div
                      key={alert.id}
                      onClick={() => setExpandedAlertId(isExpanded ? null : alert.id)}
                      className={`p-3 rounded-lg border transition-all cursor-pointer ${
                        alert.tier === 'High'
                          ? 'bg-rose-950/25 border-rose-800/40 hover:border-rose-700/60'
                          : 'bg-amber-950/20 border-amber-800/40 hover:border-amber-700/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <CoinChip symbol={alert.symbol} size="sm" />
                          <TierBadge tier={alert.tier} size="sm" />
                          {alert.escalated && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30">
                              Escalated Elevated → High
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-xs font-bold text-slate-200">
                          {formatZScore(alert.z)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono mt-2">
                        <span>{formatTime(alert.first_time || alert.time, timeMode, 'time')}</span>
                        <span>15m: {formatBpMin(alert.vol_15m)}</span>
                      </div>

                      {isExpanded && (
                        <div className="mt-2.5 pt-2 border-t border-slate-800/70 text-xs text-slate-300 font-mono space-y-2">
                          <p className="text-[11px] text-amber-200/90 leading-relaxed">
                            {alert.reason}
                          </p>
                          <div className="text-[10px] text-slate-400">
                            Baseline mean: {formatBpMin(alert.baseline_mean)} | std:{' '}
                            {formatBpMin(alert.baseline_std)}
                          </div>
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                requestAgentInvestigation(alert);
                              }}
                              className="px-2.5 py-1 rounded bg-purple-600/90 hover:bg-purple-500 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Bot size={11} />
                              Investigate with LangGraph Agents
                            </button>
                            {user && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void persistAlert(alert);
                                }}
                                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] flex items-center gap-1 border border-slate-700 cursor-pointer"
                              >
                                <Save size={11} />
                                Save Alert
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
