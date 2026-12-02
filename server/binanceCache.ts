import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  AlertItem,
  CoinSymbol,
  CompareCorrelationResponse,
  HistoryDistributionResponse,
  HistorySeriesResponse,
  LiveStateSnapshot,
  PipelineHealth,
  SeriesPoint,
  Tier,
  VolRow,
} from '../src/types/index.ts';
import { ANN_FACTOR, DEFAULT_DETECTOR_CONFIG } from '../src/lib/config.ts';

export interface CachedCandle {
  open_time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  close_time: number;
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

interface SymbolRuntimeState {
  symbol: CoinSymbol;
  candles: CachedCandle[];
  history15mVol: number[];
  recentVolRows: VolRow[];
  lastOpenTime: number;
  lastTradeTime: number;
  currentEpisode: {
    id: string;
    start: string;
    peak: Tier;
  } | null;
  cooldownUntil: number;
  belowCount: number;
}

const SYMBOLS: CoinSymbol[] = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'];
const CACHE_DAYS = 7;
const MAX_CANDLES = CACHE_DAYS * 24 * 60; // 10,080 1m candles per symbol
const CACHE_DIR = path.resolve(process.cwd(), '.cache');
const CACHE_FILE = path.join(CACHE_DIR, 'binance_cache_7d.json');

const REST_ENDPOINTS = [
  'https://data-api.binance.vision/api/v3/klines',
  'https://api.binance.com/api/v3/klines',
];

const WS_ENDPOINTS = [
  'wss://data-stream.binance.vision/stream',
  'wss://stream.binance.com:9443/stream',
];

export class ServerBinanceCache {
  private states: Record<CoinSymbol, SymbolRuntimeState>;
  private liveState: LiveStateSnapshot;
  private thresholds: DetectorThresholds = {
    elevated_z: DEFAULT_DETECTOR_CONFIG.elevated_z,
    high_z: DEFAULT_DETECTOR_CONFIG.high_z,
    exit_z: DEFAULT_DETECTOR_CONFIG.exit_z,
    exit_confirm_minutes: DEFAULT_DETECTOR_CONFIG.exit_confirm_minutes,
    cooldown_minutes: DEFAULT_DETECTOR_CONFIG.cooldown_minutes.default,
    floor_default: DEFAULT_DETECTOR_CONFIG.floor.default,
    source: 'default',
    updated_at: new Date().toISOString(),
  };

  private ws: WebSocket | null = null;
  private wsUrlIdx = 0;
  private wsConnected = false;
  private wsReconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private warmingUp = false;
  private cacheReady = false;
  private lastPersistedAt: string | null = null;
  private cacheFileBytes = 0;

  private messageCounts = { ticks: 0, vol: 0, alerts: 0 };
  private lastMsgTimes: { ticks: number | null; vol: number | null; alerts: number | null } = {
    ticks: null,
    vol: null,
    alerts: null,
  };
  private latencies: number[] = [];

  constructor() {
    this.states = {
      BTCUSDT: this.createEmptyRuntime('BTCUSDT'),
      ETHUSDT: this.createEmptyRuntime('ETHUSDT'),
      SOLUSDT: this.createEmptyRuntime('SOLUSDT'),
    };
    this.liveState = {
      server_time: new Date().toISOString(),
      symbols: {
        BTCUSDT: { price: null, price_time: null, vol: null, price_direction: 'same' },
        ETHUSDT: { price: null, price_time: null, vol: null, price_direction: 'same' },
        SOLUSDT: { price: null, price_time: null, vol: null, price_direction: 'same' },
      },
      recent: {
        BTCUSDT: [],
        ETHUSDT: [],
        SOLUSDT: [],
      },
      alerts: [],
    };
  }

  private createEmptyRuntime(symbol: CoinSymbol): SymbolRuntimeState {
    return {
      symbol,
      candles: [],
      history15mVol: [],
      recentVolRows: [],
      lastOpenTime: -1,
      lastTradeTime: 0,
      currentEpisode: null,
      cooldownUntil: 0,
      belowCount: 0,
    };
  }

  public async start(): Promise<void> {
    if (this.warmingUp) return;
    this.warmingUp = true;
    try {
      await this.loadFromDisk();
      await Promise.all(SYMBOLS.map((sym) => this.backfillSymbol7Days(sym)));
      this.cacheReady = true;
      await this.saveToDisk();
    } catch (err) {
      console.error('[BinanceCache] Startup warmup error:', err);
    } finally {
      this.warmingUp = false;
      this.connectWebSocket();
    }
  }

  public stop(): void {
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
    if (this.wsReconnectTimer) {
      clearTimeout(this.wsReconnectTimer);
      this.wsReconnectTimer = null;
    }
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
  }

  private async loadFromDisk(): Promise<void> {
    try {
      const stat = await fs.stat(CACHE_FILE);
      this.cacheFileBytes = stat.size;
      const raw = await fs.readFile(CACHE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as {
        saved_at?: string;
        alerts?: AlertItem[];
        thresholds?: DetectorThresholds;
        symbols?: Record<string, CachedCandle[]>;
      };

      const cutoffMs = Date.now() - CACHE_DAYS * 24 * 60 * 60 * 1000;
      if (parsed.thresholds) {
        this.thresholds = parsed.thresholds;
      }
      if (Array.isArray(parsed.alerts)) {
        this.liveState.alerts = parsed.alerts.slice(0, 200);
      }
      if (parsed.saved_at) {
        this.lastPersistedAt = parsed.saved_at;
      }

      if (parsed.symbols) {
        for (const sym of SYMBOLS) {
          const list = parsed.symbols[sym];
          if (Array.isArray(list) && list.length > 0) {
            const valid = list
              .filter((c) => c && typeof c.open_time === 'number' && c.open_time >= cutoffMs)
              .sort((a, b) => a.open_time - b.open_time)
              .slice(-MAX_CANDLES);
            this.states[sym].candles = valid;
            if (valid.length > 0) {
              this.states[sym].lastOpenTime = valid[valid.length - 1].open_time;
              this.rebuildSymbolMetrics(sym);
            }
          }
        }
      }
      console.log('[BinanceCache] Loaded cached 7-day candles from disk.');
    } catch {
      // Cold start: no cache file yet
    }
  }

  private scheduleDiskPersist(): void {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.saveToDisk();
    }, 30000);
  }

  private async saveToDisk(): Promise<void> {
    try {
      await fs.mkdir(CACHE_DIR, { recursive: true });
      const payload = {
        saved_at: new Date().toISOString(),
        thresholds: this.thresholds,
        alerts: this.liveState.alerts.slice(0, 200),
        symbols: {
          BTCUSDT: this.states.BTCUSDT.candles,
          ETHUSDT: this.states.ETHUSDT.candles,
          SOLUSDT: this.states.SOLUSDT.candles,
        },
      };
      const serialized = JSON.stringify(payload);
      await fs.writeFile(CACHE_FILE, serialized, 'utf-8');
      this.lastPersistedAt = payload.saved_at;
      this.cacheFileBytes = Buffer.byteLength(serialized, 'utf-8');
    } catch (err) {
      console.warn('[BinanceCache] Disk persist skipped:', err);
    }
  }

  private async fetchKlinesBatch(
    symbol: CoinSymbol,
    startTime: number,
    endTime: number,
    limit = 1000
  ): Promise<CachedCandle[]> {
    const query = `symbol=${symbol}&interval=1m&startTime=${startTime}&endTime=${endTime}&limit=${limit}`;
    for (const base of REST_ENDPOINTS) {
      try {
        const res = await fetch(`${base}?${query}`, { signal: AbortSignal.timeout(9000) });
        if (!res.ok) continue;
        const rows = (await res.json()) as unknown[][];
        if (!Array.isArray(rows)) continue;
        const now = Date.now();
        const candles: CachedCandle[] = [];
        for (const r of rows) {
          const openTime = Number(r[0]);
          const closeTime = Number(r[6]);
          if (!Number.isFinite(openTime) || closeTime >= now) continue;
          candles.push({
            open_time: openTime,
            open: Number(r[1]),
            high: Number(r[2]),
            low: Number(r[3]),
            close: Number(r[4]),
            volume: Number(r[5]),
            close_time: closeTime,
          });
        }
        return candles;
      } catch {
        // Try fallback endpoint
      }
    }
    return [];
  }

  private async backfillSymbol7Days(symbol: CoinSymbol): Promise<void> {
    const state = this.states[symbol];
    const now = Date.now();
    const sevenDaysAgo = now - CACHE_DAYS * 24 * 60 * 60 * 1000;

    // Determine start pointer: resume from lastOpenTime + 60s if disk cache is recent
    let cursor = sevenDaysAgo;
    if (state.lastOpenTime > sevenDaysAgo) {
      cursor = state.lastOpenTime + 60_000;
    }

    const fetched: CachedCandle[] = [];
    let safetyCounter = 0;
    while (cursor < now - 60_000 && safetyCounter < 14) {
      safetyCounter++;
      const batchEnd = Math.min(now, cursor + 1000 * 60_000);
      const batch = await this.fetchKlinesBatch(symbol, cursor, batchEnd, 1000);
      if (batch.length === 0) break;
      fetched.push(...batch);
      const lastOpen = batch[batch.length - 1].open_time;
      if (lastOpen < cursor) break;
      cursor = lastOpen + 60_000;
      if (batch.length < 900) break;
    }

    if (fetched.length > 0) {
      const mergedMap = new Map<number, CachedCandle>();
      for (const c of state.candles) {
        if (c.open_time >= sevenDaysAgo) mergedMap.set(c.open_time, c);
      }
      for (const c of fetched) {
        if (c.open_time >= sevenDaysAgo) mergedMap.set(c.open_time, c);
      }
      const merged = Array.from(mergedMap.values())
        .sort((a, b) => a.open_time - b.open_time)
        .slice(-MAX_CANDLES);
      state.candles = merged;
      if (merged.length > 0) {
        state.lastOpenTime = merged[merged.length - 1].open_time;
      }
    }

    this.rebuildSymbolMetrics(symbol);
    console.log(`[BinanceCache] ${symbol}: ${state.candles.length} cached 1m candles ready.`);
  }

  private rebuildSymbolMetrics(symbol: CoinSymbol): void {
    const state = this.states[symbol];
    const candles = state.candles;
    state.history15mVol = [];
    state.recentVolRows = [];

    if (candles.length < 16) return;

    // Warm up 24h baseline (1440 points) across cached candles
    const startBaselineIdx = Math.max(15, candles.length - 1680);
    for (let i = startBaselineIdx; i < candles.length; i++) {
      const slice = candles.slice(Math.max(0, i - 15), i);
      const v15 = this.calcRealizedVolFromSlice(slice);
      if (v15 !== null) {
        state.history15mVol.push(v15);
        if (state.history15mVol.length > DEFAULT_DETECTOR_CONFIG.baseline_points) {
          state.history15mVol.shift();
        }
      }
    }

    // Build recent 240 rows for instant live chart rendering
    const recentCount = Math.min(240, candles.length - 15);
    const recent: VolRow[] = [];
    for (let i = candles.length - recentCount; i < candles.length; i++) {
      const row = this.computeVolRowFromCandles(symbol, candles.slice(Math.max(0, i - 1445), i + 1), candles[i], 'cache');
      if (row) recent.push(row);
    }

    state.recentVolRows = recent;
    this.liveState.recent[symbol] = recent;
    const latestRow = recent[recent.length - 1] || null;
    const latestCandle = candles[candles.length - 1];
    this.liveState.symbols[symbol] = {
      price: latestCandle ? latestCandle.close : null,
      price_time: latestCandle ? new Date(latestCandle.close_time).toISOString() : null,
      vol: latestRow,
      previous_price: latestCandle ? latestCandle.close : null,
      price_direction: 'same',
    };
    this.liveState.server_time = new Date().toISOString();
  }

  private connectWebSocket(): void {
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }

    const streamNames = SYMBOLS.flatMap((s) => [
      `${s.toLowerCase()}@kline_1m`,
      `${s.toLowerCase()}@trade`,
    ]).join('/');

    const endpoint = WS_ENDPOINTS[this.wsUrlIdx % WS_ENDPOINTS.length];
    const fullUrl = `${endpoint}?streams=${streamNames}`;

    try {
      const socket = new WebSocket(fullUrl);
      this.ws = socket;

      socket.onopen = () => {
        this.wsConnected = true;
        console.log(`[BinanceCache] WebSocket connected: ${endpoint}`);
      };

      socket.onmessage = (event) => {
        try {
          const payload = JSON.parse(String(event.data));
          this.handleWsPayload(payload);
        } catch {
          // ignore malformed WS frames
        }
      };

      socket.onerror = () => {
        this.wsConnected = false;
      };

      socket.onclose = () => {
        this.wsConnected = false;
        this.ws = null;
        this.wsUrlIdx = (this.wsUrlIdx + 1) % WS_ENDPOINTS.length;
        if (this.wsReconnectTimer) clearTimeout(this.wsReconnectTimer);
        this.wsReconnectTimer = setTimeout(() => this.connectWebSocket(), 4000);
      };
    } catch {
      this.wsConnected = false;
      this.wsUrlIdx = (this.wsUrlIdx + 1) % WS_ENDPOINTS.length;
      if (this.wsReconnectTimer) clearTimeout(this.wsReconnectTimer);
      this.wsReconnectTimer = setTimeout(() => this.connectWebSocket(), 5000);
    }
  }

  private handleWsPayload(payload: { data?: Record<string, any> }): void {
    const data = payload?.data;
    if (!data) return;

    const eventType = data.e;
    if (eventType === 'trade') {
      const sym = data.s as CoinSymbol;
      if (!SYMBOLS.includes(sym)) return;
      const state = this.states[sym];
      const now = Date.now();
      if (now - state.lastTradeTime < 1000) return;
      state.lastTradeTime = now;

      const price = Number(data.p);
      const tradeTime = Number(data.T);
      const cur = this.liveState.symbols[sym];
      const oldPrice = cur?.price ?? null;
      const dir =
        oldPrice !== null ? (price > oldPrice ? 'up' : price < oldPrice ? 'down' : 'same') : 'same';

      this.liveState.symbols[sym] = {
        ...cur,
        previous_price: oldPrice,
        price,
        price_direction: dir,
        price_time: new Date(tradeTime).toISOString(),
      };
      this.messageCounts.ticks++;
      this.lastMsgTimes.ticks = now;
      this.liveState.server_time = new Date().toISOString();
    } else if (eventType === 'kline') {
      const k = data.k;
      if (!k || !k.x) return;
      const sym = k.s as CoinSymbol;
      if (!SYMBOLS.includes(sym)) return;

      const state = this.states[sym];
      const openTime = Number(k.t);
      if (openTime <= state.lastOpenTime) return;

      const candle: CachedCandle = {
        open_time: openTime,
        open: Number(k.o),
        high: Number(k.h),
        low: Number(k.l),
        close: Number(k.c),
        volume: Number(k.v),
        close_time: Number(k.T),
      };

      state.candles.push(candle);
      state.lastOpenTime = openTime;
      const cutoff = Date.now() - CACHE_DAYS * 24 * 60 * 60 * 1000;
      while (state.candles.length > MAX_CANDLES || (state.candles[0] && state.candles[0].open_time < cutoff)) {
        state.candles.shift();
      }

      const now = Date.now();
      const latencyMs = Math.max(0, now - (openTime + 60000));
      this.latencies.push(latencyMs);
      if (this.latencies.length > 60) this.latencies.shift();

      const volRow = this.computeVolRowFromCandles(
        sym,
        state.candles.slice(-1450),
        candle,
        'ws_cached',
        latencyMs
      );

      if (volRow) {
        const prev = this.liveState.symbols[sym]?.price ?? null;
        this.liveState.symbols[sym] = {
          price: volRow.close,
          price_time: volRow.time,
          vol: volRow,
          previous_price: prev,
          price_direction: prev !== null && volRow.close !== null ? (volRow.close > prev ? 'up' : volRow.close < prev ? 'down' : 'same') : 'same',
        };
        state.recentVolRows.push(volRow);
        if (state.recentVolRows.length > 240) state.recentVolRows.shift();
        this.liveState.recent[sym] = [...state.recentVolRows];
        this.messageCounts.vol++;
        this.lastMsgTimes.vol = now;
        this.runDetector(sym, volRow);
      }

      this.liveState.server_time = new Date().toISOString();
      this.scheduleDiskPersist();
    }
  }

  private calcRealizedVolFromSlice(slice: CachedCandle[]): number | null {
    if (slice.length < 12) return null;
    const rets: number[] = [];
    for (let i = 1; i < slice.length; i++) {
      const p = slice[i - 1].close;
      const c = slice[i].close;
      if (p > 0 && c > 0) rets.push(Math.log(c / p));
    }
    if (rets.length < 10) return null;
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    const variance =
      rets.reduce((acc, r) => acc + Math.pow(r - mean, 2), 0) / Math.max(1, rets.length - 1);
    return Math.sqrt(variance);
  }

  private computeVolRowFromCandles(
    symbol: CoinSymbol,
    candles: CachedCandle[],
    currentCandle: CachedCandle,
    source: string,
    latencyMs = 45
  ): VolRow | null {
    if (candles.length < 2) return null;

    const returns: number[] = [];
    for (let i = 1; i < candles.length; i++) {
      const prev = candles[i - 1].close;
      const curr = candles[i].close;
      returns.push(prev > 0 && curr > 0 ? Math.log(curr / prev) : 0);
    }

    const stdWindow = (win: number): number | null => {
      if (returns.length < Math.ceil(win * 0.8)) return null;
      const slice = returns.slice(-win);
      const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
      const variance =
        slice.reduce((acc, r) => acc + Math.pow(r - mean, 2), 0) / Math.max(1, slice.length - 1);
      return Math.sqrt(variance);
    };

    const vol5 = stdWindow(5);
    const vol15 = stdWindow(15);
    const vol60 = stdWindow(60);
    const vol1440 = stdWindow(1440);

    let ewmaVar = 0;
    const alpha = 1 - 0.94;
    for (const r of returns.slice(-60)) {
      ewmaVar = (1 - alpha) * ewmaVar + alpha * (r * r);
    }
    const ewma = Math.sqrt(ewmaVar);

    const p15 = candles.slice(-15);
    let pSum = 0;
    for (const c of p15) {
      if (c.high > 0 && c.low > 0) {
        const hl = Math.log(c.high / c.low);
        pSum += hl * hl;
      }
    }
    const parkinson = p15.length >= 12 ? Math.sqrt(pSum / (4 * Math.log(2) * p15.length)) : null;

    const vol1m = currentCandle.volume * currentCandle.close;
    const prevVols = candles.slice(-61, -1).map((c) => c.volume * c.close);
    const meanPrevVol =
      prevVols.length >= 30 ? prevVols.reduce((a, b) => a + b, 0) / prevVols.length : vol1m;
    const volChangePct = meanPrevVol > 0 ? vol1m / meanPrevVol - 1 : 0;

    const state = this.states[symbol];
    const baseQueue = state.history15mVol;
    let baseMean: number | null = null;
    let baseStd: number | null = null;
    let z: number | null = null;

    if (baseQueue.length >= DEFAULT_DETECTOR_CONFIG.min_baseline_points && vol15 !== null) {
      baseMean = baseQueue.reduce((a, b) => a + b, 0) / baseQueue.length;
      const variance =
        baseQueue.reduce((acc, v) => acc + Math.pow(v - baseMean!, 2), 0) /
        Math.max(1, baseQueue.length - 1);
      baseStd = Math.max(Math.sqrt(variance), DEFAULT_DETECTOR_CONFIG.min_std_ratio * baseMean);
      if (baseStd > 0) z = (vol15 - baseMean) / baseStd;
    }

    const cfgFloor =
      DEFAULT_DETECTOR_CONFIG.floor[symbol] ?? this.thresholds.floor_default;
    let tier: Tier = 'Normal';
    if (z !== null && vol15 !== null && vol15 >= cfgFloor) {
      if (z >= this.thresholds.high_z) tier = 'High';
      else if (z >= this.thresholds.elevated_z) tier = 'Elevated';
    }

    return {
      symbol,
      time: new Date(currentCandle.close_time).toISOString(),
      open_time: currentCandle.open_time,
      source,
      close: currentCandle.close,
      vol_5m: vol5,
      vol_15m: vol15,
      vol_1h: vol60,
      vol_24h: vol1440,
      ewma,
      parkinson,
      volume_1m: vol1m,
      volume_change_pct: volChangePct,
      baseline_mean: baseMean,
      baseline_std: baseStd,
      z: z !== null ? Number(z.toFixed(2)) : null,
      tier,
      in_episode: state.currentEpisode !== null,
      percentile_1h: z !== null ? Math.min(99.9, Math.max(0.5, 50 + z * 15)) : 50,
      latency_ms: latencyMs,
    };
  }

  private runDetector(symbol: CoinSymbol, row: VolRow): void {
    const state = this.states[symbol];
    const vol15 = row.vol_15m;
    if (vol15 === null) return;

    state.history15mVol.push(vol15);
    if (state.history15mVol.length > DEFAULT_DETECTOR_CONFIG.baseline_points) {
      state.history15mVol.shift();
    }

    const t = new Date(row.time).getTime();
    const cfgFloor = DEFAULT_DETECTOR_CONFIG.floor[symbol] ?? this.thresholds.floor_default;
    const z = row.z;
    const rawTier = row.tier;

    let alert: AlertItem | null = null;
    const ep = state.currentEpisode;

    if (ep === null) {
      const cooled = state.cooldownUntil === 0 || t >= state.cooldownUntil;
      if (rawTier !== 'Normal' && cooled) {
        state.currentEpisode = {
          id: `${symbol}_${row.time}`,
          start: row.time,
          peak: rawTier,
        };
        state.belowCount = 0;
        alert = {
          id: state.currentEpisode.id,
          symbol,
          time: row.time,
          episode_start: row.time,
          tier: rawTier,
          previous_tier: null,
          vol_15m: vol15,
          baseline_mean: row.baseline_mean,
          baseline_std: row.baseline_std,
          z,
          reason: `15m vol ${vol15.toFixed(5)} is ${(z || 0).toFixed(1)} sigma above 24h baseline ${(row.baseline_mean || 0).toFixed(5)}`,
          update: false,
          replay: false,
          first_time: row.time,
          escalated: false,
        };
      }
    } else {
      if (rawTier === 'High' && ep.peak === 'Elevated') {
        const prev = ep.peak;
        ep.peak = 'High';
        alert = {
          id: ep.id,
          symbol,
          time: row.time,
          episode_start: ep.start,
          tier: 'High',
          previous_tier: prev,
          vol_15m: vol15,
          baseline_mean: row.baseline_mean,
          baseline_std: row.baseline_std,
          z,
          reason: `15m vol ${vol15.toFixed(5)} is ${(z || 0).toFixed(1)} sigma above 24h baseline ${(row.baseline_mean || 0).toFixed(5)} (Escalated Elevated -> High)`,
          update: true,
          replay: false,
          first_time: ep.start,
          escalated: true,
        };
      }

      const inactive = z === null || z < this.thresholds.exit_z || vol15 < cfgFloor;
      if (inactive) {
        state.belowCount++;
        if (state.belowCount >= this.thresholds.exit_confirm_minutes) {
          state.currentEpisode = null;
          state.belowCount = 0;
          state.cooldownUntil = t + this.thresholds.cooldown_minutes * 60000;
        }
      } else {
        state.belowCount = 0;
      }
    }

    if (alert) {
      this.messageCounts.alerts++;
      this.lastMsgTimes.alerts = Date.now();
      const idx = this.liveState.alerts.findIndex((a) => a.id === alert!.id);
      if (idx !== -1) {
        this.liveState.alerts[idx] = alert;
      } else {
        this.liveState.alerts.unshift(alert);
        if (this.liveState.alerts.length > 200) this.liveState.alerts.pop();
      }
    }
  }

  public getLiveState(): LiveStateSnapshot {
    return this.liveState;
  }

  public getPipelineHealth(): PipelineHealth {
    const now = Date.now();
    const ageSec = (t: number | null) => (t ? Number(((now - t) / 1000).toFixed(1)) : null);
    const avgLat =
      this.latencies.length > 0
        ? Math.round(this.latencies.reduce((a, b) => a + b, 0) / this.latencies.length)
        : 42;
    return {
      kafka_ok: this.cacheReady || this.wsConnected,
      last_error: null,
      topics: {
        ticks: { messages: this.messageCounts.ticks, last_message_age_s: ageSec(this.lastMsgTimes.ticks) },
        vol: { messages: this.messageCounts.vol, last_message_age_s: ageSec(this.lastMsgTimes.vol) },
        alerts: { messages: this.messageCounts.alerts, last_message_age_s: ageSec(this.lastMsgTimes.alerts) },
      },
      avg_latency_ms: avgLat,
      processor_stale: this.lastMsgTimes.vol !== null && (now - this.lastMsgTimes.vol) / 1000 > 150,
      ws_clients: this.wsConnected ? 1 : 0,
    };
  }

  public getThresholds(): DetectorThresholds {
    return { ...this.thresholds };
  }

  public updateThresholds(
    partial: Partial<Pick<DetectorThresholds, 'elevated_z' | 'high_z' | 'exit_z' | 'cooldown_minutes'>>,
    source: 'agent_feedback' | 'manual' = 'manual'
  ): DetectorThresholds {
    const elevated = typeof partial.elevated_z === 'number' ? Math.min(10, Math.max(1.5, partial.elevated_z)) : this.thresholds.elevated_z;
    const high = typeof partial.high_z === 'number' ? Math.min(15, Math.max(elevated + 0.5, partial.high_z)) : this.thresholds.high_z;
    const exit = typeof partial.exit_z === 'number' ? Math.min(elevated - 0.2, Math.max(0.5, partial.exit_z)) : this.thresholds.exit_z;
    const cooldown = typeof partial.cooldown_minutes === 'number' ? Math.min(180, Math.max(1, partial.cooldown_minutes)) : this.thresholds.cooldown_minutes;

    this.thresholds = {
      ...this.thresholds,
      elevated_z: Number(elevated.toFixed(2)),
      high_z: Number(high.toFixed(2)),
      exit_z: Number(exit.toFixed(2)),
      cooldown_minutes: Math.round(cooldown),
      source,
      updated_at: new Date().toISOString(),
    };
    this.scheduleDiskPersist();
    return this.getThresholds();
  }

  public getCacheStatus(): CacheStatusSnapshot {
    const symbolSummaries = {} as Record<CoinSymbol, CacheSymbolStatus>;
    for (const sym of SYMBOLS) {
      const state = this.states[sym];
      const candles = state.candles;
      const firstTime = candles.length > 0 ? Math.floor(candles[0].open_time / 1000) : null;
      const lastTime = candles.length > 0 ? Math.floor(candles[candles.length - 1].open_time / 1000) : null;
      const coverageHours =
        firstTime !== null && lastTime !== null ? Number(((lastTime - firstTime) / 3600).toFixed(1)) : 0;
      const vols = [...state.history15mVol].sort((a, b) => a - b);
      const avgVolBp =
        vols.length > 0 ? Number(((vols.reduce((a, b) => a + b, 0) / vols.length) * 10000).toFixed(2)) : 0;
      const p95VolBp =
        vols.length > 0 ? Number(((vols[Math.floor(vols.length * 0.95)] || 0) * 10000).toFixed(2)) : 0;
      const maxZ = state.recentVolRows.reduce((m, r) => Math.max(m, r.z ?? 0), 0);
      const liveSym = this.liveState.symbols[sym];

      symbolSummaries[sym] = {
        symbol: sym,
        candle_count: candles.length,
        target_candles: MAX_CANDLES,
        coverage_hours: coverageHours,
        coverage_days: Number((coverageHours / 24).toFixed(2)),
        first_time: firstTime,
        last_time: lastTime,
        latest_close: liveSym?.price ?? (candles[candles.length - 1]?.close ?? null),
        latest_vol_15m_bp:
          liveSym?.vol?.vol_15m !== null && liveSym?.vol?.vol_15m !== undefined
            ? Number((liveSym.vol.vol_15m * 10000).toFixed(2))
            : null,
        latest_z: liveSym?.vol?.z ?? null,
        avg_vol_15m_bp: avgVolBp,
        p95_vol_15m_bp: p95VolBp,
        max_z: Number(maxZ.toFixed(2)),
      };
    }

    return {
      window_days: CACHE_DAYS,
      max_candles_per_symbol: MAX_CANDLES,
      cache_ready: this.cacheReady,
      warming_up: this.warmingUp,
      ws_connected: this.wsConnected,
      ws_endpoint: WS_ENDPOINTS[this.wsUrlIdx % WS_ENDPOINTS.length],
      last_persisted_at: this.lastPersistedAt,
      cache_file_bytes: this.cacheFileBytes,
      thresholds: this.getThresholds(),
      symbols: symbolSummaries,
    };
  }

  public getCachedSeries(symbol: CoinSymbol, bucket = '1h', days = 7): HistorySeriesResponse {
    const state = this.states[symbol];
    const cutoffMs = Date.now() - Math.min(CACHE_DAYS, Math.max(1, days)) * 24 * 60 * 60 * 1000;
    const candles = state.candles.filter((c) => c.open_time >= cutoffMs);

    const bucketMinutesMap: Record<string, number> = {
      '1m': 1,
      '5m': 5,
      '15m': 15,
      '1h': 60,
      '4h': 240,
      '1d': 1440,
    };
    const stepMins = bucketMinutesMap[bucket] || 60;
    const stepMs = stepMins * 60_000;

    const groups = new Map<number, CachedCandle[]>();
    for (const c of candles) {
      const bucketTs = Math.floor(c.open_time / stepMs) * stepMs;
      const arr = groups.get(bucketTs);
      if (arr) arr.push(c);
      else groups.set(bucketTs, [c]);
    }

    const data: SeriesPoint[] = [];
    const sortedKeys = Array.from(groups.keys()).sort((a, b) => a - b);

    for (const key of sortedKeys) {
      const grp = groups.get(key)!;
      if (grp.length === 0) continue;
      const open = grp[0].open;
      const close = grp[grp.length - 1].close;
      let high = -Infinity;
      let low = Infinity;
      let volume = 0;
      const rets: number[] = [];

      for (let i = 0; i < grp.length; i++) {
        const c = grp[i];
        if (c.high > high) high = c.high;
        if (c.low < low) low = c.low;
        volume += c.volume * c.close;
        if (i > 0 && grp[i - 1].close > 0 && c.close > 0) {
          rets.push(Math.log(c.close / grp[i - 1].close));
        }
      }

      let vol1m: number | null = null;
      if (rets.length >= 2) {
        const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
        const variance =
          rets.reduce((acc, r) => acc + Math.pow(r - mean, 2), 0) / Math.max(1, rets.length - 1);
        vol1m = Math.sqrt(variance);
      } else if (open > 0 && close > 0) {
        vol1m = Math.abs(Math.log(close / open));
      }

      data.push({
        t: Math.floor(key / 1000),
        open,
        high,
        low,
        close,
        volume,
        n: grp.length,
        vol_1m: vol1m,
        vol_ann: vol1m !== null ? vol1m * ANN_FACTOR : null,
      });
    }

    return {
      symbol,
      bucket,
      truncated: false,
      data,
    };
  }

  public getCachedDistribution(symbol: CoinSymbol, bins = 40): HistoryDistributionResponse {
    const state = this.states[symbol];
    const hourlyVols: number[] = [];
    const candles = state.candles;

    for (let i = 60; i < candles.length; i += 60) {
      const slice = candles.slice(i - 60, i);
      const v = this.calcRealizedVolFromSlice(slice);
      if (v !== null && v > 0) hourlyVols.push(v);
    }

    if (hourlyVols.length < 5) {
      const fallback = this.states[symbol].history15mVol.filter((v) => v > 0);
      hourlyVols.push(...(fallback.length ? fallback : [0.0003, 0.0005, 0.0008, 0.0012]));
    }

    const sorted = [...hourlyVols].sort((a, b) => a - b);
    const minVal = sorted[0];
    const maxVal = Math.max(minVal * 1.1, sorted[sorted.length - 1]);
    const binEdges: number[] = [];
    const counts = new Array(bins).fill(0);

    const logMin = Math.log(Math.max(1e-6, minVal));
    const logMax = Math.log(Math.max(1e-5, maxVal));
    const step = (logMax - logMin) / bins;

    for (let i = 0; i <= bins; i++) {
      binEdges.push(Math.exp(logMin + i * step));
    }

    for (const v of sorted) {
      const idx = Math.min(bins - 1, Math.max(0, Math.floor((Math.log(Math.max(1e-6, v)) - logMin) / step)));
      counts[idx]++;
    }

    const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
    const nowVol = this.liveState.symbols[symbol]?.vol?.vol_1h ?? sorted[sorted.length - 1];
    const rank = sorted.filter((v) => v <= nowVol).length;

    return {
      symbol,
      bin_edges: binEdges,
      counts,
      quantiles: {
        '0.5': q(0.5),
        '0.9': q(0.9),
        '0.99': q(0.99),
      },
      now: nowVol,
      now_percentile: Number(((rank / sorted.length) * 100).toFixed(1)),
    };
  }

  public getCachedCorrelation(hours = 168): CompareCorrelationResponse {
    const seriesBySymbol: Record<string, Map<number, number>> = {};
    const stepMs = 60 * 60_000;
    const cutoff = Date.now() - hours * 60 * 60_000;

    for (const sym of SYMBOLS) {
      const map = new Map<number, number>();
      const candles = this.states[sym].candles.filter((c) => c.open_time >= cutoff);
      let prevBucketClose: number | null = null;
      let lastBucket = -1;
      for (const c of candles) {
        const b = Math.floor(c.open_time / stepMs);
        if (b !== lastBucket && prevBucketClose !== null && prevBucketClose > 0 && c.close > 0) {
          map.set(b, Math.log(c.close / prevBucketClose));
        }
        prevBucketClose = c.close;
        lastBucket = b;
      }
      seriesBySymbol[sym] = map;
    }

    const commonKeys = Array.from(seriesBySymbol.BTCUSDT.keys()).filter(
      (k) => seriesBySymbol.ETHUSDT.has(k) && seriesBySymbol.SOLUSDT.has(k)
    );

    const pearson = (a: number[], b: number[]): number => {
      if (a.length < 3) return 0;
      const ma = a.reduce((x, y) => x + y, 0) / a.length;
      const mb = b.reduce((x, y) => x + y, 0) / b.length;
      let num = 0;
      let da = 0;
      let db = 0;
      for (let i = 0; i < a.length; i++) {
        const xa = a[i] - ma;
        const yb = b[i] - mb;
        num += xa * yb;
        da += xa * xa;
        db += yb * yb;
      }
      return da > 0 && db > 0 ? Number((num / Math.sqrt(da * db)).toFixed(3)) : 0;
    };

    const vectors = SYMBOLS.map((sym) => commonKeys.map((k) => seriesBySymbol[sym].get(k)!));
    const matrix = SYMBOLS.map((_, i) => SYMBOLS.map((__, j) => (i === j ? 1 : pearson(vectors[i], vectors[j]))));

    return {
      bucket: '1h',
      n: commonKeys.length,
      symbols: SYMBOLS,
      matrix,
    };
  }

  // Tool helper methods for LangGraph Specialist Agents
  public getAnomalyStatsForAgent(symbol: CoinSymbol) {
    const state = this.states[symbol];
    const live = this.liveState.symbols[symbol];
    const vol = live?.vol;
    const candles = state.candles;
    const history = state.history15mVol;
    const sorted = [...history].sort((a, b) => a - b);
    const current15m = vol?.vol_15m ?? (sorted[sorted.length - 1] || 0);
    const pctRank =
      sorted.length > 0
        ? Number(((sorted.filter((v) => v <= current15m).length / sorted.length) * 100).toFixed(1))
        : 50;

    const recentSpikes = this.liveState.alerts
      .filter((a) => a.symbol === symbol)
      .slice(0, 5)
      .map((a) => ({
        time: a.time,
        tier: a.tier,
        z: a.z,
        vol_15m_bp: Number((a.vol_15m * 10000).toFixed(2)),
      }));

    return {
      symbol,
      cached_candles_count: candles.length,
      cache_window_days: CACHE_DAYS,
      current_price: live?.price ?? candles[candles.length - 1]?.close ?? null,
      vol_5m_bp: vol?.vol_5m ? Number((vol.vol_5m * 10000).toFixed(2)) : null,
      vol_15m_bp: vol?.vol_15m ? Number((vol.vol_15m * 10000).toFixed(2)) : null,
      vol_1h_bp: vol?.vol_1h ? Number((vol.vol_1h * 10000).toFixed(2)) : null,
      ewma_bp: vol?.ewma ? Number((vol.ewma * 10000).toFixed(2)) : null,
      parkinson_bp: vol?.parkinson ? Number((vol.parkinson * 10000).toFixed(2)) : null,
      baseline_mean_bp: vol?.baseline_mean ? Number((vol.baseline_mean * 10000).toFixed(2)) : null,
      baseline_std_bp: vol?.baseline_std ? Number((vol.baseline_std * 10000).toFixed(2)) : null,
      z_score: vol?.z ?? 0,
      tier: vol?.tier ?? 'Normal',
      percentile_24h: pctRank,
      p95_24h_bp: sorted.length ? Number(((sorted[Math.floor(sorted.length * 0.95)] || 0) * 10000).toFixed(2)) : null,
      p99_24h_bp: sorted.length ? Number(((sorted[Math.floor(sorted.length * 0.99)] || 0) * 10000).toFixed(2)) : null,
      active_thresholds: this.thresholds,
      recent_alerts: recentSpikes,
    };
  }

  public getMarketContextForAgent(symbol: CoinSymbol) {
    const candles = this.states[symbol].candles;
    const latest = candles[candles.length - 1];
    const priceAtOffset = (mins: number) => {
      const idx = Math.max(0, candles.length - 1 - mins);
      return candles[idx]?.close ?? null;
    };
    const pctChange = (mins: number) => {
      const prev = priceAtOffset(mins);
      if (!latest || !prev || prev <= 0) return null;
      return Number((((latest.close - prev) / prev) * 100).toFixed(2));
    };

    const last15 = candles.slice(-15);
    const high15 = last15.length ? Math.max(...last15.map((c) => c.high)) : null;
    const low15 = last15.length ? Math.min(...last15.map((c) => c.low)) : null;
    const range15Pct =
      high15 && low15 && low15 > 0 ? Number((((high15 - low15) / low15) * 100).toFixed(3)) : null;

    const last1hVol = candles.slice(-60).reduce((acc, c) => acc + c.volume * c.close, 0);
    const prev24hAvgHourlyVol =
      candles.slice(-1500, -60).reduce((acc, c) => acc + c.volume * c.close, 0) / 24;
    const volumeRatio1hVs24h =
      prev24hAvgHourlyVol > 0 ? Number((last1hVol / prev24hAvgHourlyVol).toFixed(2)) : 1;

    const corr = this.getCachedCorrelation(168);
    const peerSnapshots = SYMBOLS.map((s) => ({
      symbol: s,
      price: this.liveState.symbols[s]?.price ?? null,
      z_score: this.liveState.symbols[s]?.vol?.z ?? null,
      tier: this.liveState.symbols[s]?.vol?.tier ?? 'Normal',
    }));

    return {
      symbol,
      latest_price: latest?.close ?? null,
      return_15m_pct: pctChange(15),
      return_1h_pct: pctChange(60),
      return_4h_pct: pctChange(240),
      return_24h_pct: pctChange(1440),
      return_7d_pct: pctChange(10080),
      intraday_15m_range_pct: range15Pct,
      notional_volume_1h_usd: Math.round(last1hVol),
      volume_ratio_1h_vs_24h_avg: volumeRatio1hVs24h,
      correlation_7d_1h_buckets: corr,
      cross_asset_live_peers: peerSnapshots,
    };
  }
}

export const binanceCache = new ServerBinanceCache();
