import React, { useEffect, useState, useMemo } from 'react';
import { useApp } from '../context/AppContext';
import {
  CoinSymbol,
  CompareCorrelationResponse,
  CompareRollingResponse,
  HistoryRollingResponse,
  HistoryYearlyResponse,
} from '../types';
import { CoinChip, COIN_CONFIG } from '../components/CoinChip';
import { formatPercent, formatTime, EM_DASH } from '../lib/formatters';
import { api } from '../lib/api';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
  CartesianGrid,
  Legend,
} from 'recharts';
import { Scale, Activity, ArrowRightLeft, Layers, Info } from 'lucide-react';

export const ComparePage: React.FC = () => {
  const { timeMode } = useApp();

  const [corrBucket, setCorrBucket] = useState<'1d' | '1h'>('1d');
  const [rollingDays, setRollingDays] = useState<number>(30);
  const [pairA, setPairA] = useState<CoinSymbol>('BTCUSDT');
  const [pairB, setPairB] = useState<CoinSymbol>('ETHUSDT');

  const [correlationData, setCorrelationData] = useState<CompareCorrelationResponse | null>(null);
  const [rollingCorrData, setRollingCorrData] = useState<CompareRollingResponse | null>(null);
  const [rollingBtc, setRollingBtc] = useState<HistoryRollingResponse | null>(null);
  const [rollingEth, setRollingEth] = useState<HistoryRollingResponse | null>(null);
  const [rollingSol, setRollingSol] = useState<HistoryRollingResponse | null>(null);
  const [yearlyBtc, setYearlyBtc] = useState<HistoryYearlyResponse | null>(null);
  const [yearlyEth, setYearlyEth] = useState<HistoryYearlyResponse | null>(null);
  const [yearlySol, setYearlySol] = useState<HistoryYearlyResponse | null>(null);

  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    setLoading(true);

    Promise.all([
      api.getCorrelation(corrBucket),
      api.getRollingCorrelation(pairA, pairB, 30),
      api.getRolling('BTCUSDT', rollingDays),
      api.getRolling('ETHUSDT', rollingDays),
      api.getRolling('SOLUSDT', rollingDays),
      api.getYearly('BTCUSDT'),
      api.getYearly('ETHUSDT'),
      api.getYearly('SOLUSDT'),
    ])
      .then(([corr, rollCorr, btcR, ethR, solR, yBtc, yEth, ySol]) => {
        if (!isCurrent) return;
        setCorrelationData(corr);
        setRollingCorrData(rollCorr);
        setRollingBtc(btcR);
        setRollingEth(ethR);
        setRollingSol(solR);
        setYearlyBtc(yBtc);
        setYearlyEth(yEth);
        setYearlySol(ySol);
      })
      .catch((err) => console.error('Error loading compare data', err))
      .finally(() => {
        if (isCurrent) setLoading(false);
      });

    return () => {
      isCurrent = false;
    };
  }, [corrBucket, pairA, pairB, rollingDays]);

  // Combined rolling volatility chart points (BTC, ETH, SOL)
  const combinedRollingChartData = useMemo(() => {
    if (!rollingBtc?.data || !rollingEth?.data || !rollingSol?.data) return [];
    // Index by timestamp
    const ethMap = new Map(rollingEth.data.map((p) => [p.t, p.vol_ann ? p.vol_ann * 100 : null]));
    const solMap = new Map(rollingSol.data.map((p) => [p.t, p.vol_ann ? p.vol_ann * 100 : null]));

    return rollingBtc.data.map((p) => ({
      t: p.t,
      dateStr: formatTime(p.t, timeMode, 'date'),
      btc_vol: p.vol_ann ? Number((p.vol_ann * 100).toFixed(1)) : null,
      eth_vol: ethMap.get(p.t) ? Number(ethMap.get(p.t)!.toFixed(1)) : null,
      sol_vol: solMap.get(p.t) ? Number(solMap.get(p.t)!.toFixed(1)) : null,
    }));
  }, [rollingBtc, rollingEth, rollingSol, timeMode]);

  // Rolling correlation points format
  const rollingCorrChartPoints = useMemo(() => {
    if (!rollingCorrData?.data) return [];
    return rollingCorrData.data.map((p) => ({
      t: p.t,
      dateStr: formatTime(p.t, timeMode, 'date'),
      corr: p.corr,
    }));
  }, [rollingCorrData, timeMode]);

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-2">
        <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
          <Scale size={18} className="text-cyan-400" />
          Cross-Asset Volatility & Correlation Analysis
        </h2>
        <p className="text-xs text-slate-400">
          Normalized comparison of BTC, ETH, and SOL volatility profiles, co-movement, and return stylised facts
        </p>
      </div>

      {/* 1. Normalized Comparison of the 3 Coins: Rolling Annualized Vol */}
      <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
              <Activity size={16} className="text-cyan-400" />
              Rolling Annualized Volatility Comparison ({rollingDays} Days)
            </h3>
            <p className="text-xs text-slate-400">
              Normalized comparison across BTC, ETH, and SOL on the same scale
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-400 font-semibold uppercase">Window:</span>
            {[14, 30, 90, 180].map((d) => (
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

        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={combinedRollingChartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis
                dataKey="dateStr"
                tick={{ fill: '#64748b', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                interval={Math.floor(combinedRollingChartData.length / 7)}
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
                formatter={(val: any, name: any) => [
                  `${val}%`,
                  name === 'btc_vol' ? 'BTC Vol' : name === 'eth_vol' ? 'ETH Vol' : 'SOL Vol',
                ]}
              />
              <Legend
                wrapperStyle={{ fontSize: 12, fontFamily: 'JetBrains Mono', paddingTop: 10 }}
                formatter={(value) =>
                  value === 'btc_vol' ? 'BTCUSDT' : value === 'eth_vol' ? 'ETHUSDT' : 'SOLUSDT'
                }
              />
              <Line type="monotone" dataKey="btc_vol" stroke="#f7931a" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="eth_vol" stroke="#a78bfa" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="sol_vol" stroke="#2dd4bf" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 2. Correlation Heatmap (3x3) & Pairwise Rolling Correlation */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 3x3 Correlation Matrix */}
        <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-200">Return Correlation Matrix (3×3)</h3>
              <p className="text-xs text-slate-400">Pearson correlation of log returns</p>
            </div>

            <div className="flex items-center gap-1.5 text-xs">
              {(['1d', '1h'] as const).map((b) => (
                <button
                  key={b}
                  onClick={() => setCorrBucket(b)}
                  className={`px-2.5 py-1 rounded font-mono font-bold transition cursor-pointer border ${
                    corrBucket === b
                      ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                      : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                  }`}
                >
                  {b}
                </button>
              ))}
            </div>
          </div>

          {correlationData && (
            <div className="space-y-2 pt-2">
              {/* Header row */}
              <div className="grid grid-cols-4 gap-2 text-center text-xs font-mono font-bold text-slate-400">
                <span></span>
                {correlationData.symbols.map((s) => (
                  <span key={s}>{s.replace('USDT', '')}</span>
                ))}
              </div>

              {/* Rows */}
              {correlationData.symbols.map((symA, rowIdx) => (
                <div key={symA} className="grid grid-cols-4 gap-2 items-center text-center">
                  <span className="text-xs font-mono font-bold text-slate-300 text-left">
                    {symA.replace('USDT', '')}
                  </span>
                  {correlationData.matrix[rowIdx]?.map((corrVal, colIdx) => {
                    const isDiag = rowIdx === colIdx;
                    // Color intensity from correlation
                    const intensity = corrVal;
                    return (
                      <div
                        key={colIdx}
                        className={`py-3 rounded-lg font-mono text-xs font-bold transition-transform hover:scale-105 border ${
                          isDiag
                            ? 'bg-slate-800/80 text-slate-300 border-slate-700'
                            : intensity > 0.8
                            ? 'bg-cyan-500/25 text-cyan-200 border-cyan-500/40 shadow-sm'
                            : 'bg-blue-600/20 text-blue-200 border-blue-500/30'
                        }`}
                      >
                        {corrVal.toFixed(3)}
                      </div>
                    );
                  })}
                </div>
              ))}

              <div className="text-[11px] font-mono text-slate-400 text-right pt-1">
                Sample size: n = {correlationData.n.toLocaleString()} {corrBucket} returns
              </div>
            </div>
          )}
        </div>

        {/* Rolling 30-Day Correlation Line */}
        <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-200">Pairwise Rolling 30-Day Correlation</h3>
              <p className="text-xs text-slate-400">Time-varying co-movement between pair</p>
            </div>

            <div className="flex items-center gap-1.5 text-xs font-mono">
              <select
                value={pairA}
                onChange={(e) => setPairA(e.target.value as CoinSymbol)}
                className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-slate-200"
              >
                <option value="BTCUSDT">BTC</option>
                <option value="ETHUSDT">ETH</option>
                <option value="SOLUSDT">SOL</option>
              </select>
              <ArrowRightLeft size={13} className="text-slate-400" />
              <select
                value={pairB}
                onChange={(e) => setPairB(e.target.value as CoinSymbol)}
                className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-slate-200"
              >
                <option value="ETHUSDT">ETH</option>
                <option value="BTCUSDT">BTC</option>
                <option value="SOLUSDT">SOL</option>
              </select>
            </div>
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={rollingCorrChartPoints}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  dataKey="dateStr"
                  tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                  interval={Math.floor(rollingCorrChartPoints.length / 6)}
                />
                <YAxis
                  domain={[0.2, 1.0]}
                  orientation="right"
                  tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                  tickFormatter={(v) => v.toFixed(2)}
                  width={45}
                />
                <RechartsTooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: 6,
                    fontSize: 11,
                    fontFamily: 'JetBrains Mono',
                  }}
                  formatter={(v: any) => [Number(v).toFixed(3), 'Correlation']}
                />
                <Line type="monotone" dataKey="corr" stroke="#818cf8" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* 3. Cross-Coin Stylized Facts Stats Table */}
      <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-200">Asset Statistical Profile (Pooled 2020–2022 / Benchmark)</h3>
            <p className="text-xs text-slate-400">1-minute return distribution moments and memory</p>
          </div>
          <span className="text-xs font-mono text-cyan-400">Cont (2001) Stylised Facts</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs font-mono text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2.5 pr-4">Asset</th>
                <th className="py-2.5 px-3">1-min Std %</th>
                <th className="py-2.5 px-3">Annualized Vol</th>
                <th className="py-2.5 px-3">Excess Kurtosis</th>
                <th className="py-2.5 px-3">&gt;3σ Moves % (vs 0.27% Normal)</th>
                <th className="py-2.5 px-3">ACF |r| Lag 1</th>
                <th className="py-2.5 px-3">ACF |r| Lag 5</th>
                <th className="py-2.5 pl-3">ACF |r| Lag 60</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-slate-300">
              {/* BTC */}
              <tr className="hover:bg-slate-800/40">
                <td className="py-3 pr-4 font-bold flex items-center gap-2">
                  <CoinChip symbol="BTCUSDT" size="sm" />
                  <span>Bitcoin</span>
                </td>
                <td className="py-3 px-3">0.1122%</td>
                <td className="py-3 px-3">81.3%</td>
                <td className="py-3 px-3 text-rose-400 font-bold">157.0</td>
                <td className="py-3 px-3 text-amber-300">1.505% (5.6× Gaussian)</td>
                <td className="py-3 px-3">0.427</td>
                <td className="py-3 px-3">0.347</td>
                <td className="py-3 pl-3">0.250</td>
              </tr>

              {/* ETH */}
              <tr className="hover:bg-slate-800/40">
                <td className="py-3 pr-4 font-bold flex items-center gap-2">
                  <CoinChip symbol="ETHUSDT" size="sm" />
                  <span>Ethereum</span>
                </td>
                <td className="py-3 px-3">0.1415%</td>
                <td className="py-3 px-3">102.6%</td>
                <td className="py-3 px-3 text-rose-400 font-bold">129.6</td>
                <td className="py-3 px-3 text-amber-300">1.501% (5.5× Gaussian)</td>
                <td className="py-3 px-3">0.416</td>
                <td className="py-3 px-3">0.352</td>
                <td className="py-3 pl-3">0.251</td>
              </tr>

              {/* SOL */}
              <tr className="hover:bg-slate-800/40">
                <td className="py-3 pr-4 font-bold flex items-center gap-2">
                  <CoinChip symbol="SOLUSDT" size="sm" />
                  <span>Solana</span>
                </td>
                <td className="py-3 px-3">0.2450%</td>
                <td className="py-3 px-3">177.6%</td>
                <td className="py-3 px-3 text-rose-400 font-bold">135.4</td>
                <td className="py-3 px-3 text-amber-300">1.510% (5.6× Gaussian)</td>
                <td className="py-3 px-3">0.395</td>
                <td className="py-3 px-3">0.322</td>
                <td className="py-3 pl-3">0.220</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
