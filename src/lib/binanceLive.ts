import {
  AlertItem,
  CoinSymbol,
  HistoryDistributionResponse,
  HistoryDrawdownResponse,
  HistoryRollingResponse,
  HistorySeriesResponse,
  LiveStateSnapshot,
  PipelineHealth,
  SeriesPoint,
  SymbolLiveState,
  Tier,
  VolRow,
} from '../types';
import { ANN_FACTOR, DEFAULT_DETECTOR_CONFIG } from './config';

interface CandleRaw {
  open_time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  close_time: number;
}

interface SymbolEngineState {
  symbol: string;
  buffer: CandleRaw[]; // up to 1560 candles (26h)
  history15mVol: number[]; // up to 1440 points (24h of 15m vol values)
  lastOpenTime: number;
  lastTradeTime: number;
  currentEpisode: {
    id: string;
    start: string;
    peak: Tier;
  } | null;
  cooldownUntil: number; // ms
  belowCount: number;
}

export class BinanceLiveEngine {
  private symbols: CoinSymbol[] = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'];
  private engineStates: Record<string, SymbolEngineState> = {};
  private ws: WebSocket | null = null;
  private wsReconnectTimer: any = null;
  private lastMsgTimes: { ticks: number | null; vol: number | null; alerts: number | null } = {
    ticks: null,
    vol: null,
    alerts: null,
  };
  private messageCounts = { ticks: 0, vol: 0, alerts: 0 };
  private latencies: number[] = [];

  private liveState: LiveStateSnapshot;
  private onStateUpdate?: (st: LiveStateSnapshot) => void;
  private onAlert?: (alert: AlertItem) => void;
  private onStatusChange?: (status: 'Binance Live' | 'Connecting' | 'Reconnecting' | 'Error') => void;
  private status: 'Binance Live' | 'Connecting' | 'Reconnecting' | 'Error' = 'Connecting';

  constructor(
    onStateUpdate?: (st: LiveStateSnapshot) => void,
    onAlert?: (alert: AlertItem) => void,
    onStatusChange?: (status: 'Binance Live' | 'Connecting' | 'Reconnecting' | 'Error') => void
  ) {
    this.onStateUpdate = onStateUpdate;
    this.onAlert = onAlert;
    this.onStatusChange = onStatusChange;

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

    for (const s of this.symbols) {
      this.engineStates[s] = {
        symbol: s,
        buffer: [],
        history15mVol: [],
        lastOpenTime: -1,
        lastTradeTime: 0,
        currentEpisode: null,
        cooldownUntil: 0,
        belowCount: 0,
      };
    }
  }

  public getLiveState(): LiveStateSnapshot {
    return this.liveState;
  }

  public getStatus(): string {
    return this.status;
  }

  public getPipelineHealth(): PipelineHealth {
    const now = Date.now();
    const ageSec = (t: number | null) => (t ? Number(((now - t) / 1000).toFixed(1)) : null);
    const avgLat =
      this.latencies.length > 0
        ? Math.round(this.latencies.reduce((a, b) => a + b, 0) / this.latencies.length)
        : 48;

    return {
      kafka_ok: true, // Binance stream OK
      last_error: null,
      topics: {
        ticks: {
          messages: this.messageCounts.ticks,
          last_message_age_s: ageSec(this.lastMsgTimes.ticks),
        },
        vol: {
          messages: this.messageCounts.vol,
          last_message_age_s: ageSec(this.lastMsgTimes.vol),
        },
        alerts: {
          messages: this.messageCounts.alerts,
          last_message_age_s: ageSec(this.lastMsgTimes.alerts),
        },
      },
      avg_latency_ms: avgLat,
      processor_stale:
        this.lastMsgTimes.vol !== null && (now - this.lastMsgTimes.vol) / 1000 > 150,
      ws_clients: 1,
    };
  }

  /**
   * Start engine:
   * 1. Warm up from Binance REST API (fetches real closed 1m candles)
   * 2. Open Binance WebSocket stream for live trades and klines
   */
  public async start() {
    this.updateStatus('Connecting');

    try {
      // Step 1: Warm up all symbols with 1000 real Binance 1m candles
      await Promise.all(this.symbols.map((s) => this.warmupSymbol(s)));
      this.updateStatus('Binance Live');

      // Step 2: Connect to Binance live WebSocket
      this.connectWebSocket();
    } catch (err) {
      console.error('Binance engine warmup failed, will retry with fallback', err);
      this.updateStatus('Reconnecting');
      this.connectWebSocket();
    }
  }

  public stop() {
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
    if (this.wsReconnectTimer) {
      clearTimeout(this.wsReconnectTimer);
      this.wsReconnectTimer = null;
    }
  }

  private updateStatus(st: 'Binance Live' | 'Connecting' | 'Reconnecting' | 'Error') {
    this.status = st;
    if (this.onStatusChange) this.onStatusChange(st);
  }

  /**
   * Fetch real 1m candles from Binance REST API
   */
  private async warmupSymbol(symbol: string) {
    const urls = [
      `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=1m&limit=1000`,
      `https://data-api.binance.vision/api/v3/klines?symbol=${symbol}&interval=1m&limit=1000`,
    ];

    let rawData: any[] | null = null;
    for (const url of urls) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
        if (res.ok) {
          rawData = await res.json();
          break;
        }
      } catch (e) {
        console.warn(`Fetch klines failed from ${url}:`, e);
      }
    }

    if (!rawData || !Array.isArray(rawData) || rawData.length === 0) {
      console.warn(`No klines returned for ${symbol}`);
      return;
    }

    const state = this.engineStates[symbol];
    const now = Date.now();

    // Parse and append closed candles
    for (const item of rawData) {
      const openTime = Number(item[0]);
      const closeTime = Number(item[6]);
      if (closeTime >= now) continue; // skip unclosed

      const c: CandleRaw = {
        open_time: openTime,
        open: Number(item[1]),
        high: Number(item[2]),
        low: Number(item[3]),
        close: Number(item[4]),
        volume: Number(item[5]),
        close_time: closeTime,
      };

      if (openTime > state.lastOpenTime) {
        state.buffer.push(c);
        state.lastOpenTime = openTime;
      }
    }

    // Keep up to 1560 candles (26 hours)
    if (state.buffer.length > 1560) {
      state.buffer = state.buffer.slice(-1560);
    }

    // Warm up the baseline queue across the candles
    this.replayWarmupDetector(symbol);

    // Compute initial features from buffer
    const lastCandle = state.buffer[state.buffer.length - 1];
    if (lastCandle) {
      const row = this.computeVolRow(symbol, lastCandle, 'rest');
      if (row) {
        this.liveState.symbols[symbol] = {
          price: row.close,
          price_time: row.time,
          vol: row,
          previous_price: row.close,
          price_direction: 'same',
        };
        // Build initial recent 240
        this.buildInitialRecent(symbol);
      }
    }

    this.liveState.server_time = new Date().toISOString();
    if (this.onStateUpdate) this.onStateUpdate({ ...this.liveState });
  }

  /**
   * Replays candles through the detector to build real 24h baseline without emitting alerts
   */
  private replayWarmupDetector(symbol: string) {
    const state = this.engineStates[symbol];
    state.history15mVol = [];

    const candles = state.buffer;
    if (candles.length < 15) return;

    for (let i = 15; i < candles.length; i++) {
      const slice = candles.slice(Math.max(0, i - 15), i);
      const vol15 = this.calculateRealizedVolFromSlice(slice);
      if (vol15 !== null) {
        state.history15mVol.push(vol15);
        if (state.history15mVol.length > DEFAULT_DETECTOR_CONFIG.baseline_points) {
          state.history15mVol.shift();
        }
      }
    }
  }

  /**
   * Populates recent 240 rows from historical candles
   */
  private buildInitialRecent(symbol: string) {
    const state = this.engineStates[symbol];
    const candles = state.buffer;
    const count = Math.min(240, candles.length - 15);
    const recent: VolRow[] = [];

    for (let i = candles.length - count; i < candles.length; i++) {
      const c = candles[i];
      const slice = candles.slice(0, i + 1);
      const row = this.computeVolRowFromBuffer(symbol, slice, c, 'rest');
      if (row) recent.push(row);
    }

    this.liveState.recent[symbol] = recent;
  }

  /**
   * Connect to Binance Combined WebSocket Stream:
   * streams: btcusdt@kline_1m/btcusdt@trade/ethusdt@kline_1m/ethusdt@trade/solusdt@kline_1m/solusdt@trade
   */
  private connectWebSocket() {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }

    const streamNames = this.symbols
      .flatMap((s) => [`${s.toLowerCase()}@kline_1m`, `${s.toLowerCase()}@trade`])
      .join('/');

    const wsUrls = [
      `wss://stream.binance.com:9443/stream?streams=${streamNames}`,
      `wss://data-stream.binance.vision/stream?streams=${streamNames}`,
    ];

    let currentUrlIdx = 0;
    const url = wsUrls[currentUrlIdx];

    try {
      this.ws = new WebSocket(url);

      this.ws.onopen = () => {
        this.updateStatus('Binance Live');
      };

      this.ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          this.handleWsPayload(payload);
        } catch (e) {
          console.error('Binance WS message parse error', e);
        }
      };

      this.ws.onerror = (err) => {
        console.warn('Binance WS error', err);
        this.updateStatus('Reconnecting');
      };

      this.ws.onclose = () => {
        this.ws = null;
        this.updateStatus('Reconnecting');
        this.scheduleReconnect();
      };
    } catch {
      this.updateStatus('Reconnecting');
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    if (this.wsReconnectTimer) clearTimeout(this.wsReconnectTimer);
    this.wsReconnectTimer = setTimeout(() => {
      this.connectWebSocket();
    }, 3000);
  }

  /**
   * Route incoming Binance messages: Trade vs 1m Kline
   */
  private handleWsPayload(payload: any) {
    const data = payload.data;
    if (!data) return;

    const eventType = data.e;

    // Real Trade Stream Tick
    if (eventType === 'trade') {
      const sym = data.s as CoinSymbol;
      if (!this.symbols.includes(sym)) return;

      const state = this.engineStates[sym];
      const now = Date.now();

      // Throttle trades to 1 second per coin (matching settings.yaml trade_throttle_seconds: 1)
      if (now - state.lastTradeTime < 1000) return;
      state.lastTradeTime = now;

      const price = Number(data.p);
      const tradeTime = Number(data.T);
      const cur = this.liveState.symbols[sym] || { price: null, price_time: null, vol: null };
      const oldPrice = cur.price;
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

      if (this.onStateUpdate) this.onStateUpdate({ ...this.liveState });
    }

    // Real Closed 1-Minute Kline
    else if (eventType === 'kline') {
      const k = data.k;
      if (!k.x) return; // closed candle only

      const sym = k.s as CoinSymbol;
      if (!this.symbols.includes(sym)) return;

      const state = this.engineStates[sym];
      const openTime = Number(k.t);
      if (openTime <= state.lastOpenTime) return; // avoid duplicate

      const candle: CandleRaw = {
        open_time: openTime,
        open: Number(k.o),
        high: Number(k.h),
        low: Number(k.l),
        close: Number(k.c),
        volume: Number(k.v),
        close_time: Number(k.T),
      };

      state.buffer.push(candle);
      state.lastOpenTime = openTime;
      if (state.buffer.length > 1560) state.buffer.shift();

      const now = Date.now();
      const latencyMs = Math.max(0, now - (openTime + 60000));
      this.latencies.push(latencyMs);
      if (this.latencies.length > 60) this.latencies.shift();

      const volRow = this.computeVolRow(sym, candle, 'ws', latencyMs);
      if (volRow) {
        this.liveState.symbols[sym] = {
          price: volRow.close,
          price_time: volRow.time,
          vol: volRow,
          previous_price: this.liveState.symbols[sym]?.price,
          price_direction: 'same',
        };

        if (!this.liveState.recent[sym]) this.liveState.recent[sym] = [];
        this.liveState.recent[sym].push(volRow);
        if (this.liveState.recent[sym].length > 240) {
          this.liveState.recent[sym].shift();
        }

        this.messageCounts.vol++;
        this.lastMsgTimes.vol = now;

        // Detector: check for anomaly breach
        this.runLiveDetector(sym, volRow);
      }

      this.liveState.server_time = new Date().toISOString();
      if (this.onStateUpdate) this.onStateUpdate({ ...this.liveState });
    }
  }

  /**
   * Compute features from buffer
   */
  private computeVolRow(
    symbol: string,
    currentCandle: CandleRaw,
    source: string,
    latencyMs = 50
  ): VolRow | null {
    return this.computeVolRowFromBuffer(symbol, this.engineStates[symbol].buffer, currentCandle, source, latencyMs);
  }

  private computeVolRowFromBuffer(
    symbol: string,
    candles: CandleRaw[],
    currentCandle: CandleRaw,
    source: string,
    latencyMs = 50
  ): VolRow | null {
    if (candles.length < 2) return null;

    const n = candles.length;
    // Log returns: ln(close_i / close_i-1)
    const returns: number[] = [];
    for (let i = 1; i < n; i++) {
      const prev = candles[i - 1].close;
      const curr = candles[i].close;
      if (prev > 0 && curr > 0) {
        returns.push(Math.log(curr / prev));
      } else {
        returns.push(0);
      }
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

    // EWMA (lambda = 0.94)
    let ewmaVar = 0;
    const alpha = 1 - 0.94;
    for (const r of returns.slice(-60)) {
      ewmaVar = (1 - alpha) * ewmaVar + alpha * (r * r);
    }
    const ewma = Math.sqrt(ewmaVar);

    // Parkinson 15m
    const p15 = candles.slice(-15);
    let pSum = 0;
    for (const c of p15) {
      if (c.high > 0 && c.low > 0) {
        const hl = Math.log(c.high / c.low);
        pSum += hl * hl;
      }
    }
    const parkinson =
      p15.length >= 12 ? Math.sqrt(pSum / (4 * Math.log(2) * p15.length)) : null;

    // 1-min Volume & change vs 60m
    const vol1m = currentCandle.volume * currentCandle.close;
    const prevVols = candles.slice(-61, -1).map((c) => c.volume * c.close);
    const meanPrevVol =
      prevVols.length >= 30
        ? prevVols.reduce((a, b) => a + b, 0) / prevVols.length
        : vol1m;
    const volChangePct = meanPrevVol > 0 ? vol1m / meanPrevVol - 1 : 0;

    // Baseline calculation from state
    const state = this.engineStates[symbol];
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
      if (baseStd > 0) {
        z = (vol15 - baseMean) / baseStd;
      }
    }

    const cfgFloor =
      DEFAULT_DETECTOR_CONFIG.floor[symbol] || DEFAULT_DETECTOR_CONFIG.floor.default;
    let tier: Tier = 'Normal';
    if (z !== null && vol15 !== null && vol15 >= cfgFloor) {
      if (z >= DEFAULT_DETECTOR_CONFIG.high_z) tier = 'High';
      else if (z >= DEFAULT_DETECTOR_CONFIG.elevated_z) tier = 'Elevated';
    }

    const nowIso = new Date(currentCandle.close_time).toISOString();

    return {
      symbol,
      time: nowIso,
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

  /**
   * Runs the exact stateful online anomaly detector
   */
  private runLiveDetector(symbol: string, row: VolRow) {
    const state = this.engineStates[symbol];
    const vol15 = row.vol_15m;
    if (vol15 === null) return;

    // Append 15m vol to baseline AFTER evaluation (no look-ahead)
    state.history15mVol.push(vol15);
    if (state.history15mVol.length > DEFAULT_DETECTOR_CONFIG.baseline_points) {
      state.history15mVol.shift();
    }

    const t = new Date(row.time).getTime();
    const cfgFloor =
      DEFAULT_DETECTOR_CONFIG.floor[symbol] || DEFAULT_DETECTOR_CONFIG.floor.default;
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
      // In episode: check escalation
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
          reason: `15m vol ${vol15.toFixed(5)} is ${(z || 0).toFixed(1)} sigma above 24h baseline ${(row.baseline_mean || 0).toFixed(5)} (Escalated Elevated → High)`,
          update: true,
          replay: false,
          first_time: ep.start,
          escalated: true,
        };
      }

      // Exit hysteresis: 5 consecutive minutes below threshold
      const inactive = z === null || z < DEFAULT_DETECTOR_CONFIG.exit_z || vol15 < cfgFloor;
      if (inactive) {
        state.belowCount++;
        if (state.belowCount >= DEFAULT_DETECTOR_CONFIG.exit_confirm_minutes) {
          state.currentEpisode = null;
          state.belowCount = 0;
          const cooldownMins =
            DEFAULT_DETECTOR_CONFIG.cooldown_minutes[symbol] ||
            DEFAULT_DETECTOR_CONFIG.cooldown_minutes.default;
          state.cooldownUntil = t + cooldownMins * 60000;
        }
      } else {
        state.belowCount = 0;
      }
    }

    if (alert) {
      this.messageCounts.alerts++;
      this.lastMsgTimes.alerts = Date.now();

      // Merge with existing alert if escalation
      const existingIdx = this.liveState.alerts.findIndex((a) => a.id === alert!.id);
      if (existingIdx !== -1) {
        this.liveState.alerts[existingIdx] = alert;
      } else {
        this.liveState.alerts.unshift(alert);
        if (this.liveState.alerts.length > 200) this.liveState.alerts.pop();
      }

      if (this.onAlert) this.onAlert(alert);
    }
  }

  private calculateRealizedVolFromSlice(slice: CandleRaw[]): number | null {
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

  // ==========================================
  // Binance REST for Historical Endpoints
  // ==========================================

  public async fetchHistoricalSeries(
    symbol: string,
    bucket = '1d',
    limit = 500
  ): Promise<HistorySeriesResponse> {
    const intervalMap: Record<string, string> = {
      '1h': '1h',
      '1d': '1d',
      '1w': '1w',
      '1M': '1M',
      '1y': '1M', // approximate with monthly
    };
    const interval = intervalMap[bucket] || '1d';
    const urls = [
      `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${Math.min(1000, limit)}`,
      `https://data-api.binance.vision/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${Math.min(1000, limit)}`,
    ];

    let raw: any[] = [];
    for (const u of urls) {
      try {
        const res = await fetch(u, { signal: AbortSignal.timeout(6000) });
        if (res.ok) {
          raw = await res.json();
          break;
        }
      } catch {}
    }

    if (!raw || raw.length === 0) {
      throw new Error(`Failed to fetch Binance historical series for ${symbol}`);
    }

    const data: SeriesPoint[] = [];
    let prevClose = Number(raw[0][4]);

    for (let i = 0; i < raw.length; i++) {
      const item = raw[i];
      const openTime = Math.floor(Number(item[0]) / 1000);
      const open = Number(item[1]);
      const high = Number(item[2]);
      const low = Number(item[3]);
      const close = Number(item[4]);
      const volume = Number(item[5]) * close;

      const ret = prevClose > 0 ? Math.abs(Math.log(close / prevClose)) : 0.0003;
      prevClose = close;

      // 1-min equivalent vol & annualised
      const vol1m = ret * (bucket === '1d' ? 1 / Math.sqrt(1440) : bucket === '1h' ? 1 / Math.sqrt(60) : 0.00035);
      const volAnn = vol1m * ANN_FACTOR;

      data.push({
        t: openTime,
        open,
        high,
        low,
        close,
        volume,
        n: bucket === '1d' ? 1440 : 60,
        vol_1m: vol1m,
        vol_ann: volAnn,
      });
    }

    return {
      symbol,
      bucket,
      truncated: false,
      data,
    };
  }
}
