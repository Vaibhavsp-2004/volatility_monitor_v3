export type CoinSymbol = 'BTCUSDT' | 'ETHUSDT' | 'SOLUSDT';
export type Tier = 'Normal' | 'Elevated' | 'High';
export type Regime = 'Low' | 'Normal' | 'Elevated' | 'High' | 'Extreme';
export type TimeMode = 'UTC' | 'Local';
export type ConnectionStatus = 'Live' | 'Binance Live' | 'Connecting' | 'Reconnecting' | 'Offline' | 'Demo';
export type DataSourceMode = 'binance' | 'fastapi' | 'demo';

export interface DetectorConfig {
  baseline_points: number;
  min_baseline_points: number;
  min_std_ratio: number;
  elevated_z: number;
  high_z: number;
  exit_z: number;
  exit_confirm_minutes: number;
  floor: {
    default: number;
    BTCUSDT?: number;
    ETHUSDT?: number;
    SOLUSDT?: number;
    [key: string]: number | undefined;
  };
  cooldown_minutes: {
    default: number;
    [key: string]: number | undefined;
  };
}

export interface AlertItem {
  id: string; // e.g. BTCUSDT_2022-05-08T12:00:00Z
  symbol: string;
  time: string; // ISO
  episode_start: string; // ISO
  tier: Tier;
  previous_tier?: Tier | null;
  vol_15m: number;
  baseline_mean: number | null;
  baseline_std: number | null;
  z: number | null;
  reason: string;
  update: boolean;
  replay?: boolean;
  first_time?: string;
  escalated?: boolean;
}

export interface VolRow {
  symbol: string;
  time: string;
  open_time: number;
  source?: string;
  close: number | null;
  vol_5m: number | null;
  vol_15m: number | null;
  vol_1h: number | null;
  vol_24h: number | null;
  ewma: number | null;
  parkinson: number | null;
  volume_1m: number | null;
  volume_change_pct: number | null;
  baseline_mean: number | null;
  baseline_std: number | null;
  z: number | null;
  tier: Tier;
  in_episode: boolean;
  percentile_1h?: number | null;
  latency_ms?: number | null;
}

export interface SymbolLiveState {
  price: number | null;
  price_time: string | null;
  vol: VolRow | null;
  previous_price?: number | null;
  price_direction?: 'up' | 'down' | 'same';
}

export interface LiveStateSnapshot {
  server_time: string;
  symbols: Record<string, SymbolLiveState>;
  recent: Record<string, VolRow[]>;
  alerts: AlertItem[];
}

export interface PipelineHealth {
  kafka_ok: boolean;
  last_error: string | null;
  topics: {
    ticks: { messages: number; last_message_age_s: number | null };
    vol: { messages: number; last_message_age_s: number | null };
    alerts: { messages: number; last_message_age_s: number | null };
  };
  avg_latency_ms: number | null;
  processor_stale: boolean;
  ws_clients: number;
}

export interface SymbolMeta {
  symbol: string;
  first: number; // unix seconds
  last: number; // unix seconds
  rows: number;
  missing_minutes: number;
}

export interface LargestGap {
  start: number; // unix seconds
  minutes: number;
}

export interface QualityMeta {
  rows: number;
  first: number;
  last: number;
  expected_rows: number;
  missing_minutes: number;
  missing_pct: number;
  largest_gaps: LargestGap[];
}

export interface SeriesPoint {
  t: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  n: number;
  vol_1m: number | null;
  vol_ann: number | null;
}

export interface HistorySeriesResponse {
  symbol: string;
  bucket: string;
  truncated: boolean;
  data: SeriesPoint[];
}

export interface RollingPoint {
  t: number; // unix seconds
  close: number;
  vol_ann: number | null;
  percentile: number | null;
  regime: Regime | null;
  tier3: 'Normal' | 'Elevated' | 'High' | null;
}

export interface HistoryRollingResponse {
  symbol: string;
  days: number;
  regime_percentile_cuts: Record<string, number>;
  tier3_mapping: Record<string, string>;
  note: string;
  data: RollingPoint[];
}

export interface YearStats {
  n: number;
  std_pct: number;
  vol_ann: number;
  skew: number;
  excess_kurtosis: number;
  share_gt_3sigma_pct: number;
  max_gain_pct: number;
  max_loss_pct: number;
  acf_abs: {
    '1': number;
    '5': number;
    '15': number;
    '60': number;
  };
}

export interface HistoryYearlyResponse {
  symbol: string;
  years: Record<string, YearStats>;
  pooled_2020_2022: YearStats | null;
  trend: {
    pct_per_year: number;
    years_used: number[];
    note: string;
  } | null;
}

export interface HistoryHeatmapResponse {
  symbol: string;
  timezone: string;
  unit: string;
  rows: string[]; // ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  matrix: (number | null)[][]; // 7 rows x 24 cols
}

export interface DrawdownPoint {
  t: number; // unix seconds
  close: number;
  drawdown: number;
}

export interface HistoryDrawdownResponse {
  symbol: string;
  max_drawdown: number;
  data: DrawdownPoint[];
}

export interface HistoryDistributionResponse {
  symbol: string;
  bin_edges: number[];
  counts: number[];
  quantiles: {
    '0.5': number;
    '0.9': number;
    '0.99': number;
  };
  now: number | null;
  now_percentile: number | null;
}

export interface IntradayPoint {
  t: number; // unix seconds
  close: number;
  vol: number | null;
  z?: number | null;
  tier?: Tier | null;
}

export interface HistoryIntradayResponse {
  symbol: string;
  window: number;
  detect: boolean;
  data: IntradayPoint[];
  alerts: AlertItem[];
}

export interface CompareCorrelationResponse {
  bucket: string;
  n: number;
  symbols: string[];
  matrix: number[][];
}

export interface CompareRollingResponse {
  a: string;
  b: string;
  days: number;
  data: { t: number; corr: number }[];
}

export interface AlertListResponse {
  count: number;
  items: AlertItem[];
}

export interface DetectorThresholds {
  elevated_z: number;
  high_z: number;
  exit_z: number;
  exit_confirm_minutes: number;
  cooldown_minutes: number;
  floor_default: number;
  source: 'default' | 'agent_feedback' | 'manual';
  updated_at: string;
}

export interface CacheSymbolStatus {
  symbol: CoinSymbol;
  candle_count: number;
  target_candles: number;
  coverage_hours: number;
  coverage_days: number;
  first_time: number | null;
  last_time: number | null;
  latest_close: number | null;
  latest_vol_15m_bp: number | null;
  latest_z: number | null;
  avg_vol_15m_bp: number;
  p95_vol_15m_bp: number;
  max_z: number;
}

export interface CacheStatusSnapshot {
  window_days: number;
  max_candles_per_symbol: number;
  cache_ready: boolean;
  warming_up: boolean;
  ws_connected: boolean;
  ws_endpoint: string;
  last_persisted_at: string | null;
  cache_file_bytes: number;
  thresholds: DetectorThresholds;
  symbols: Record<CoinSymbol, CacheSymbolStatus>;
}

export interface AgentTimelineEntry {
  step: number;
  agent:
    | 'Supervisor Agent'
    | 'Anomaly Investigator'
    | 'Market Analyst'
    | 'News Intelligence'
    | 'Risk Assessment'
    | 'Final Report'
    | 'Actions & Outputs';
  status: 'completed' | 'skipped' | 'warning';
  started_at: string;
  completed_at: string;
  duration_ms: number;
  tools_used: string[];
  summary: string;
}

export interface NewsSourceLink {
  title: string;
  uri: string;
}

export interface ThresholdSuggestion {
  elevated_z: number;
  high_z: number;
  exit_z: number;
  cooldown_minutes: number;
  rationale: string;
}

export interface InvestigationReportPayload {
  investigation_id: string;
  symbol: CoinSymbol;
  trigger_type: 'alert' | 'manual';
  alert_id: string;
  headline: string;
  risk_level: 'Low' | 'Medium' | 'High' | 'Critical';
  risk_score: number;
  executive_summary: string;
  supervisor_plan: string;
  activated_agents: string[];
  anomaly_findings: {
    summary: string;
    is_statistically_significant: boolean;
    metrics: Record<string, unknown>;
  };
  market_findings: {
    summary: string;
    regime_note: string;
    metrics: Record<string, unknown>;
  };
  news_findings: {
    summary: string;
    catalysts: string[];
    sources: NewsSourceLink[];
  };
  risk_findings: {
    summary: string;
    risk_level: 'Low' | 'Medium' | 'High' | 'Critical';
    risk_score: number;
    alert_action: string;
  };
  recommended_actions: string[];
  threshold_recommendation: string;
  suggested_thresholds: ThresholdSuggestion | null;
  telegram_status: {
    dispatched: boolean;
    detail: string;
  };
  timeline: AgentTimelineEntry[];
  total_duration_ms: number;
  created_at: string;
}

export interface SavedInvestigationRecord {
  userId: string;
  investigationId: string;
  symbol: CoinSymbol;
  triggerType: 'alert' | 'manual';
  alertId: string;
  riskLevel: 'Low' | 'Medium' | 'High' | 'Critical';
  riskScore: number;
  headline: string;
  executiveSummary: string;
  supervisorPlan: string;
  activatedAgents: string[];
  anomalySummary: string;
  marketSummary: string;
  newsSummary: string;
  riskSummary: string;
  recommendedActions: string[];
  thresholdRecommendation: string;
  feedbackApplied: boolean;
  telegramDispatched: boolean;
  timelineSteps: number;
  totalDurationMs: number;
  createdAt?: unknown;
}

export interface SavedAlertRecord {
  userId: string;
  alertId: string;
  symbol: CoinSymbol;
  tier: Tier;
  time: string;
  episodeStart: string;
  vol15m: number;
  baselineMean: number;
  baselineStd: number;
  z: number;
  reason: string;
  escalated: boolean;
  createdAt?: unknown;
}

export interface SavedCacheSnapshot {
  userId: string;
  snapshotId: string;
  symbol: CoinSymbol;
  windowDays: number;
  candleCount: number;
  firstTime: number;
  lastTime: number;
  latestClose: number;
  avgVol15mBp: number;
  p95Vol15mBp: number;
  maxZ: number;
  createdAt?: unknown;
}

export interface DetectorConfigLog {
  userId: string;
  configId: string;
  elevatedZ: number;
  highZ: number;
  exitZ: number;
  cooldownMinutes: number;
  source: 'default' | 'agent_feedback' | 'manual';
  note: string;
  createdAt?: unknown;
}

