import { DetectorConfig } from '../types';

export const DEFAULT_SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'];

export const ANN_FACTOR = Math.sqrt(1440 * 365); // 724.9827583467435 (1-min std to annualised)

export const DEFAULT_DETECTOR_CONFIG: DetectorConfig = {
  baseline_points: 1440, // 24 hours of 15m points
  min_baseline_points: 120, // 2 hours minimum
  min_std_ratio: 0.1, // floor: std >= 10% of baseline mean
  elevated_z: 3.0,
  high_z: 5.0,
  exit_z: 1.5,
  exit_confirm_minutes: 5,
  floor: {
    default: 0.0010,
    BTCUSDT: 0.0010,
    ETHUSDT: 0.0012,
    SOLUSDT: 0.0015,
  },
  cooldown_minutes: {
    default: 30,
    BTCUSDT: 30,
    ETHUSDT: 30,
    SOLUSDT: 30,
  },
};

export const FEATURE_CONFIG = {
  ewma_lambda: 0.94,
  min_valid_fraction: 0.8,
  buffer_minutes: 1560, // 26 hours
  startup_backfill_minutes: 180, // fetch recent 3 hours on startup
  trade_throttle_ms: 1000,
};

export const REGIME_LABELS = ['Low', 'Normal', 'Elevated', 'High', 'Extreme'] as const;
export const REGIME_CUTS = [0, 0.20, 0.70, 0.90, 0.98, 1.0];
export const TIER3_MAPPING = {
  Low: 'Normal',
  Normal: 'Normal',
  Elevated: 'Elevated',
  High: 'High',
  Extreme: 'High',
} as const;

export const BINANCE_ENDPOINTS = {
  ws_base: 'wss://stream.binance.com:9443/stream?streams=',
  ws_fallback: 'wss://data-stream.binance.vision/stream?streams=',
  rest_klines: 'https://api.binance.com/api/v3/klines',
  rest_ticker_24h: 'https://api.binance.com/api/v3/ticker/24hr',
};
