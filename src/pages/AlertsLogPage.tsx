import React, { useEffect, useState, useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { AlertItem, CoinSymbol, Tier } from '../types';
import { CoinChip } from '../components/CoinChip';
import { TierBadge } from '../components/TierBadge';
import {
  formatBpMin,
  formatZScore,
  formatTime,
  EM_DASH,
} from '../lib/formatters';
import { api } from '../lib/api';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
  CartesianGrid,
} from 'recharts';
import {
  BellRing,
  Download,
  Filter,
  Search,
  ChevronDown,
  ChevronRight,
  Database,
  Calendar,
  Flame,
  ShieldCheck,
  AlertTriangle,
  Code2,
  Bot,
  Save,
} from 'lucide-react';

export const AlertsLogPage: React.FC = () => {
  const { timeMode, requestAgentInvestigation, user, persistAlert } = useApp();

  const [files, setFiles] = useState<string[]>(['alerts.jsonl']);
  const [selectedFile, setSelectedFile] = useState<string>('alerts.jsonl');
  const [symbolFilter, setSymbolFilter] = useState<string>('ALL');
  const [tierFilter, setTierFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Sorting
  const [sortField, setSortField] = useState<'time' | 'z' | 'vol'>('time');
  const [sortAsc, setSortAsc] = useState<boolean>(false);

  // Load files list
  useEffect(() => {
    api.getAlertFiles().then((res) => {
      setFiles(res);
      if (res.length > 0 && !res.includes(selectedFile)) {
        setSelectedFile(res[0]);
      }
    });
  }, []);

  // Fetch alerts whenever source file, symbol, or tier changes
  useEffect(() => {
    let isCurrent = true;
    setLoading(true);

    const s = symbolFilter === 'ALL' ? undefined : symbolFilter;
    const t = tierFilter === 'ALL' ? undefined : tierFilter;

    api
      .getAlerts(selectedFile, s, t, true, 300)
      .then((res) => {
        if (!isCurrent) return;
        setAlerts(res.items);
      })
      .catch((err) => console.error('Failed to load alerts', err))
      .finally(() => {
        if (isCurrent) setLoading(false);
      });

    return () => {
      isCurrent = false;
    };
  }, [selectedFile, symbolFilter, tierFilter]);

  // Filtered & sorted alerts
  const processedAlerts = useMemo(() => {
    let result = [...alerts];

    // Free text filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(
        (a) =>
          a.symbol.toLowerCase().includes(q) ||
          a.reason.toLowerCase().includes(q) ||
          a.id.toLowerCase().includes(q) ||
          a.tier.toLowerCase().includes(q)
      );
    }

    // Sort
    result.sort((a, b) => {
      let diff = 0;
      if (sortField === 'time') {
        const tA = new Date(a.first_time || a.time).getTime();
        const tB = new Date(b.first_time || b.time).getTime();
        diff = tA - tB;
      } else if (sortField === 'z') {
        diff = (a.z || 0) - (b.z || 0);
      } else if (sortField === 'vol') {
        diff = (a.vol_15m || 0) - (b.vol_15m || 0);
      }
      return sortAsc ? diff : -diff;
    });

    return result;
  }, [alerts, searchQuery, sortField, sortAsc]);

  // Aggregated counts per symbol and tier
  const summaryCounts = useMemo(() => {
    const counts = {
      total: alerts.length,
      BTC: 0,
      ETH: 0,
      SOL: 0,
      Elevated: 0,
      High: 0,
      Escalated: 0,
    };

    for (const a of alerts) {
      if (a.symbol.includes('BTC')) counts.BTC++;
      else if (a.symbol.includes('ETH')) counts.ETH++;
      else if (a.symbol.includes('SOL')) counts.SOL++;

      if (a.tier === 'High') counts.High++;
      else if (a.tier === 'Elevated') counts.Elevated++;

      if (a.escalated || a.update) counts.Escalated++;
    }

    return counts;
  }, [alerts]);

  // Alerts per day bar chart
  const alertsTimelineData = useMemo(() => {
    const dayMap: Record<string, number> = {};
    for (const a of alerts) {
      const day = a.first_time ? a.first_time.slice(0, 10) : a.time.slice(0, 10);
      dayMap[day] = (dayMap[day] || 0) + 1;
    }

    return Object.entries(dayMap)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-14) // last 14 active days
      .map(([day, count]) => ({
        day: day.slice(5), // MM-DD
        count,
      }));
  }, [alerts]);

  // Export CSV
  const handleExportCsv = () => {
    const headers = [
      'id',
      'symbol',
      'first_time',
      'last_time',
      'tier',
      'escalated',
      'z',
      'vol_15m_bp',
      'baseline_mean_bp',
      'baseline_std_bp',
      'reason',
    ];

    const rows = processedAlerts.map((a) => [
      `"${a.id}"`,
      `"${a.symbol}"`,
      `"${a.first_time || a.time}"`,
      `"${a.time}"`,
      `"${a.tier}"`,
      a.escalated || a.update ? 'true' : 'false',
      a.z !== null ? a.z : '',
      a.vol_15m !== null ? (a.vol_15m * 10000).toFixed(2) : '',
      a.baseline_mean !== null ? (a.baseline_mean * 10000).toFixed(2) : '',
      a.baseline_std !== null ? (a.baseline_std * 10000).toFixed(2) : '',
      `"${a.reason.replace(/"/g, '""')}"`,
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `volatility_alerts_${selectedFile.replace('.jsonl', '')}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6">
      {/* Top Controls: Source Selector, Summary, and CSV Export */}
      <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
              <BellRing size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-100">Volatility Spike Alerts Log</h2>
              <p className="text-xs text-slate-400">
                Persistent episode-grouped audit trail of volatility threshold breaches
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Source file selector */}
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-400 font-mono">Source:</span>
              <select
                value={selectedFile}
                onChange={(e) => setSelectedFile(e.target.value)}
                className="bg-slate-950 border border-slate-800 rounded px-2.5 py-1 text-xs font-mono text-slate-200 focus:outline-none focus:border-cyan-500"
              >
                {files.map((f) => (
                  <option key={f} value={f}>
                    {f === 'alerts.jsonl'
                      ? 'alerts.jsonl (Live Stream)'
                      : `${f} (Replay / Historical Demo)`}
                  </option>
                ))}
              </select>
            </div>

            {/* CSV Export Button */}
            <button
              onClick={handleExportCsv}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition flex items-center gap-1.5 cursor-pointer border border-slate-700 shadow-sm"
            >
              <Download size={13} />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* Counts summary strip & mini chart */}
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 pt-2 text-xs font-mono">
          <div className="p-2.5 rounded bg-slate-950/70 border border-slate-800/80">
            <span className="text-slate-400 text-[11px]">Total Episodes</span>
            <div className="text-base font-bold text-slate-100">{summaryCounts.total}</div>
          </div>
          <div className="p-2.5 rounded bg-slate-950/70 border border-slate-800/80">
            <span className="text-slate-400 text-[11px]">BTC Alerts</span>
            <div className="text-base font-bold text-[#f7931a]">{summaryCounts.BTC}</div>
          </div>
          <div className="p-2.5 rounded bg-slate-950/70 border border-slate-800/80">
            <span className="text-slate-400 text-[11px]">ETH Alerts</span>
            <div className="text-base font-bold text-[#a78bfa]">{summaryCounts.ETH}</div>
          </div>
          <div className="p-2.5 rounded bg-slate-950/70 border border-slate-800/80">
            <span className="text-slate-400 text-[11px]">SOL Alerts</span>
            <div className="text-base font-bold text-[#2dd4bf]">{summaryCounts.SOL}</div>
          </div>
          <div className="p-2.5 rounded bg-slate-950/70 border border-slate-800/80">
            <span className="text-slate-400 text-[11px]">Elevated</span>
            <div className="text-base font-bold text-amber-400">{summaryCounts.Elevated}</div>
          </div>
          <div className="p-2.5 rounded bg-slate-950/70 border border-slate-800/80">
            <span className="text-slate-400 text-[11px]">High / Escalated</span>
            <div className="text-base font-bold text-rose-400">{summaryCounts.High}</div>
          </div>
        </div>

        {/* Alerts per day bar chart */}
        {alertsTimelineData.length > 0 && (
          <div className="pt-2 border-t border-slate-800/60">
            <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
              <span>Alert Frequency Timeline (Episodes per Day)</span>
              <span className="font-mono text-[11px]">collapse=true (1 row per episode)</span>
            </div>
            <div className="h-24 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={alertsTimelineData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="day" tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'JetBrains Mono' }} />
                  <YAxis hide />
                  <RechartsTooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: 6,
                      fontSize: 11,
                      fontFamily: 'JetBrains Mono',
                    }}
                    formatter={(v: any) => [v, 'Episodes']}
                  />
                  <Bar dataKey="count" fill="#f43f5e" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </div>

      {/* Filter and Search Bar */}
      <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl flex flex-wrap items-center justify-between gap-4 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          {/* Asset filter */}
          <div className="flex items-center gap-1.5">
            <span className="text-slate-400 font-semibold uppercase">Asset:</span>
            {['ALL', 'BTCUSDT', 'ETHUSDT', 'SOLUSDT'].map((sym) => (
              <button
                key={sym}
                onClick={() => setSymbolFilter(sym)}
                className={`px-2.5 py-1 rounded font-mono font-bold transition cursor-pointer border ${
                  symbolFilter === sym
                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                }`}
              >
                {sym.replace('USDT', '')}
              </button>
            ))}
          </div>

          {/* Tier filter */}
          <div className="flex items-center gap-1.5 ml-2">
            <span className="text-slate-400 font-semibold uppercase">Tier:</span>
            {['ALL', 'Elevated', 'High'].map((tr) => (
              <button
                key={tr}
                onClick={() => setTierFilter(tr)}
                className={`px-2.5 py-1 rounded font-mono font-bold transition cursor-pointer border ${
                  tierFilter === tr
                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                }`}
              >
                {tr}
              </button>
            ))}
          </div>
        </div>

        {/* Free text search input */}
        <div className="flex items-center gap-2 w-full sm:w-64">
          <div className="relative w-full">
            <Search size={14} className="absolute left-2.5 top-2.5 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by reason, episode id..."
              className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder-slate-600 focus:outline-none focus:border-cyan-500"
            />
          </div>
        </div>
      </div>

      {/* Main Sortable Table with Expandable Full JSON view */}
      <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl overflow-x-auto space-y-3">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>
            Showing <strong className="text-slate-200 font-mono">{processedAlerts.length}</strong>{' '}
            matching episodes
          </span>
          <span className="font-mono text-[11px]">Click row to inspect complete JSON payload</span>
        </div>

        <table className="w-full text-xs font-mono text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="py-2.5 px-2 w-8"></th>
              <th
                className="py-2.5 px-3 cursor-pointer hover:text-slate-200"
                onClick={() => {
                  if (sortField === 'time') setSortAsc(!sortAsc);
                  else {
                    setSortField('time');
                    setSortAsc(false);
                  }
                }}
              >
                First Time (UTC) {sortField === 'time' && (sortAsc ? '▲' : '▼')}
              </th>
              <th className="py-2.5 px-3">Asset</th>
              <th className="py-2.5 px-3">Peak Tier</th>
              <th className="py-2.5 px-3">Escalated</th>
              <th
                className="py-2.5 px-3 cursor-pointer hover:text-slate-200"
                onClick={() => {
                  if (sortField === 'z') setSortAsc(!sortAsc);
                  else {
                    setSortField('z');
                    setSortAsc(false);
                  }
                }}
              >
                Z-Score {sortField === 'z' && (sortAsc ? '▲' : '▼')}
              </th>
              <th
                className="py-2.5 px-3 cursor-pointer hover:text-slate-200"
                onClick={() => {
                  if (sortField === 'vol') setSortAsc(!sortAsc);
                  else {
                    setSortField('vol');
                    setSortAsc(false);
                  }
                }}
              >
                15m Vol {sortField === 'vol' && (sortAsc ? '▲' : '▼')}
              </th>
              <th className="py-2.5 px-3">Baseline Mean</th>
              <th className="py-2.5 pl-3">Reason</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60 text-slate-300">
            {processedAlerts.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-8 text-center text-slate-500 font-mono">
                  No alerts match your filter criteria. A calm market is normal.
                </td>
              </tr>
            ) : (
              processedAlerts.map((alt) => {
                const isExpanded = expandedId === alt.id;
                return (
                  <React.Fragment key={`${alt.id}-${alt.time}`}>
                    <tr
                      onClick={() => setExpandedId(isExpanded ? null : alt.id)}
                      className={`hover:bg-slate-800/50 cursor-pointer transition ${
                        isExpanded ? 'bg-slate-800/40' : ''
                      }`}
                    >
                      <td className="py-3 px-2 text-slate-500">
                        {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      </td>
                      <td className="py-3 px-3 text-slate-300 font-medium">
                        {formatTime(alt.first_time || alt.time, timeMode, 'datetime')}
                      </td>
                      <td className="py-3 px-3">
                        <CoinChip symbol={alt.symbol} size="sm" />
                      </td>
                      <td className="py-3 px-3">
                        <TierBadge tier={alt.tier} size="sm" />
                      </td>
                      <td className="py-3 px-3">
                        {alt.escalated || alt.update ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30">
                            Escalated
                          </span>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3 font-bold text-slate-100">
                        {formatZScore(alt.z)}
                      </td>
                      <td className="py-3 px-3">{formatBpMin(alt.vol_15m)}</td>
                      <td className="py-3 px-3 text-slate-400">
                        {formatBpMin(alt.baseline_mean)}
                      </td>
                      <td className="py-3 pl-3 text-slate-300 max-w-xs truncate" title={alt.reason}>
                        {alt.reason}
                      </td>
                    </tr>

                    {/* Expandable row: Full JSON viewer */}
                    {isExpanded && (
                      <tr className="bg-slate-950/80">
                        <td colSpan={9} className="p-4">
                          <div className="p-3 rounded-lg bg-slate-900 border border-slate-800 space-y-2">
                            <div className="flex items-center justify-between text-[11px] font-mono text-cyan-400 flex-wrap gap-2">
                              <span className="flex items-center gap-1.5 font-bold">
                                <Code2 size={13} />
                                Full Alert JSON Schema (Episode {alt.id})
                              </span>
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    requestAgentInvestigation(alt);
                                  }}
                                  className="px-2.5 py-1 rounded bg-purple-600 hover:bg-purple-500 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                                >
                                  <Bot size={11} />
                                  Investigate with Agents
                                </button>
                                {user && (
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void persistAlert(alt);
                                    }}
                                    className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] flex items-center gap-1 border border-slate-700 cursor-pointer"
                                  >
                                    <Save size={11} />
                                    Save to Firestore
                                  </button>
                                )}
                                <span className="text-slate-400">
                                  Replay: {alt.replay ? 'true' : 'false'}
                                </span>
                              </div>
                            </div>
                            <pre className="p-3 rounded bg-slate-950 text-[11px] font-mono text-slate-200 overflow-x-auto leading-relaxed border border-slate-800/80">
                              {JSON.stringify(alt, null, 2)}
                            </pre>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
