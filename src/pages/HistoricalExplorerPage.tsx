import React, { useEffect, useState, useMemo } from 'react';
import { useApp } from '../context/AppContext';
import {
  CoinSymbol,
  HistoryDrawdownResponse,
  HistoryHeatmapResponse,
  HistoryRollingResponse,
  HistorySeriesResponse,
  HistoryYearlyResponse,
  SymbolMeta,
  YearStats,
} from '../types';
import { CoinChip } from '../components/CoinChip';
import { RegimeBadge } from '../components/TierBadge';
import {
  formatPercent,
  formatPrice,
  formatTime,
  formatBpMin,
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
  AreaChart,
  Area,
  CartesianGrid,
  Cell,
} from 'recharts';
import {
  BarChart3,
  Calendar,
  Layers,
  TrendingDown,
  TrendingUp,
  Activity,
  HelpCircle,
  Clock,
  Sparkles,
  Info,
  Flame,
} from 'lucide-react';

export const HistoricalExplorerPage: React.FC = () => {
  const { timeMode } = useApp();

  const [symbol, setSymbol] = useState<CoinSymbol>('BTCUSDT');
  const [bucket, setBucket] = useState<'1h' | '1d' | '1w' | '1M' | '1y'>('1d');
  const [rollingDays, setRollingDays] = useState<number>(30);
  const [logScale, setLogScale] = useState<boolean>(true);
  const [showRegimeBands, setShowRegimeBands] = useState<boolean>(true);
  const [selectedYearForAcf, setSelectedYearForAcf] = useState<string>('pooled_2020_2022');

  const [symbolsMeta, setSymbolsMeta] = useState<SymbolMeta[]>([]);
  const [seriesData, setSeriesData] = useState<HistorySeriesResponse | null>(null);
  const [rollingData, setRollingData] = useState<HistoryRollingResponse | null>(null);
  const [yearlyData, setYearlyData] = useState<HistoryYearlyResponse | null>(null);
  const [heatmapData, setHeatmapData] = useState<HistoryHeatmapResponse | null>(null);
  const [drawdownData, setDrawdownData] = useState<HistoryDrawdownResponse | null>(null);

  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.getSymbols().then((meta) => setSymbolsMeta(meta));
  }, []);

  useEffect(() => {
    let isCurrent = true;
    setLoading(true);

    Promise.all([
      api.getSeries(symbol, bucket),
      api.getRolling(symbol, rollingDays),
      api.getYearly(symbol),
      api.getHeatmap(symbol),
      api.getDrawdown(symbol),
    ])
      .then(([series, rolling, yearly, heatmap, drawdown]) => {
        if (!isCurrent) return;
        setSeriesData(series);
        setRollingData(rolling);
        setYearlyData(yearly);
        setHeatmapData(heatmap);
        setDrawdownData(drawdown);
        if (yearly.pooled_2020_2022) {
          setSelectedYearForAcf('pooled_2020_2022');
        } else {
          const yrs = Object.keys(yearly.years);
          setSelectedYearForAcf(yrs[yrs.length - 1] || '2024');
        }
      })
      .catch((err) => {
        console.error('Error fetching historical explorer data', err);
      })
      .finally(() => {
        if (isCurrent) setLoading(false);
      });

    return () => {
      isCurrent = false;
    };
  }, [symbol, bucket, rollingDays]);

  // First date prominent note
  const currentSymbolMeta = symbolsMeta.find((s) => s.symbol === symbol);

  // Series chart data formatting
  const priceChartData = useMemo(() => {
    if (!seriesData?.data) return [];
    return seriesData.data.map((p) => ({
      t: p.t,
      dateStr: formatTime(p.t, timeMode, 'date'),
      close: p.close,
      logClose: p.close > 0 ? Number(Math.log10(p.close).toFixed(3)) : null,
      vol_ann_pct: p.vol_ann !== null ? Number((p.vol_ann * 100).toFixed(1)) : null,
      vol_1m_bp: p.vol_1m !== null ? Number((p.vol_1m * 10000).toFixed(2)) : null,
      volume: p.volume,
    }));
  }, [seriesData, timeMode]);

  // Rolling chart data formatting
  const rollingChartData = useMemo(() => {
    if (!rollingData?.data) return [];
    return rollingData.data.map((r) => ({
      t: r.t,
      dateStr: formatTime(r.t, timeMode, 'date'),
      vol_ann_pct: r.vol_ann !== null ? Number((r.vol_ann * 100).toFixed(1)) : null,
      percentile: r.percentile,
      regime: r.regime,
      close: r.close,
    }));
  }, [rollingData, timeMode]);

  // Drawdown chart data formatting
  const drawdownChartData = useMemo(() => {
    if (!drawdownData?.data) return [];
    return drawdownData.data.map((d) => ({
      t: d.t,
      dateStr: formatTime(d.t, timeMode, 'date'),
      drawdownPct: Number((d.drawdown * 100).toFixed(2)),
      close: d.close,
    }));
  }, [drawdownData, timeMode]);

  // Yearly bar chart data
  const yearlyBarData = useMemo(() => {
    if (!yearlyData?.years) return [];
    return Object.entries(yearlyData.years).map(([year, stats]) => ({
      year,
      vol_ann_pct: Number((stats.vol_ann * 100).toFixed(1)),
      std_pct: stats.std_pct,
      excess_kurtosis: stats.excess_kurtosis,
    }));
  }, [yearlyData]);

  // ACF lags bar chart data for selected year
  const acfData = useMemo(() => {
    if (!yearlyData) return [];
    const stats: YearStats | null =
      selectedYearForAcf === 'pooled_2020_2022'
        ? yearlyData.pooled_2020_2022
        : yearlyData.years[selectedYearForAcf];

    if (!stats || !stats.acf_abs) return [];
    return [
      { lag: 'Lag 1 (1 min)', value: stats.acf_abs['1'] },
      { lag: 'Lag 5 (5 min)', value: stats.acf_abs['5'] },
      { lag: 'Lag 15 (15 min)', value: stats.acf_abs['15'] },
      { lag: 'Lag 60 (1 hr)', value: stats.acf_abs['60'] },
    ];
  }, [yearlyData, selectedYearForAcf]);

  return (
    <div className="space-y-6">
      {/* Top Controls: Coin selector, Listing dates header, and bucket buttons */}
      <div className="p-5 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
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

          {/* Prominent listing date notice */}
          <div className="p-2.5 rounded-lg bg-cyan-950/30 border border-cyan-800/40 text-xs text-cyan-200 flex items-center gap-2">
            <Info size={14} className="text-cyan-400 shrink-0" />
            <span>
              <strong>Historical Archive:</strong> BTC and ETH from 2017-08-17, SOL from 2020-08-11
              {currentSymbolMeta && (
                <span className="font-mono text-cyan-300 ml-1">
                  ({(currentSymbolMeta.rows / 1000000).toFixed(2)}M 1-min rows)
                </span>
              )}
            </span>
          </div>
        </div>

        {/* Bucket Selector + Scale options */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800/80 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-slate-400 font-semibold uppercase">Bucket:</span>
            {(['1h', '1d', '1w', '1M', '1y'] as const).map((b) => (
              <button
                key={b}
                onClick={() => setBucket(b)}
                className={`px-3 py-1 rounded font-mono font-bold transition cursor-pointer border ${
                  bucket === b
                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40 shadow-sm'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                }`}
              >
                {b}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-4">
            <label className="flex items-center gap-1.5 cursor-pointer text-slate-300 font-medium">
              <input
                type="checkbox"
                checked={logScale}
                onChange={(e) => setLogScale(e.target.checked)}
                className="rounded border-slate-700 text-cyan-500 focus:ring-0"
              />
              <span>Log Price Scale</span>
            </label>

            <label className="flex items-center gap-1.5 cursor-pointer text-slate-300 font-medium">
              <input
                type="checkbox"
                checked={showRegimeBands}
                onChange={(e) => setShowRegimeBands(e.target.checked)}
                className="rounded border-slate-700 text-cyan-500 focus:ring-0"
              />
              <span>Highlight Rolling Regimes</span>
            </label>
          </div>
        </div>
      </div>

      {/* Main Historical Price Chart (Log Scale from Binance Listing Date) */}
      <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
              <BarChart3 size={16} className="text-cyan-400" />
              Long-Horizon Price History ({symbol})
            </h3>
            <p className="text-xs text-slate-400">
              Full history from exchange listing with {logScale ? 'logarithmic' : 'linear'} scale ({bucket} candles)
            </p>
          </div>
          <div className="text-xs font-mono text-slate-400">
            {seriesData?.data ? `${seriesData.data.length} buckets` : ''}
          </div>
        </div>

        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={priceChartData}>
              <defs>
                <linearGradient id="priceHistGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.2} />
                  <stop offset="95%" stopColor="#38bdf8" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis
                dataKey="dateStr"
                tick={{ fill: '#64748b', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                interval={Math.floor(priceChartData.length / 7)}
              />
              <YAxis
                scale={logScale ? 'log' : 'auto'}
                domain={['auto', 'auto']}
                orientation="right"
                tick={{ fill: '#64748b', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                tickFormatter={(v) => `$${formatPrice(v, symbol)}`}
                width={85}
              />
              <RechartsTooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: '#334155',
                  borderRadius: 6,
                  fontSize: 12,
                  fontFamily: 'JetBrains Mono',
                }}
                formatter={(val: any) => [`$${formatPrice(Number(val), symbol)}`, 'Close Price']}
                labelFormatter={(l) => `${l}`}
              />
              <Area
                type="monotone"
                dataKey="close"
                stroke="#38bdf8"
                strokeWidth={1.75}
                fillOpacity={1}
                fill="url(#priceHistGrad)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Rolling Volatility & Regime Bands */}
      <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
              <Activity size={16} className="text-cyan-400" />
              Rolling Annualized Realized Volatility ({rollingDays} Days)
            </h3>
            <p className="text-xs text-slate-400">
              Percentile vs symbol full history with 5-regime classification
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-400 font-semibold uppercase">Window:</span>
            {[7, 14, 30, 90, 180].map((d) => (
              <button
                key={d}
                onClick={() => setRollingDays(d)}
                className={`px-2.5 py-1 rounded font-mono font-bold transition cursor-pointer border ${
                  rollingDays === d
                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                }`}
              >
                {d}d
              </button>
            ))}
          </div>
        </div>

        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rollingChartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis
                dataKey="dateStr"
                tick={{ fill: '#64748b', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                interval={Math.floor(rollingChartData.length / 7)}
              />
              <YAxis
                orientation="right"
                tick={{ fill: '#64748b', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                tickFormatter={(v) => `${v}%`}
                width={65}
              />
              <RechartsTooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: '#334155',
                  borderRadius: 6,
                  fontSize: 12,
                  fontFamily: 'JetBrains Mono',
                }}
                formatter={(val: any, name: any, item: any) => [
                  `${val}% (Percentile: ${item.payload.percentile}%, Regime: ${item.payload.regime})`,
                  'Annualized Vol',
                ]}
              />
              <Line
                type="monotone"
                dataKey="vol_ann_pct"
                stroke="#06b6d4"
                strokeWidth={2}
                dot={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>

        {/* Regime legend */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-xs">
          <span className="text-slate-400">Regime Cut-offs:</span>
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1.5"><RegimeBadge regime="Low" /> &lt;20%</span>
            <span className="flex items-center gap-1.5"><RegimeBadge regime="Normal" /> 20–70%</span>
            <span className="flex items-center gap-1.5"><RegimeBadge regime="Elevated" /> 70–90%</span>
            <span className="flex items-center gap-1.5"><RegimeBadge regime="High" /> 90–98%</span>
            <span className="flex items-center gap-1.5"><RegimeBadge regime="Extreme" /> &gt;98%</span>
          </div>
        </div>
      </div>

      {/* Yearly Volatility & Heavy-Tail Kurtosis Table */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Yearly Bar Chart */}
        <div className="lg:col-span-1 p-5 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-3">
          <h3 className="text-sm font-bold text-slate-200">Yearly Annualized Volatility</h3>
          <p className="text-xs text-slate-400">Annualized realized vol per calendar year</p>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={yearlyBarData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="year" tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'JetBrains Mono' }} />
                <YAxis
                  orientation="right"
                  tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                  tickFormatter={(v) => `${v}%`}
                  width={50}
                />
                <RechartsTooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: 6,
                    fontSize: 11,
                    fontFamily: 'JetBrains Mono',
                  }}
                  formatter={(v: any) => [`${v}%`, 'Annualized Vol']}
                />
                <Bar dataKey="vol_ann_pct" fill="#38bdf8" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Fitted trend note */}
          {yearlyData?.trend && (
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800 text-[11px] font-mono text-cyan-300">
              Fitted trend: {yearlyData.trend.pct_per_year.toFixed(1)}% per year ({yearlyData.trend.note})
            </div>
          )}
        </div>

        {/* Right 2 Cols: Comprehensive Yearly Stylised Facts Table */}
        <div className="lg:col-span-2 p-5 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-3 overflow-x-auto">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-200">Annual Return Moments & Autocorrelation</h3>
            <span className="text-[11px] font-mono text-slate-400">1-min log returns statistics</span>
          </div>

          <table className="w-full text-xs font-mono text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2 pr-3 font-semibold">Year</th>
                <th className="py-2 px-2 font-semibold">1m Std</th>
                <th className="py-2 px-2 font-semibold">Ann. Vol</th>
                <th className="py-2 px-2 font-semibold">Skew</th>
                <th className="py-2 px-2 font-semibold">Ex. Kurt</th>
                <th className="py-2 px-2 font-semibold">&gt;3σ %</th>
                <th className="py-2 px-2 font-semibold">Max Gain</th>
                <th className="py-2 px-2 font-semibold">Max Loss</th>
                <th className="py-2 pl-2 font-semibold">ACF |r| (1/5/15/60)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-slate-300">
              {yearlyData?.years &&
                Object.entries(yearlyData.years).map(([yr, st]) => (
                  <tr key={yr} className="hover:bg-slate-800/40">
                    <td className="py-2 pr-3 font-bold text-slate-100">{yr}</td>
                    <td className="py-2 px-2">{st.std_pct.toFixed(4)}%</td>
                    <td className="py-2 px-2">{(st.vol_ann * 100).toFixed(1)}%</td>
                    <td className="py-2 px-2">{st.skew.toFixed(2)}</td>
                    <td className="py-2 px-2 text-rose-400 font-bold">{st.excess_kurtosis.toFixed(1)}</td>
                    <td className="py-2 px-2">{st.share_gt_3sigma_pct.toFixed(2)}%</td>
                    <td className="py-2 px-2 text-emerald-400">+{st.max_gain_pct.toFixed(1)}%</td>
                    <td className="py-2 px-2 text-rose-400">{st.max_loss_pct.toFixed(1)}%</td>
                    <td className="py-2 pl-2 text-[11px] text-slate-400">
                      {st.acf_abs['1'].toFixed(2)} / {st.acf_abs['5'].toFixed(2)} /{' '}
                      {st.acf_abs['15'].toFixed(2)} / {st.acf_abs['60'].toFixed(2)}
                    </td>
                  </tr>
                ))}

              {yearlyData?.pooled_2020_2022 && (
                <tr className="bg-cyan-950/20 font-bold text-cyan-300 border-t-2 border-cyan-500/40">
                  <td className="py-2 pr-3">2020–2022 (Pooled)</td>
                  <td className="py-2 px-2">{yearlyData.pooled_2020_2022.std_pct.toFixed(4)}%</td>
                  <td className="py-2 px-2">{(yearlyData.pooled_2020_2022.vol_ann * 100).toFixed(1)}%</td>
                  <td className="py-2 px-2">{yearlyData.pooled_2020_2022.skew.toFixed(2)}</td>
                  <td className="py-2 px-2">{yearlyData.pooled_2020_2022.excess_kurtosis.toFixed(1)}</td>
                  <td className="py-2 px-2">{yearlyData.pooled_2020_2022.share_gt_3sigma_pct.toFixed(2)}%</td>
                  <td className="py-2 px-2">+{yearlyData.pooled_2020_2022.max_gain_pct.toFixed(1)}%</td>
                  <td className="py-2 px-2">{yearlyData.pooled_2020_2022.max_loss_pct.toFixed(1)}%</td>
                  <td className="py-2 pl-2 text-[11px]">
                    {yearlyData.pooled_2020_2022.acf_abs['1'].toFixed(2)} /{' '}
                    {yearlyData.pooled_2020_2022.acf_abs['5'].toFixed(2)} /{' '}
                    {yearlyData.pooled_2020_2022.acf_abs['15'].toFixed(2)} /{' '}
                    {yearlyData.pooled_2020_2022.acf_abs['60'].toFixed(2)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Autocorrelation Chart & Return-Distribution Explainer */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* ACF Chart */}
        <div className="p-5 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-200">Autocorrelation of Absolute Returns |r|</h3>
              <p className="text-xs text-slate-400">Volatility clustering persistence (Cont 2001 stylised facts)</p>
            </div>

            <select
              value={selectedYearForAcf}
              onChange={(e) => setSelectedYearForAcf(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded px-2.5 py-1 text-xs font-mono text-slate-200 focus:outline-none"
            >
              {yearlyData?.pooled_2020_2022 && <option value="pooled_2020_2022">Pooled 2020-2022</option>}
              {yearlyData?.years &&
                Object.keys(yearlyData.years).map((yr) => (
                  <option key={yr} value={yr}>
                    Year {yr}
                  </option>
                ))}
            </select>
          </div>

          <div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={acfData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="lag" tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'JetBrains Mono' }} />
                <YAxis
                  domain={[0, 0.6]}
                  orientation="right"
                  tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                  width={40}
                />
                <RechartsTooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: 6,
                    fontSize: 11,
                    fontFamily: 'JetBrains Mono',
                  }}
                  formatter={(v: any) => [v.toFixed(3), 'ACF (|r| Lag)']}
                />
                <Bar dataKey="value" fill="#818cf8" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Return Distribution Explainer Card */}
        <div className="p-5 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-200">Heavy-Tail Return Distribution Explainer</h3>
            <span className="text-[11px] font-mono text-cyan-400">Leptokurtic Proof</span>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">
            In a Gaussian normal distribution, the probability of a move exceeding 3 standard deviations (&gt;3σ) is exactly{' '}
            <strong className="text-slate-100 font-mono">0.27%</strong>, with excess kurtosis of <strong className="text-slate-100 font-mono">0</strong>.
          </p>

          <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-2 text-xs font-mono">
            <div className="flex justify-between">
              <span className="text-slate-400">Empirical &gt;3σ Share:</span>
              <span className="text-amber-400 font-bold">~1.50% (5.5× Gaussian expectation!)</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Excess Kurtosis:</span>
              <span className="text-rose-400 font-bold">&gt;120 (Extreme fat tails)</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">X-Axis Label:</span>
              <span className="text-slate-200">1-min return (%)</span>
            </div>
          </div>

          <p className="text-[11px] text-slate-400 leading-relaxed">
            This stylized fact motivates why simple Gaussian thresholds fail and why our detector applies a dynamic 24-hour baseline with standard deviation floor and hysteresis.
          </p>
        </div>
      </div>

      {/* Weekday x Hour (UTC) Heatmap */}
      <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-200">7×24 Day vs Hour Volatility Heatmap</h3>
            <p className="text-xs text-slate-400">
              Pooled 1-minute realized volatility by weekday and hour. Label: <span className="text-cyan-400 font-medium">UTC, descriptive, not causal</span>.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-400">Unit: std of 1-min log returns</span>
        </div>

        {heatmapData && (
          <div className="overflow-x-auto">
            <div className="min-w-[640px] space-y-1">
              {/* Hours Header */}
              <div className="grid grid-cols-25 gap-1 text-[10px] font-mono text-slate-400 text-center">
                <span className="col-span-1 text-left">Day</span>
                {Array.from({ length: 24 }).map((_, h) => (
                  <span key={h} className="col-span-1">
                    {h}h
                  </span>
                ))}
              </div>

              {/* Rows */}
              {heatmapData.rows.map((day, dIdx) => (
                <div key={day} className="grid grid-cols-25 gap-1 items-center">
                  <span className="col-span-1 text-xs font-mono font-bold text-slate-300">
                    {day}
                  </span>
                  {heatmapData.matrix[dIdx]?.map((val, hIdx) => {
                    const bp = val !== null ? val * 10000 : 0;
                    // Color intensity from bp: 2bp is calm (dark blue/slate), 6bp+ is intense cyan/amber
                    const intensity = Math.min(1, Math.max(0.1, (bp - 2.5) / 5));
                    return (
                      <div
                        key={hIdx}
                        className="col-span-1 h-7 rounded flex items-center justify-center text-[10px] font-mono cursor-pointer transition-transform hover:scale-110 relative group"
                        style={{
                          backgroundColor:
                            intensity > 0.7
                              ? `rgba(244, 63, 94, ${intensity})`
                              : intensity > 0.4
                              ? `rgba(6, 182, 212, ${intensity})`
                              : `rgba(51, 65, 85, ${intensity * 1.5})`,
                          color: intensity > 0.4 ? '#ffffff' : '#94a3b8',
                        }}
                      >
                        {bp.toFixed(1)}
                        {/* Tooltip */}
                        <div className="absolute bottom-full mb-1 hidden group-hover:block z-20 px-2 py-1 rounded bg-slate-900 border border-slate-700 text-slate-100 text-[10px] whitespace-nowrap shadow-lg">
                          {day} {hIdx}:00 UTC — {bp.toFixed(2)} bp/min
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Drawdown Area Chart */}
      <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-200">Historical Drawdown Curve ({symbol})</h3>
            <p className="text-xs text-slate-400">Peak-to-trough decline (Pt / max(Ps) - 1)</p>
          </div>
          {drawdownData && (
            <div className="text-right">
              <span className="text-xs text-slate-400">Max Drawdown:</span>
              <div className="font-mono text-xl font-extrabold text-rose-400">
                {(drawdownData.max_drawdown * 100).toFixed(2)}%
              </div>
            </div>
          )}
        </div>

        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={drawdownChartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis
                dataKey="dateStr"
                tick={{ fill: '#64748b', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                interval={Math.floor(drawdownChartData.length / 7)}
              />
              <YAxis
                domain={[-100, 0]}
                orientation="right"
                tick={{ fill: '#64748b', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                tickFormatter={(v) => `${v}%`}
                width={55}
              />
              <RechartsTooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: '#334155',
                  borderRadius: 6,
                  fontSize: 11,
                  fontFamily: 'JetBrains Mono',
                }}
                formatter={(v: any) => [`${v}%`, 'Drawdown']}
              />
              <Area type="monotone" dataKey="drawdownPct" stroke="#f43f5e" fill="#f43f5e" fillOpacity={0.25} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};
