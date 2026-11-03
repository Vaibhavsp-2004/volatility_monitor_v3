import React, { useEffect, useState, useMemo, useRef } from 'react';
import { useApp } from '../context/AppContext';
import { AlertItem, CoinSymbol, HistoryIntradayResponse, IntradayPoint } from '../types';
import { CoinChip } from '../components/CoinChip';
import { TierBadge } from '../components/TierBadge';
import {
  formatPrice,
  formatBpMin,
  formatZScore,
  formatTime,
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
  ReferenceLine,
  CartesianGrid,
  AreaChart,
  Area,
} from 'recharts';
import {
  Play,
  Pause,
  RotateCcw,
  FastForward,
  Calendar,
  AlertTriangle,
  Flame,
  Info,
  Clock,
  HelpCircle,
  CheckCircle2,
  Sliders,
} from 'lucide-react';

interface Preset {
  label: string;
  from: string;
  to: string;
  isCalm?: boolean;
}

const PRESETS: Preset[] = [
  { label: '2020-03-10 to 2020-03-15', from: '2020-03-10T00:00:00Z', to: '2020-03-15T00:00:00Z' },
  { label: '2021-05-17 to 2021-05-22', from: '2021-05-17T00:00:00Z', to: '2021-05-22T00:00:00Z' },
  { label: '2022-05-07 to 2022-05-14', from: '2022-05-07T00:00:00Z', to: '2022-05-14T00:00:00Z' },
  { label: '2022-11-06 to 2022-11-14', from: '2022-11-06T00:00:00Z', to: '2022-11-14T00:00:00Z' },
  { label: '2022-12-19 to 2022-12-23 (Calm control)', from: '2022-12-19T00:00:00Z', to: '2022-12-23T00:00:00Z', isCalm: true },
];

export const EventStudyPage: React.FC = () => {
  const { timeMode } = useApp();

  const [symbol, setSymbol] = useState<CoinSymbol>('BTCUSDT');
  const [selectedPreset, setSelectedPreset] = useState<string>(PRESETS[2].label);
  const [customFrom, setCustomFrom] = useState<string>('2022-05-07');
  const [customTo, setCustomTo] = useState<string>('2022-05-14');
  const [isCustom, setIsCustom] = useState<boolean>(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [intradayData, setIntradayData] = useState<HistoryIntradayResponse | null>(null);

  // Playback state
  const [playbackIdx, setPlaybackIdx] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(60); // 1x, 10x, 60x, 600x

  const animFrameRef = useRef<any>(null);

  const activeRange = useMemo(() => {
    if (isCustom) {
      return {
        from: `${customFrom}T00:00:00Z`,
        to: `${customTo}T00:00:00Z`,
      };
    }
    const p = PRESETS.find((x) => x.label === selectedPreset) || PRESETS[2];
    return { from: p.from, to: p.to };
  }, [isCustom, selectedPreset, customFrom, customTo]);

  // Fetch intraday dataset
  useEffect(() => {
    let isCurrent = true;
    setLoading(true);
    setErrorMsg(null);
    setIsPlaying(false);

    api
      .getIntraday(symbol, activeRange.from, activeRange.to, 15, true, 1)
      .then((res) => {
        if (!isCurrent) return;
        setIntradayData(res);
        setPlaybackIdx(res.data.length); // initially reveal all, user can slide/replay
      })
      .catch((err: any) => {
        if (!isCurrent) return;
        if (symbol === 'SOLUSDT' && new Date(activeRange.from).getFullYear() < 2021) {
          setErrorMsg(
            'SOL has no data before 2020-08-11. Please select BTC or ETH for this date range, or choose a 2021+ date.'
          );
        } else {
          setErrorMsg(err.message || 'Failed to load intraday event study data');
        }
        setIntradayData(null);
      })
      .finally(() => {
        if (isCurrent) setLoading(false);
      });

    return () => {
      isCurrent = false;
    };
  }, [symbol, activeRange]);

  // Playback timer loop
  useEffect(() => {
    if (!isPlaying || !intradayData) return;

    const intervalMs = Math.max(16, Math.floor(1000 / (playbackSpeed / 5)));
    const timer = setInterval(() => {
      setPlaybackIdx((prev) => {
        if (prev >= intradayData.data.length) {
          setIsPlaying(false);
          return intradayData.data.length;
        }
        return Math.min(intradayData.data.length, prev + Math.max(1, Math.floor(playbackSpeed / 20)));
      });
    }, intervalMs);

    return () => clearInterval(timer);
  }, [isPlaying, playbackSpeed, intradayData]);

  // Revealed points up to playbackIdx
  const revealedData = useMemo(() => {
    if (!intradayData?.data) return [];
    return intradayData.data.slice(0, playbackIdx);
  }, [intradayData, playbackIdx]);

  // Current timestamp for playback
  const currentPoint = revealedData[revealedData.length - 1];
  const currentTs = currentPoint ? currentPoint.t : null;

  // Alerts passed so far in playback
  const revealedAlerts = useMemo(() => {
    if (!intradayData?.alerts || !currentTs) return [];
    return intradayData.alerts.filter((a) => {
      const aTs = Math.floor(new Date(a.time).getTime() / 1000);
      return aTs <= currentTs;
    });
  }, [intradayData, currentTs]);

  // Metrics summary
  const totalEpisodes = useMemo(() => {
    if (!intradayData?.alerts) return 0;
    const uniqueIds = new Set(intradayData.alerts.map((a) => a.id));
    return uniqueIds.size;
  }, [intradayData]);

  const totalEscalations = useMemo(() => {
    if (!intradayData?.alerts) return 0;
    return intradayData.alerts.filter((a) => a.update || a.escalated).length;
  }, [intradayData]);

  const peakZ = useMemo(() => {
    if (!intradayData?.data) return 0;
    let max = 0;
    for (const d of intradayData.data) {
      if (d.z && d.z > max) max = d.z;
    }
    return max;
  }, [intradayData]);

  const firstAlertTime = useMemo(() => {
    if (!intradayData?.alerts || intradayData.alerts.length === 0) return null;
    return intradayData.alerts[0].time;
  }, [intradayData]);

  // Chart data format
  const chartPoints = useMemo(() => {
    return revealedData.map((d, i) => ({
      index: i,
      t: d.t,
      dateStr: formatTime(d.t, timeMode, 'datetime'),
      timeStr: formatTime(d.t, timeMode, 'time'),
      close: d.close,
      vol_bp: d.vol !== null ? Number((d.vol * 10000).toFixed(2)) : null,
      z: d.z,
      tier: d.tier,
      isElevated: d.tier === 'Elevated',
      isHigh: d.tier === 'High',
    }));
  }, [revealedData, timeMode]);

  return (
    <div className="space-y-6">
      {/* Preset Buttons Header */}
      <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Asset:</span>
            {(['BTCUSDT', 'ETHUSDT', 'SOLUSDT'] as const).map((coin) => (
              <CoinChip
                key={coin}
                symbol={coin}
                size="md"
                active={symbol === coin}
                onClick={() => setSymbol(coin)}
                showName
              />
            ))}
          </div>

          <div
            className="text-xs text-slate-400 flex items-center gap-1.5 cursor-help"
            title="Computed with the same Detector code as the live Kafka processor, after a 26-hour warm-up."
          >
            <HelpCircle size={14} className="text-cyan-400" />
            <span>Algorithm: Stateful Baseline v1 + Absolute Floor + Hysteresis (26h Warm-up)</span>
          </div>
        </div>

        {/* Date presets (Dates ONLY, never causes!) */}
        <div className="space-y-2 pt-2 border-t border-slate-800/80">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              Benchmark Historical Presets (Labelled by Date Only):
            </span>
            <button
              onClick={() => setIsCustom(!isCustom)}
              className="text-xs font-mono text-cyan-400 hover:underline cursor-pointer"
            >
              {isCustom ? 'Use Standard Presets' : 'Custom Date Range (Max 10 Days)'}
            </button>
          </div>

          {!isCustom ? (
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((p) => {
                const isSelected = selectedPreset === p.label;
                return (
                  <button
                    key={p.label}
                    onClick={() => setSelectedPreset(p.label)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono font-medium transition cursor-pointer border ${
                      isSelected
                        ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40 shadow-sm'
                        : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-400 font-mono">From:</span>
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded px-2.5 py-1 text-xs font-mono text-slate-100"
                />
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-400 font-mono">To:</span>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded px-2.5 py-1 text-xs font-mono text-slate-100"
                />
              </div>
              <span className="text-[11px] text-slate-400 font-mono">
                (Max 10 days for 1-minute detection window)
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Error state if SOL before 2020 or bad date */}
      {errorMsg && (
        <div className="p-4 rounded-xl bg-amber-950/40 border border-amber-800/60 text-amber-200 text-xs flex items-center gap-3">
          <AlertTriangle size={18} className="text-amber-400 shrink-0" />
          <div className="space-y-1">
            <span className="font-bold text-amber-300">Notice:</span>
            <p>{errorMsg}</p>
          </div>
        </div>
      )}

      {/* Summary Strip */}
      {intradayData && (
        <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
            <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800">
              <span className="text-slate-400 text-[11px]">Total Episodes</span>
              <div className="font-mono text-xl font-bold text-slate-100 mt-1">
                {totalEpisodes}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800">
              <span className="text-slate-400 text-[11px]">Tier Escalations</span>
              <div className="font-mono text-xl font-bold text-rose-400 mt-1">
                {totalEscalations}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800">
              <span className="text-slate-400 text-[11px]">Peak Z-Score</span>
              <div className="font-mono text-xl font-bold text-cyan-300 mt-1">
                {formatZScore(peakZ)}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800">
              <span className="text-slate-400 text-[11px]">First Alert Time</span>
              <div className="font-mono text-xs font-semibold text-slate-300 mt-2 truncate">
                {firstAlertTime ? formatTime(firstAlertTime, timeMode, 'datetime') : EM_DASH}
              </div>
            </div>
          </div>

          <div className="text-[11px] text-slate-400 italic font-mono pt-1">
            Note: Events are labelled by date only. External causes are not asserted.
          </div>
        </div>
      )}

      {/* Interactive Playback Control Bar */}
      {intradayData && (
        <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setIsPlaying(!isPlaying)}
                className="px-3.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold transition flex items-center gap-1.5 cursor-pointer shadow-md"
              >
                {isPlaying ? <Pause size={14} /> : <Play size={14} />}
                <span>{isPlaying ? 'Pause' : 'Play Simulation'}</span>
              </button>

              <button
                onClick={() => {
                  setIsPlaying(false);
                  setPlaybackIdx(0);
                }}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
                title="Reset to beginning"
              >
                <RotateCcw size={15} />
              </button>

              <button
                onClick={() => {
                  setIsPlaying(false);
                  setPlaybackIdx(intradayData.data.length);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-mono text-[11px] transition cursor-pointer"
              >
                Show All ({intradayData.data.length}m)
              </button>
            </div>

            {/* Playback speed selector */}
            <div className="flex items-center gap-1.5 text-xs font-mono">
              <span className="text-slate-400">Speed:</span>
              {[1, 10, 60, 600].map((spd) => (
                <button
                  key={spd}
                  onClick={() => setPlaybackSpeed(spd)}
                  className={`px-2 py-0.5 rounded text-[11px] font-bold transition cursor-pointer border ${
                    playbackSpeed === spd
                      ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                      : 'bg-slate-950 text-slate-400 border-slate-800'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>

            {/* Current simulated time */}
            <div className="font-mono text-xs text-slate-300">
              <span className="text-slate-400">Simulated Time:</span>{' '}
              <strong className="text-cyan-300">
                {currentTs ? formatTime(currentTs, timeMode, 'datetime') : EM_DASH}
              </strong>{' '}
              ({playbackIdx} / {intradayData.data.length} mins)
            </div>
          </div>

          {/* Scrubber slider */}
          <input
            type="range"
            min={1}
            max={intradayData.data.length}
            value={playbackIdx}
            onChange={(e) => {
              setIsPlaying(false);
              setPlaybackIdx(Number(e.target.value));
            }}
            className="w-full accent-cyan-400 cursor-pointer"
          />
        </div>
      )}

      {/* Two Stacked Charts with Shared X-Axis + Z-Score Pane */}
      {intradayData && chartPoints.length > 0 && (
        <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
          {/* Top: Close Price */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-200">Close Price ($)</span>
              <span className="font-mono text-slate-400">
                Current: ${formatPrice(currentPoint?.close, symbol)}
              </span>
            </div>
            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartPoints}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="index" hide />
                  <YAxis
                    domain={['auto', 'auto']}
                    orientation="right"
                    tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                    tickFormatter={(v) => `$${formatPrice(v, symbol)}`}
                    width={75}
                  />
                  <RechartsTooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: 6,
                      fontSize: 11,
                      fontFamily: 'JetBrains Mono',
                    }}
                    formatter={(v: any) => [`$${formatPrice(Number(v), symbol)}`, 'Close Price']}
                    labelFormatter={(idx: any) => {
                      const item = chartPoints[idx];
                      return item ? item.dateStr : '';
                    }}
                  />
                  <Area type="monotone" dataKey="close" stroke="#38bdf8" fill="#38bdf8" fillOpacity={0.15} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Middle: 15-Minute Volatility + Anomaly Markers */}
          <div className="space-y-1 pt-3 border-t border-slate-800/80">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-200">
                15-Minute Realized Volatility (bp/min) with Baseline & Episode Markers
              </span>
              <div className="flex items-center gap-3 font-mono text-[11px]">
                <span className="flex items-center gap-1 text-amber-400">
                  <span className="w-2 h-2 rounded-full bg-amber-400"></span> Elevated (z &ge; 3.0)
                </span>
                <span className="flex items-center gap-1 text-rose-400">
                  <span className="w-2 h-2 rounded-full bg-rose-400"></span> High (z &ge; 5.0)
                </span>
              </div>
            </div>
            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartPoints}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="index" hide />
                  <YAxis
                    domain={[0, 'auto']}
                    orientation="right"
                    tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                    tickFormatter={(v) => `${v} bp`}
                    width={75}
                  />
                  <RechartsTooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: 6,
                      fontSize: 11,
                      fontFamily: 'JetBrains Mono',
                    }}
                    formatter={(v: any) => [`${v} bp/min`, '15m Realized Vol']}
                    labelFormatter={(idx: any) => {
                      const item = chartPoints[idx];
                      return item ? item.dateStr : '';
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="vol_bp"
                    stroke="#06b6d4"
                    strokeWidth={1.75}
                    dot={(props: any) => {
                      const { payload, cx, cy } = props;
                      if (!payload.isHigh && !payload.isElevated) return null;
                      return (
                        <circle
                          key={`pt-${payload.index}`}
                          cx={cx}
                          cy={cy}
                          r={payload.isHigh ? 4 : 3}
                          fill={payload.isHigh ? '#f43f5e' : '#f59e0b'}
                          stroke="#0f172a"
                          strokeWidth={1}
                        />
                      );
                    }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Bottom: Z-Score Pane with threshold reference lines at 3 (Elevated) and 5 (High) */}
          <div className="space-y-1 pt-3 border-t border-slate-800/80">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-200">Z-Score (Sigma above 24h Baseline)</span>
              <span className="font-mono text-slate-400">Exit Threshold: &lt;1.5σ</span>
            </div>
            <div className="h-32 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartPoints}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis
                    dataKey="index"
                    tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                    interval={Math.floor(chartPoints.length / 6)}
                    tickFormatter={(idx) => {
                      const item = chartPoints[idx];
                      return item ? item.timeStr.split(' ')[0] : '';
                    }}
                  />
                  <YAxis
                    domain={[-1, 'auto']}
                    orientation="right"
                    tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                    tickFormatter={(v) => `${v}σ`}
                    width={75}
                  />
                  <ReferenceLine
                    y={3}
                    stroke="#f59e0b"
                    strokeDasharray="3 3"
                    label={{ value: '+3σ Elevated', fill: '#f59e0b', fontSize: 10, position: 'insideTopLeft' }}
                  />
                  <ReferenceLine
                    y={5}
                    stroke="#f43f5e"
                    strokeDasharray="3 3"
                    label={{ value: '+5σ High', fill: '#f43f5e', fontSize: 10, position: 'insideTopLeft' }}
                  />
                  <ReferenceLine
                    y={1.5}
                    stroke="#10b981"
                    strokeDasharray="2 2"
                    label={{ value: '1.5σ Exit', fill: '#10b981', fontSize: 9, position: 'insideBottomLeft' }}
                  />
                  <RechartsTooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: 6,
                      fontSize: 11,
                      fontFamily: 'JetBrains Mono',
                    }}
                    formatter={(v: any) => [`${Number(v).toFixed(2)}σ`, 'Z-Score']}
                  />
                  <Line type="monotone" dataKey="z" stroke="#a855f7" strokeWidth={1.5} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Progressively Discovered Alerts Feed during playback */}
      {intradayData && (
        <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
              <Flame size={16} className="text-rose-400" />
              Detected Episode Alerts in Playback ({revealedAlerts.length} triggered)
            </h3>
            <span className="text-xs text-slate-400 font-mono">
              Revealed up to current simulation timestamp
            </span>
          </div>

          {revealedAlerts.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400 font-mono bg-slate-950/40 rounded-lg">
              No alerts triggered up to this timestamp in playback.
            </div>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {revealedAlerts.map((alt) => (
                <div
                  key={`${alt.id}-${alt.time}`}
                  className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs font-mono space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <CoinChip symbol={alt.symbol} size="sm" />
                      <TierBadge tier={alt.tier} size="sm" />
                      {alt.escalated && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-rose-500/20 text-rose-300 border border-rose-500/30">
                          Escalated
                        </span>
                      )}
                    </div>
                    <span className="text-slate-200 font-bold">{formatZScore(alt.z)}</span>
                  </div>
                  <div className="text-[11px] text-amber-300/90">{alt.reason}</div>
                  <div className="text-[10px] text-slate-400 flex items-center justify-between pt-0.5">
                    <span>Episode ID: {alt.id}</span>
                    <span>{formatTime(alt.time, timeMode, 'datetime')}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
