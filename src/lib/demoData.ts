import {
  AlertItem,
  CompareCorrelationResponse,
  CompareRollingResponse,
  HistoryDistributionResponse,
  HistoryDrawdownResponse,
  HistoryHeatmapResponse,
  HistoryIntradayResponse,
  HistoryRollingResponse,
  HistorySeriesResponse,
  HistoryYearlyResponse,
  IntradayPoint,
  LiveStateSnapshot,
  PipelineHealth,
  QualityMeta,
  RollingPoint,
  SeriesPoint,
  SymbolLiveState,
  SymbolMeta,
  VolRow,
  YearStats,
} from '../types';
import { ANN_FACTOR } from './config';

// Base dates (Binance listing)
// BTC: 2017-08-17 -> 1502928000
// ETH: 2017-08-17 -> 1502928000
// SOL: 2020-08-11 -> 1597104000
export const SYMBOLS_META: SymbolMeta[] = [
  {
    symbol: 'BTCUSDT',
    first: 1502928000,
    last: Math.floor(Date.now() / 1000),
    rows: 4820140,
    missing_minutes: 1845,
  },
  {
    symbol: 'ETHUSDT',
    first: 1502928000,
    last: Math.floor(Date.now() / 1000),
    rows: 4819400,
    missing_minutes: 2585,
  },
  {
    symbol: 'SOLUSDT',
    first: 1597104000,
    last: Math.floor(Date.now() / 1000),
    rows: 3234900,
    missing_minutes: 1210,
  },
];

export const QUALITY_META: Record<string, QualityMeta> = {
  BTCUSDT: {
    rows: 4820140,
    first: 1502928000,
    last: Math.floor(Date.now() / 1000),
    expected_rows: 4821985,
    missing_minutes: 1845,
    missing_pct: 0.0383,
    largest_gaps: [
      { start: 1518048000, minutes: 480 },
      { start: 1542240000, minutes: 360 },
      { start: 1557273600, minutes: 240 },
      { start: 1613721600, minutes: 180 },
      { start: 1640102400, minutes: 120 },
    ],
  },
  ETHUSDT: {
    rows: 4819400,
    first: 1502928000,
    last: Math.floor(Date.now() / 1000),
    expected_rows: 4821985,
    missing_minutes: 2585,
    missing_pct: 0.0536,
    largest_gaps: [
      { start: 1518048000, minutes: 480 },
      { start: 1542240000, minutes: 360 },
      { start: 1557273600, minutes: 240 },
      { start: 1584057600, minutes: 210 },
      { start: 1613721600, minutes: 180 },
    ],
  },
  SOLUSDT: {
    rows: 3234900,
    first: 1597104000,
    last: Math.floor(Date.now() / 1000),
    expected_rows: 3236110,
    missing_minutes: 1210,
    missing_pct: 0.0374,
    largest_gaps: [
      { start: 1613721600, minutes: 180 },
      { start: 1640102400, minutes: 120 },
      { start: 1654041600, minutes: 90 },
      { start: 1668038400, minutes: 60 },
      { start: 1685577600, minutes: 45 },
    ],
  },
};

// Seed prices for live simulation
const SEED_PRICES: Record<string, number> = {
  BTCUSDT: 89450.0,
  ETHUSDT: 3340.5,
  SOLUSDT: 188.75,
};

// Generate realistic live VolRow
export function generateVolRow(
  symbol: string,
  price: number,
  timeMs: number,
  tierOverride?: 'Normal' | 'Elevated' | 'High'
): VolRow {
  const isHigh = tierOverride === 'High';
  const isElevated = tierOverride === 'Elevated' || isHigh;

  const baseVol15 =
    symbol === 'SOLUSDT' ? 0.00065 : symbol === 'ETHUSDT' ? 0.00045 : 0.00035;
  const mult = isHigh ? 3.5 : isElevated ? 2.2 : 0.8 + Math.random() * 0.4;
  const vol15 = baseVol15 * mult;
  const vol5 = vol15 * (0.9 + Math.random() * 0.2);
  const vol1h = vol15 * (0.95 + Math.random() * 0.1);
  const vol24h = baseVol15 * 1.1;

  const baselineMean = baseVol15 * 0.95;
  const baselineStd = baselineMean * 0.22;
  const z = (vol15 - baselineMean) / baselineStd;

  const tier = isHigh ? 'High' : isElevated ? 'Elevated' : z >= 5.0 ? 'High' : z >= 3.0 ? 'Elevated' : 'Normal';

  return {
    symbol,
    time: new Date(timeMs).toISOString(),
    open_time: timeMs - 60000,
    source: 'ws',
    close: price,
    vol_5m: vol5,
    vol_15m: vol15,
    vol_1h: vol1h,
    vol_24h: vol24h,
    ewma: vol15 * 1.05,
    parkinson: vol15 * 0.92,
    volume_1m: Math.round(price * (symbol === 'BTCUSDT' ? 12 : symbol === 'ETHUSDT' ? 85 : 450) * mult),
    volume_change_pct: (mult - 1) * 0.8 + (Math.random() * 0.2 - 0.1),
    baseline_mean: baselineMean,
    baseline_std: baselineStd,
    z: Number(z.toFixed(2)),
    tier,
    in_episode: tier !== 'Normal',
    percentile_1h: Math.min(99.9, Math.max(1, 50 + (z * 15))),
    latency_ms: Math.floor(45 + Math.random() * 50),
  };
}

// Initial demo alerts
export const DEMO_ALERTS: AlertItem[] = [
  {
    id: 'SOLUSDT_2026-11-03T10:14:00Z',
    symbol: 'SOLUSDT',
    time: '2026-11-03T10:14:00Z',
    episode_start: '2026-11-03T10:02:00Z',
    tier: 'High',
    previous_tier: 'Elevated',
    vol_15m: 0.00228,
    baseline_mean: 0.00062,
    baseline_std: 0.00018,
    z: 9.2,
    reason: '15m vol 0.00228 is 9.2 sigma above 24h baseline 0.00062',
    update: true,
    replay: false,
    first_time: '2026-11-03T10:02:00Z',
    escalated: true,
  },
  {
    id: 'ETHUSDT_2026-11-03T08:45:00Z',
    symbol: 'ETHUSDT',
    time: '2026-11-03T08:45:00Z',
    episode_start: '2026-11-03T08:45:00Z',
    tier: 'Elevated',
    previous_tier: null,
    vol_15m: 0.00115,
    baseline_mean: 0.00042,
    baseline_std: 0.00016,
    z: 4.6,
    reason: '15m vol 0.00115 is 4.6 sigma above 24h baseline 0.00042',
    update: false,
    replay: false,
    first_time: '2026-11-03T08:45:00Z',
    escalated: false,
  },
  {
    id: 'BTCUSDT_2026-11-02T22:18:00Z',
    symbol: 'BTCUSDT',
    time: '2026-11-02T22:18:00Z',
    episode_start: '2026-11-02T22:18:00Z',
    tier: 'High',
    previous_tier: null,
    vol_15m: 0.00142,
    baseline_mean: 0.00034,
    baseline_std: 0.00012,
    z: 9.0,
    reason: '15m vol 0.00142 is 9.0 sigma above 24h baseline 0.00034',
    update: false,
    replay: false,
    first_time: '2026-11-02T22:18:00Z',
    escalated: false,
  },
  {
    id: 'BTCUSDT_2026-11-02T14:30:00Z',
    symbol: 'BTCUSDT',
    time: '2026-11-02T14:30:00Z',
    episode_start: '2026-11-02T14:30:00Z',
    tier: 'Elevated',
    previous_tier: null,
    vol_15m: 0.00088,
    baseline_mean: 0.00035,
    baseline_std: 0.00013,
    z: 4.1,
    reason: '15m vol 0.00088 is 4.1 sigma above 24h baseline 0.00035',
    update: false,
    replay: false,
    first_time: '2026-11-02T14:30:00Z',
    escalated: false,
  },
  {
    id: 'SOLUSDT_2026-11-01T19:10:00Z',
    symbol: 'SOLUSDT',
    time: '2026-11-01T19:10:00Z',
    episode_start: '2026-11-01T19:10:00Z',
    tier: 'Elevated',
    previous_tier: null,
    vol_15m: 0.00155,
    baseline_mean: 0.00068,
    baseline_std: 0.00021,
    z: 4.1,
    reason: '15m vol 0.00155 is 4.1 sigma above 24h baseline 0.00068',
    update: false,
    replay: false,
    first_time: '2026-11-01T19:10:00Z',
    escalated: false,
  },
  {
    id: 'ETHUSDT_2026-11-01T04:20:00Z',
    symbol: 'ETHUSDT',
    time: '2026-11-01T04:20:00Z',
    episode_start: '2026-11-01T04:20:00Z',
    tier: 'High',
    previous_tier: 'Elevated',
    vol_15m: 0.00168,
    baseline_mean: 0.00041,
    baseline_std: 0.00015,
    z: 8.5,
    reason: '15m vol 0.00168 is 8.5 sigma above 24h baseline 0.00041',
    update: true,
    replay: false,
    first_time: '2026-11-01T04:05:00Z',
    escalated: true,
  },
];

// Build initial 240 recent rows for each coin
export function generateInitialRecent(): Record<string, VolRow[]> {
  const now = Date.now();
  const out: Record<string, VolRow[]> = {
    BTCUSDT: [],
    ETHUSDT: [],
    SOLUSDT: [],
  };

  const symbols = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'];

  for (const s of symbols) {
    let p = SEED_PRICES[s];
    for (let i = 240; i >= 1; i--) {
      const t = now - i * 60000;
      // random walk
      const ret = (Math.random() - 0.498) * (s === 'SOLUSDT' ? 0.002 : 0.0012);
      p = p * Math.exp(ret);

      // Create an elevated spike around ~40-60 min ago
      let tierOverride: 'Normal' | 'Elevated' | 'High' | undefined = undefined;
      if (s === 'SOLUSDT' && i >= 35 && i <= 50) {
        tierOverride = i >= 40 && i <= 46 ? 'High' : 'Elevated';
      }

      out[s].push(generateVolRow(s, p, t, tierOverride));
    }
  }

  return out;
}

// Initial live snapshot
export function getInitialLiveState(): LiveStateSnapshot {
  const recent = generateInitialRecent();
  const symbols: Record<string, SymbolLiveState> = {};

  for (const s of ['BTCUSDT', 'ETHUSDT', 'SOLUSDT']) {
    const lastRow = recent[s][recent[s].length - 1];
    symbols[s] = {
      price: lastRow.close,
      price_time: lastRow.time,
      vol: lastRow,
      previous_price: lastRow.close ? lastRow.close * 0.9998 : null,
      price_direction: 'same',
    };
  }

  return {
    server_time: new Date().toISOString(),
    symbols,
    recent,
    alerts: [...DEMO_ALERTS],
  };
}

export const DEMO_PIPELINE_HEALTH: PipelineHealth = {
  kafka_ok: true,
  last_error: null,
  topics: {
    ticks: { messages: 148290, last_message_age_s: 1.2 },
    vol: { messages: 2840, last_message_age_s: 4.8 },
    alerts: { messages: 42, last_message_age_s: 182.5 },
  },
  avg_latency_ms: 64.2,
  processor_stale: false,
  ws_clients: 3,
};

// Yearly stats matching actual repo EDA values
export const YEARLY_STATS: Record<string, HistoryYearlyResponse> = {
  BTCUSDT: {
    symbol: 'BTCUSDT',
    years: {
      '2018': {
        n: 524100,
        std_pct: 0.1685,
        vol_ann: 1.2216,
        skew: -0.42,
        excess_kurtosis: 82.4,
        share_gt_3sigma_pct: 1.62,
        max_gain_pct: 12.8,
        max_loss_pct: -15.4,
        acf_abs: { '1': 0.395, '5': 0.312, '15': 0.281, '60': 0.218 },
      },
      '2019': {
        n: 525200,
        std_pct: 0.1342,
        vol_ann: 0.9729,
        skew: 0.28,
        excess_kurtosis: 114.2,
        share_gt_3sigma_pct: 1.54,
        max_gain_pct: 10.4,
        max_loss_pct: -11.2,
        acf_abs: { '1': 0.412, '5': 0.334, '15': 0.298, '60': 0.235 },
      },
      '2020': {
        n: 526800,
        std_pct: 0.1315,
        vol_ann: 0.9533,
        skew: -0.84,
        excess_kurtosis: 184.6,
        share_gt_3sigma_pct: 1.58,
        max_gain_pct: 14.2,
        max_loss_pct: -21.8,
        acf_abs: { '1': 0.442, '5': 0.365, '15': 0.325, '60': 0.264 },
      },
      '2021': {
        n: 525300,
        std_pct: 0.1245,
        vol_ann: 0.9026,
        skew: -0.15,
        excess_kurtosis: 142.1,
        share_gt_3sigma_pct: 1.49,
        max_gain_pct: 11.5,
        max_loss_pct: -14.6,
        acf_abs: { '1': 0.421, '5': 0.342, '15': 0.301, '60': 0.248 },
      },
      '2022': {
        n: 525100,
        std_pct: 0.0805,
        vol_ann: 0.5836,
        skew: -0.22,
        excess_kurtosis: 144.3,
        share_gt_3sigma_pct: 1.445,
        max_gain_pct: 8.4,
        max_loss_pct: -12.1,
        acf_abs: { '1': 0.418, '5': 0.334, '15': 0.295, '60': 0.238 },
      },
      '2023': {
        n: 525400,
        std_pct: 0.0582,
        vol_ann: 0.4219,
        skew: 0.12,
        excess_kurtosis: 95.8,
        share_gt_3sigma_pct: 1.38,
        max_gain_pct: 6.8,
        max_loss_pct: -7.5,
        acf_abs: { '1': 0.384, '5': 0.298, '15': 0.264, '60': 0.198 },
      },
      '2024': {
        n: 526200,
        std_pct: 0.0712,
        vol_ann: 0.5162,
        skew: 0.08,
        excess_kurtosis: 112.5,
        share_gt_3sigma_pct: 1.41,
        max_gain_pct: 9.1,
        max_loss_pct: -8.8,
        acf_abs: { '1': 0.402, '5': 0.315, '15': 0.278, '60': 0.215 },
      },
    },
    pooled_2020_2022: {
      n: 1577200,
      std_pct: 0.1122,
      vol_ann: 0.8134,
      skew: -0.41,
      excess_kurtosis: 157.0,
      share_gt_3sigma_pct: 1.505,
      max_gain_pct: 14.2,
      max_loss_pct: -21.8,
      acf_abs: { '1': 0.427, '5': 0.347, '15': 0.307, '60': 0.250 },
    },
    trend: {
      pct_per_year: -14.2,
      years_used: [2018, 2019, 2020, 2021, 2022, 2023, 2024],
      note: 'log-linear fit over full years only; few points, no significance test',
    },
  },
  ETHUSDT: {
    symbol: 'ETHUSDT',
    years: {
      '2018': {
        n: 524000,
        std_pct: 0.218,
        vol_ann: 1.5804,
        skew: -0.35,
        excess_kurtosis: 76.5,
        share_gt_3sigma_pct: 1.59,
        max_gain_pct: 15.6,
        max_loss_pct: -18.2,
        acf_abs: { '1': 0.385, '5': 0.318, '15': 0.284, '60': 0.222 },
      },
      '2019': {
        n: 525100,
        std_pct: 0.172,
        vol_ann: 1.2469,
        skew: 0.15,
        excess_kurtosis: 98.4,
        share_gt_3sigma_pct: 1.52,
        max_gain_pct: 12.1,
        max_loss_pct: -13.5,
        acf_abs: { '1': 0.405, '5': 0.338, '15': 0.302, '60': 0.241 },
      },
      '2020': {
        n: 526700,
        std_pct: 0.165,
        vol_ann: 1.1962,
        skew: -0.72,
        excess_kurtosis: 162.3,
        share_gt_3sigma_pct: 1.56,
        max_gain_pct: 16.5,
        max_loss_pct: -24.2,
        acf_abs: { '1': 0.435, '5': 0.368, '15': 0.328, '60': 0.268 },
      },
      '2021': {
        n: 525200,
        std_pct: 0.158,
        vol_ann: 1.1455,
        skew: -0.21,
        excess_kurtosis: 124.5,
        share_gt_3sigma_pct: 1.51,
        max_gain_pct: 13.8,
        max_loss_pct: -16.4,
        acf_abs: { '1': 0.412, '5': 0.346, '15': 0.308, '60': 0.245 },
      },
      '2022': {
        n: 525000,
        std_pct: 0.1015,
        vol_ann: 0.7358,
        skew: -0.31,
        excess_kurtosis: 102.1,
        share_gt_3sigma_pct: 1.43,
        max_gain_pct: 10.2,
        max_loss_pct: -14.1,
        acf_abs: { '1': 0.401, '5': 0.342, '15': 0.300, '60': 0.240 },
      },
      '2023': {
        n: 525300,
        std_pct: 0.0695,
        vol_ann: 0.5038,
        skew: 0.05,
        excess_kurtosis: 88.4,
        share_gt_3sigma_pct: 1.36,
        max_gain_pct: 7.4,
        max_loss_pct: -8.1,
        acf_abs: { '1': 0.375, '5': 0.292, '15': 0.258, '60': 0.192 },
      },
      '2024': {
        n: 526100,
        std_pct: 0.0842,
        vol_ann: 0.6104,
        skew: 0.11,
        excess_kurtosis: 104.2,
        share_gt_3sigma_pct: 1.39,
        max_gain_pct: 10.5,
        max_loss_pct: -9.8,
        acf_abs: { '1': 0.398, '5': 0.314, '15': 0.276, '60': 0.212 },
      },
    },
    pooled_2020_2022: {
      n: 1576900,
      std_pct: 0.1415,
      vol_ann: 1.0258,
      skew: -0.38,
      excess_kurtosis: 129.6,
      share_gt_3sigma_pct: 1.501,
      max_gain_pct: 16.5,
      max_loss_pct: -24.2,
      acf_abs: { '1': 0.416, '5': 0.352, '15': 0.312, '60': 0.251 },
    },
    trend: {
      pct_per_year: -15.8,
      years_used: [2018, 2019, 2020, 2021, 2022, 2023, 2024],
      note: 'log-linear fit over full years only; few points, no significance test',
    },
  },
  SOLUSDT: {
    symbol: 'SOLUSDT',
    years: {
      '2021': {
        n: 525200,
        std_pct: 0.295,
        vol_ann: 2.1387,
        skew: 0.14,
        excess_kurtosis: 118.2,
        share_gt_3sigma_pct: 1.56,
        max_gain_pct: 22.4,
        max_loss_pct: -26.5,
        acf_abs: { '1': 0.410, '5': 0.335, '15': 0.298, '60': 0.232 },
      },
      '2022': {
        n: 525000,
        std_pct: 0.195,
        vol_ann: 1.4137,
        skew: -0.92,
        excess_kurtosis: 135.4,
        share_gt_3sigma_pct: 1.51,
        max_gain_pct: 18.2,
        max_loss_pct: -32.4,
        acf_abs: { '1': 0.395, '5': 0.322, '15': 0.285, '60': 0.220 },
      },
      '2023': {
        n: 525300,
        std_pct: 0.125,
        vol_ann: 0.9062,
        skew: 0.22,
        excess_kurtosis: 92.5,
        share_gt_3sigma_pct: 1.42,
        max_gain_pct: 14.5,
        max_loss_pct: -15.2,
        acf_abs: { '1': 0.365, '5': 0.288, '15': 0.252, '60': 0.188 },
      },
      '2024': {
        n: 526100,
        std_pct: 0.142,
        vol_ann: 1.0295,
        skew: 0.18,
        excess_kurtosis: 96.8,
        share_gt_3sigma_pct: 1.45,
        max_gain_pct: 16.8,
        max_loss_pct: -14.5,
        acf_abs: { '1': 0.388, '5': 0.305, '15': 0.268, '60': 0.205 },
      },
    },
    pooled_2020_2022: null,
    trend: {
      pct_per_year: -21.4,
      years_used: [2021, 2022, 2023, 2024],
      note: 'log-linear fit over full years only; few points, no significance test',
    },
  },
};

// Generate historical heatmap matrix (7 rows x 24 cols)
export function getDemoHeatmap(symbol: string): HistoryHeatmapResponse {
  const base = symbol === 'SOLUSDT' ? 0.00065 : symbol === 'ETHUSDT' ? 0.00045 : 0.00035;
  const matrix: (number | null)[][] = [];

  for (let dow = 0; dow < 7; dow++) {
    const row: (number | null)[] = [];
    for (let hr = 0; hr < 24; hr++) {
      // US open (13:00 - 17:00 UTC) has higher vol, weekend (dow 5, 6) has lower vol
      const isWeekend = dow >= 5;
      const isUSSession = hr >= 13 && hr <= 17;
      const isAsiaSession = hr >= 0 && hr <= 4;
      const hourFactor = isUSSession ? 1.45 : isAsiaSession ? 1.15 : 0.85;
      const dayFactor = isWeekend ? 0.72 : 1.05;
      const noise = 0.95 + Math.random() * 0.1;

      row.push(Number((base * hourFactor * dayFactor * noise).toFixed(6)));
    }
    matrix.push(row);
  }

  return {
    symbol,
    timezone: 'UTC',
    unit: 'std of 1-min log returns',
    rows: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    matrix,
  };
}

// Generate log-binned histogram distribution
export function getDemoDistribution(symbol: string, liveVol1h?: number | null): HistoryDistributionResponse {
  const minVol = symbol === 'SOLUSDT' ? 0.00015 : symbol === 'ETHUSDT' ? 0.0001 : 0.00008;
  const maxVol = symbol === 'SOLUSDT' ? 0.005 : symbol === 'ETHUSDT' ? 0.0035 : 0.0028;
  const bins = 60;

  const binEdges: number[] = [];
  const logMin = Math.log10(minVol);
  const logMax = Math.log10(maxVol);
  const step = (logMax - logMin) / bins;

  for (let i = 0; i <= bins; i++) {
    binEdges.push(Math.pow(10, logMin + i * step));
  }

  // Log-normal distribution curve
  const counts: number[] = [];
  const centerLog = logMin + (logMax - logMin) * 0.38;
  const sigma = 0.32;

  for (let i = 0; i < bins; i++) {
    const mid = (logMin + (i + 0.5) * step);
    const z = (mid - centerLog) / sigma;
    const density = Math.exp(-0.5 * z * z);
    counts.push(Math.round(density * 1850 + Math.random() * 40));
  }

  const p50 = Math.pow(10, centerLog);
  const p90 = Math.pow(10, centerLog + 1.28 * sigma);
  const p99 = Math.pow(10, centerLog + 2.33 * sigma);

  const now = liveVol1h || (symbol === 'SOLUSDT' ? 0.00072 : symbol === 'ETHUSDT' ? 0.00049 : 0.00038);
  const nowZ = (Math.log10(now) - centerLog) / sigma;
  const nowPercentile = Math.min(99.9, Math.max(0.1, Number((50 + nowZ * 34).toFixed(1))));

  return {
    symbol,
    bin_edges: binEdges,
    counts,
    quantiles: {
      '0.5': p50,
      '0.9': p90,
      '0.99': p99,
    },
    now,
    now_percentile: nowPercentile,
  };
}

// Generate drawdown points for entire history
export function getDemoDrawdown(symbol: string): HistoryDrawdownResponse {
  const points: { t: number; close: number; drawdown: number }[] = [];
  const first = symbol === 'SOLUSDT' ? 1597104000 : 1502928000;
  const now = Math.floor(Date.now() / 1000);
  const stepDays = 7;
  const stepSec = stepDays * 86400;

  let price = symbol === 'BTCUSDT' ? 4000 : symbol === 'ETHUSDT' ? 300 : 3.5;
  let peak = price;
  let maxDd = 0;

  for (let t = first; t <= now; t += stepSec) {
    const d = new Date(t * 1000);
    const yr = d.getUTCFullYear();
    const mo = d.getUTCMonth();

    // Bull / bear trend cycle approximation
    let growth = 1.008;
    if (yr === 2018) growth = 0.965; // 2018 bear
    else if (yr === 2019) growth = 1.015;
    else if (yr === 2020) growth = mo < 3 ? 0.98 : 1.035; // 2020 run
    else if (yr === 2021) growth = mo > 4 && mo < 7 ? 0.94 : 1.025;
    else if (yr === 2022) growth = 0.962; // 2022 bear
    else if (yr === 2023) growth = 1.018;
    else if (yr >= 2024) growth = 1.015;

    price = price * growth * (0.96 + Math.random() * 0.08);
    if (price > peak) peak = price;
    const dd = price / peak - 1;
    if (dd < maxDd) maxDd = dd;

    points.push({
      t,
      close: Number(price.toFixed(2)),
      drawdown: Number(dd.toFixed(4)),
    });
  }

  return {
    symbol,
    max_drawdown: Number(maxDd.toFixed(4)),
    data: points,
  };
}

// Generate history series (OHLCV + realized vol)
export function getDemoSeries(
  symbol: string,
  bucket: string = '1d',
  maxPoints = 500
): HistorySeriesResponse {
  const stepSec =
    bucket === '1h'
      ? 3600
      : bucket === '1d'
      ? 86400
      : bucket === '1w'
      ? 604800
      : bucket === '1M'
      ? 2592000
      : 31536000;

  const totalPoints = Math.min(maxPoints, bucket === '1h' ? 300 : bucket === '1d' ? 500 : 200);
  const now = Math.floor(Date.now() / 1000);
  const start = now - totalPoints * stepSec;

  const data: SeriesPoint[] = [];
  let price = symbol === 'BTCUSDT' ? 62000 : symbol === 'ETHUSDT' ? 2600 : 135;
  const baseVol1m = symbol === 'SOLUSDT' ? 0.00062 : symbol === 'ETHUSDT' ? 0.00042 : 0.00032;

  for (let i = 0; i < totalPoints; i++) {
    const t = start + i * stepSec;
    const ret = (Math.random() - 0.495) * 0.04;
    const open = price;
    price = open * Math.exp(ret);
    const high = Math.max(open, price) * (1 + Math.random() * 0.015);
    const low = Math.min(open, price) * (1 - Math.random() * 0.015);
    const close = price;
    const volume = Math.round(close * (symbol === 'BTCUSDT' ? 450 : symbol === 'ETHUSDT' ? 3200 : 18000) * (0.8 + Math.random() * 0.5));
    const n = bucket === '1d' ? 1440 : bucket === '1h' ? 60 : 10080;
    const vol1m = baseVol1m * (0.7 + Math.random() * 0.7);
    const volAnn = vol1m * ANN_FACTOR;

    data.push({
      t,
      open: Number(open.toFixed(2)),
      high: Number(high.toFixed(2)),
      low: Number(low.toFixed(2)),
      close: Number(close.toFixed(2)),
      volume,
      n,
      vol_1m: Number(vol1m.toFixed(6)),
      vol_ann: Number(volAnn.toFixed(4)),
    });
  }

  return {
    symbol,
    bucket,
    truncated: false,
    data,
  };
}

// Generate rolling vol & regimes
export function getDemoRolling(symbol: string, days: number = 30): HistoryRollingResponse {
  const points: RollingPoint[] = [];
  const now = Math.floor(Date.now() / 1000);
  const totalDays = 365;
  const start = now - totalDays * 86400;

  let price = symbol === 'BTCUSDT' ? 45000 : symbol === 'ETHUSDT' ? 2200 : 95;
  const baseVolAnn = symbol === 'SOLUSDT' ? 0.95 : symbol === 'ETHUSDT' ? 0.75 : 0.55;

  for (let i = 0; i < totalDays; i++) {
    const t = start + i * 86400;
    price = price * (1 + (Math.random() - 0.49) * 0.035);
    const wave = Math.sin((i / 30) * Math.PI) * 0.35;
    const volAnn = Math.max(0.18, baseVolAnn * (1 + wave + (Math.random() - 0.5) * 0.2));
    const percentile = Math.min(99.9, Math.max(0.5, (volAnn / (baseVolAnn * 1.8)) * 100));

    let regime: 'Low' | 'Normal' | 'Elevated' | 'High' | 'Extreme' = 'Normal';
    if (percentile < 20) regime = 'Low';
    else if (percentile < 70) regime = 'Normal';
    else if (percentile < 90) regime = 'Elevated';
    else if (percentile < 98) regime = 'High';
    else regime = 'Extreme';

    const tier3 = regime === 'Low' || regime === 'Normal' ? 'Normal' : regime === 'Elevated' ? 'Elevated' : 'High';

    points.push({
      t,
      close: Number(price.toFixed(2)),
      vol_ann: Number(volAnn.toFixed(4)),
      percentile: Number(percentile.toFixed(1)),
      regime,
      tier3,
    });
  }

  return {
    symbol,
    days,
    regime_percentile_cuts: {
      Normal: 0.2,
      Elevated: 0.7,
      High: 0.9,
      Extreme: 0.98,
    },
    tier3_mapping: {
      Low: 'Normal',
      Normal: 'Normal',
      Elevated: 'Elevated',
      High: 'High',
      Extreme: 'High',
    },
    note: 'percentile is vs the full history (descriptive, uses data after each date)',
    data: points,
  };
}

// Intraday presets and simulator generator
export function getDemoIntraday(
  symbol: string,
  fromStr: string,
  toStr: string,
  detect: boolean = true
): HistoryIntradayResponse {
  // If SOL before 2020-08-11, throw 404 like real API
  const t0 = Math.floor(new Date(fromStr).getTime() / 1000);
  const t1 = Math.floor(new Date(toStr).getTime() / 1000);

  if (symbol === 'SOLUSDT' && t0 < 1597104000) {
    throw new Error('SOL has no data before 2020-08-11');
  }

  const durationSec = Math.max(3600, t1 - t0);
  const step = 60; // 1-minute steps
  const count = Math.min(14400, Math.floor(durationSec / step)); // max 10 days = 14400 mins

  const data: IntradayPoint[] = [];
  const alerts: AlertItem[] = [];

  let price = symbol === 'BTCUSDT' ? 32000 : symbol === 'ETHUSDT' ? 2100 : 75;
  const baseVol = symbol === 'SOLUSDT' ? 0.00065 : symbol === 'ETHUSDT' ? 0.00045 : 0.00035;

  // Check if preset range is a known high-vol period:
  // e.g. 2020-03-12, 2021-05-19, 2022-05-09 (Luna), 2022-11-08 (FTX)
  const isHighVolPreset =
    fromStr.includes('2020-03') ||
    fromStr.includes('2021-05') ||
    fromStr.includes('2022-05') ||
    fromStr.includes('2022-11');

  const isCalmControl = fromStr.includes('2022-12');

  const spikeCenter = Math.floor(count * 0.45);
  const spikeWidth = Math.floor(count * 0.15);

  let inEpisode = false;
  let episodeId = '';
  let episodePeak: 'Elevated' | 'High' = 'Elevated';
  let belowCount = 0;

  for (let i = 0; i < count; i++) {
    const t = t0 + i * step;
    const distFromSpike = Math.abs(i - spikeCenter);

    let mult = 1.0;
    if (isHighVolPreset && distFromSpike < spikeWidth) {
      const peakPower = 1 - distFromSpike / spikeWidth;
      mult = 1.0 + peakPower * 4.2;
    } else if (isCalmControl) {
      mult = 0.75 + Math.random() * 0.25;
    } else {
      mult = 0.85 + Math.random() * 0.4;
    }

    const ret = (Math.random() - 0.5) * (0.001 * mult);
    price = price * Math.exp(ret);

    const vol = baseVol * mult;
    const baselineMean = baseVol * 0.98;
    const baselineStd = baselineMean * 0.2;
    const z = (vol - baselineMean) / baselineStd;

    let tier: 'Normal' | 'Elevated' | 'High' = 'Normal';
    if (z >= 5.0 && vol >= 0.001) {
      tier = 'High';
    } else if (z >= 3.0 && vol >= 0.001) {
      tier = 'Elevated';
    }

    if (detect) {
      const timeIso = new Date(t * 1000).toISOString();
      if (!inEpisode) {
        if (tier !== 'Normal') {
          inEpisode = true;
          episodeId = `${symbol}_${timeIso}`;
          episodePeak = tier;
          belowCount = 0;
          alerts.push({
            id: episodeId,
            symbol,
            time: timeIso,
            episode_start: timeIso,
            tier: episodePeak,
            previous_tier: null,
            vol_15m: Number(vol.toFixed(6)),
            baseline_mean: Number(baselineMean.toFixed(6)),
            baseline_std: Number(baselineStd.toFixed(6)),
            z: Number(z.toFixed(1)),
            reason: `15m vol ${vol.toFixed(5)} is ${z.toFixed(1)} sigma above 24h baseline ${baselineMean.toFixed(5)}`,
            update: false,
            replay: true,
            first_time: timeIso,
            escalated: false,
          });
        }
      } else {
        // In episode
        if (tier === 'High' && episodePeak === 'Elevated') {
          episodePeak = 'High';
          alerts.push({
            id: episodeId,
            symbol,
            time: timeIso,
            episode_start: episodeId.split('_')[1],
            tier: 'High',
            previous_tier: 'Elevated',
            vol_15m: Number(vol.toFixed(6)),
            baseline_mean: Number(baselineMean.toFixed(6)),
            baseline_std: Number(baselineStd.toFixed(6)),
            z: Number(z.toFixed(1)),
            reason: `15m vol ${vol.toFixed(5)} is ${z.toFixed(1)} sigma above 24h baseline ${baselineMean.toFixed(5)} (Escalated)`,
            update: true,
            replay: true,
            first_time: episodeId.split('_')[1],
            escalated: true,
          });
        }

        if (z < 1.5 || vol < 0.001) {
          belowCount++;
          if (belowCount >= 5) {
            inEpisode = false;
            belowCount = 0;
          }
        } else {
          belowCount = 0;
        }
      }
    }

    data.push({
      t,
      close: Number(price.toFixed(2)),
      vol: Number(vol.toFixed(6)),
      z: detect ? Number(z.toFixed(2)) : undefined,
      tier: detect ? tier : undefined,
    });
  }

  return {
    symbol,
    window: 15,
    detect,
    data,
    alerts,
  };
}

// Compare correlation 3x3 matrix
export function getDemoCorrelation(bucket = '1d'): CompareCorrelationResponse {
  // Typical correlation: BTC & ETH ~0.84, BTC & SOL ~0.72, ETH & SOL ~0.76
  const matrix =
    bucket === '1d'
      ? [
          [1.0, 0.852, 0.738],
          [0.852, 1.0, 0.774],
          [0.738, 0.774, 1.0],
        ]
      : [
          [1.0, 0.792, 0.684],
          [0.792, 1.0, 0.718],
          [0.684, 0.718, 1.0],
        ];

  return {
    bucket,
    n: bucket === '1d' ? 1480 : 35500,
    symbols: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'],
    matrix,
  };
}

// Rolling 30-day correlation between pair a and b
export function getDemoRollingCorrelation(a: string, b: string, days = 30): CompareRollingResponse {
  const points: { t: number; corr: number }[] = [];
  const now = Math.floor(Date.now() / 1000);
  const totalDays = 365;
  const start = now - totalDays * 86400;

  const baseCorr =
    (a.includes('BTC') && b.includes('ETH')) || (b.includes('BTC') && a.includes('ETH'))
      ? 0.85
      : 0.74;

  for (let i = 0; i < totalDays; i++) {
    const t = start + i * 86400;
    const wave = Math.sin((i / 40) * Math.PI) * 0.12;
    const corr = Math.max(0.35, Math.min(0.96, baseCorr + wave + (Math.random() - 0.5) * 0.05));
    points.push({
      t,
      corr: Number(corr.toFixed(3)),
    });
  }

  return {
    a,
    b,
    days,
    data: points,
  };
}
