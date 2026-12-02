import {
  AgentTimelineEntry,
  AlertItem,
  AlertListResponse,
  CacheStatusSnapshot,
  CoinSymbol,
  CompareCorrelationResponse,
  CompareRollingResponse,
  ConnectionStatus,
  DataSourceMode,
  DetectorThresholds,
  HistoryDistributionResponse,
  HistoryDrawdownResponse,
  HistoryHeatmapResponse,
  HistoryIntradayResponse,
  HistoryRollingResponse,
  HistorySeriesResponse,
  HistoryYearlyResponse,
  InvestigationReportPayload,
  LiveStateSnapshot,
  PipelineHealth,
  QualityMeta,
  SymbolMeta,
  VolRow,
} from '../types';
import {
  DEMO_ALERTS,
  DEMO_PIPELINE_HEALTH,
  QUALITY_META,
  SYMBOLS_META,
  YEARLY_STATS,
  generateVolRow,
  getDemoCorrelation,
  getDemoDistribution,
  getDemoDrawdown,
  getDemoHeatmap,
  getDemoIntraday,
  getDemoRolling,
  getDemoRollingCorrelation,
  getDemoSeries,
  getInitialLiveState,
} from './demoData';
import { BinanceLiveEngine } from './binanceLive';

// Memory fallback for localStorage
const memoryStorage: Record<string, string> = {};

export function getStoredValue(key: string, fallback: string): string {
  try {
    const val = localStorage.getItem(key);
    return val !== null ? val : fallback;
  } catch {
    return memoryStorage[key] ?? fallback;
  }
}

export function setStoredValue(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    memoryStorage[key] = value;
  }
}

export const DEFAULT_BACKEND_URL = 'http://localhost:8000';

class ApiClient {
  private baseUrl: string = getStoredValue('cvm_backend_url', DEFAULT_BACKEND_URL);
  // Default to 'binance' mode so the app fetches real live data from Binance immediately!
  private mode: DataSourceMode = (getStoredValue('cvm_data_mode', 'binance') as DataSourceMode) || 'binance';

  // Live state cache
  private liveState: LiveStateSnapshot = getInitialLiveState();
  private pipelineHealth: PipelineHealth = { ...DEMO_PIPELINE_HEALTH };
  private listeners: Set<(state: LiveStateSnapshot) => void> = new Set();
  private alertListeners: Set<(alert: AlertItem) => void> = new Set();
  private statusListeners: Set<(status: ConnectionStatus) => void> = new Set();
  private healthListeners: Set<(health: PipelineHealth) => void> = new Set();

  private connectionStatus: ConnectionStatus = 'Binance Live';
  private binanceEngine: BinanceLiveEngine;

  // Real FastAPI backend state
  private ws: WebSocket | null = null;
  private wsReconnectTimeout: any = null;
  private wsReconnectDelay: number = 1000;
  private pollInterval: any = null;
  private demoInterval: any = null;

  constructor() {
    this.binanceEngine = new BinanceLiveEngine(
      (st) => {
        if (this.mode === 'binance') {
          this.liveState = st;
          this.notifyListeners();
        }
      },
      (alert) => {
        if (this.mode === 'binance') {
          this.alertListeners.forEach((fn) => fn(alert));
        }
      },
      (st) => {
        if (this.mode === 'binance') {
          this.updateStatus(st as ConnectionStatus);
        }
      }
    );

    this.initMode(this.mode);
  }

  public getMode(): DataSourceMode {
    return this.mode;
  }

  public setMode(mode: DataSourceMode) {
    this.mode = mode;
    setStoredValue('cvm_data_mode', mode);
    this.initMode(mode);
  }

  private initMode(mode: DataSourceMode) {
    this.stopAll();

    if (mode === 'binance') {
      this.updateStatus('Binance Live');
      this.hydrateFromServerCache();
      this.binanceEngine.start();
    } else if (mode === 'fastapi') {
      this.startRealStream();
    } else {
      this.startDemoStream();
      this.updateStatus('Demo');
    }
  }

  private async hydrateFromServerCache() {
    try {
      const res = await fetch('/api/cache/live', { signal: AbortSignal.timeout(4000) });
      if (res.ok) {
        const cached = (await res.json()) as LiveStateSnapshot;
        if (cached && cached.symbols) {
          this.liveState = cached;
          this.notifyListeners();
        }
      }
    } catch {
      // Server cache warming up or unreachable; BinanceLiveEngine handles direct connection
    }
  }

  private stopAll() {
    this.binanceEngine.stop();
    this.stopRealStream();
    this.stopDemoStream();
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  public setBaseUrl(url: string) {
    this.baseUrl = url.replace(/\/+$/, '');
    setStoredValue('cvm_backend_url', this.baseUrl);
    if (this.mode === 'fastapi') {
      this.reconnect();
    }
  }

  public isDemo(): boolean {
    return this.mode === 'demo';
  }

  public getConnectionStatus(): ConnectionStatus {
    return this.connectionStatus;
  }

  private updateStatus(status: ConnectionStatus) {
    if (this.connectionStatus !== status) {
      this.connectionStatus = status;
      this.statusListeners.forEach((fn) => fn(status));
    }
  }

  public subscribeLive(fn: (state: LiveStateSnapshot) => void): () => void {
    this.listeners.add(fn);
    fn(this.liveState);
    return () => this.listeners.delete(fn);
  }

  public subscribeAlerts(fn: (alert: AlertItem) => void): () => void {
    this.alertListeners.add(fn);
    return () => this.alertListeners.delete(fn);
  }

  public subscribeStatus(fn: (status: ConnectionStatus) => void): () => void {
    this.statusListeners.add(fn);
    fn(this.connectionStatus);
    return () => this.statusListeners.delete(fn);
  }

  public subscribeHealth(fn: (health: PipelineHealth) => void): () => void {
    this.healthListeners.add(fn);
    fn(this.pipelineHealth);
    return () => this.healthListeners.delete(fn);
  }

  // --- Real FastAPI Backend Network Calls ---
  private async fetchWithTimeout<T>(path: string, timeoutMs = 6000): Promise<T> {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${this.baseUrl}${path}`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      clearTimeout(id);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      }
      return (await res.json()) as T;
    } catch (err: any) {
      clearTimeout(id);
      throw err;
    }
  }

  public async checkHealth(): Promise<{ reachable: boolean; status?: string; error?: string }> {
    try {
      const data = await this.fetchWithTimeout<{ status: string; symbols: string[] }>('/health', 3500);
      return { reachable: true, status: data.status };
    } catch (err: any) {
      return { reachable: false, error: err.message || 'Connection failed' };
    }
  }

  // --- Demo Stream generator ---
  private startDemoStream() {
    if (this.demoInterval) return;
    let tickCounter = 0;
    this.demoInterval = setInterval(() => {
      tickCounter++;
      const symbols: CoinSymbol[] = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'];

      for (const s of symbols) {
        const cur = this.liveState.symbols[s];
        if (!cur || !cur.price) continue;
        const changePct = (Math.random() - 0.495) * (s === 'SOLUSDT' ? 0.0015 : 0.0008);
        const oldPrice = cur.price;
        const newPrice = Math.max(0.01, oldPrice * (1 + changePct));
        const dir = newPrice > oldPrice ? 'up' : newPrice < oldPrice ? 'down' : 'same';

        this.liveState.symbols[s] = {
          ...cur,
          previous_price: oldPrice,
          price: newPrice,
          price_direction: dir,
          price_time: new Date().toISOString(),
        };
      }

      if (tickCounter % 5 === 0) {
        const nowMs = Date.now();
        const isSpikeTime = tickCounter % 35 === 0;
        const spikeSymbol = isSpikeTime
          ? symbols[Math.floor(Math.random() * symbols.length)]
          : null;

        for (const s of symbols) {
          const price = this.liveState.symbols[s]?.price || 50000;
          const tierOverride = spikeSymbol === s ? 'High' : undefined;
          const volRow = generateVolRow(s, price, nowMs, tierOverride);

          this.liveState.symbols[s].vol = volRow;
          if (!this.liveState.recent[s]) this.liveState.recent[s] = [];
          this.liveState.recent[s].push(volRow);
          if (this.liveState.recent[s].length > 240) {
            this.liveState.recent[s].shift();
          }

          if (volRow.tier !== 'Normal') {
            const isEscalation = Math.random() > 0.6;
            const episodeStart = new Date(nowMs - 60000).toISOString();
            const alert: AlertItem = {
              id: `${s}_${episodeStart}`,
              symbol: s,
              time: volRow.time,
              episode_start: episodeStart,
              tier: volRow.tier,
              previous_tier: isEscalation ? 'Elevated' : null,
              vol_15m: volRow.vol_15m || 0.001,
              baseline_mean: volRow.baseline_mean,
              baseline_std: volRow.baseline_std,
              z: volRow.z,
              reason: `15m vol ${(volRow.vol_15m || 0.001).toFixed(5)} is ${(volRow.z || 3).toFixed(1)} sigma above 24h baseline ${(volRow.baseline_mean || 0.0004).toFixed(5)}`,
              update: isEscalation,
              replay: false,
              first_time: episodeStart,
              escalated: isEscalation,
            };
            this.handleIncomingAlert(alert);
          }
        }
      }

      this.pipelineHealth.topics.ticks.messages += 3;
      this.pipelineHealth.topics.ticks.last_message_age_s = 0.5;
      if (tickCounter % 5 === 0) {
        this.pipelineHealth.topics.vol.messages += 3;
        this.pipelineHealth.topics.vol.last_message_age_s = 1.0;
      }

      this.liveState.server_time = new Date().toISOString();
      this.notifyListeners();
    }, 1000);
  }

  private stopDemoStream() {
    if (this.demoInterval) {
      clearInterval(this.demoInterval);
      this.demoInterval = null;
    }
  }

  // --- Real Live FastAPI WebSocket ---
  private startRealStream() {
    this.stopRealStream();
    this.updateStatus('Reconnecting');

    const wsUrl = this.baseUrl
      .replace(/^http:\/\//, 'ws://')
      .replace(/^https:\/\//, 'wss://') + '/ws/live';

    try {
      this.ws = new WebSocket(wsUrl);

      this.ws.onopen = () => {
        this.updateStatus('Live');
        this.wsReconnectDelay = 1000;
        this.stopPolling();
      };

      this.ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          this.handleWsMessage(msg);
        } catch (e) {
          console.error('Failed to parse WS message', e);
        }
      };

      this.ws.onerror = (err) => {
        console.warn('WS error:', err);
      };

      this.ws.onclose = () => {
        this.ws = null;
        if (this.mode === 'fastapi') {
          this.updateStatus('Reconnecting');
          this.startPolling();
          this.scheduleWsReconnect();
        }
      };
    } catch {
      this.updateStatus('Reconnecting');
      this.startPolling();
      this.scheduleWsReconnect();
    }
  }

  private scheduleWsReconnect() {
    if (this.wsReconnectTimeout) clearTimeout(this.wsReconnectTimeout);
    this.wsReconnectTimeout = setTimeout(() => {
      if (this.mode === 'fastapi') {
        this.startRealStream();
      }
    }, this.wsReconnectDelay);
    this.wsReconnectDelay = Math.min(30000, this.wsReconnectDelay * 1.5);
  }

  private stopRealStream() {
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
    if (this.wsReconnectTimeout) {
      clearTimeout(this.wsReconnectTimeout);
      this.wsReconnectTimeout = null;
    }
    this.stopPolling();
  }

  private startPolling() {
    if (this.pollInterval) return;
    const poll = async () => {
      try {
        const state = await this.fetchWithTimeout<LiveStateSnapshot>('/live/state', 3000);
        this.liveState = state;
        this.notifyListeners();

        const health = await this.fetchWithTimeout<PipelineHealth>('/pipeline/health', 3000);
        this.pipelineHealth = health;
        this.healthListeners.forEach((fn) => fn(health));
      } catch {
        this.updateStatus('Offline');
      }
    };
    poll();
    this.pollInterval = setInterval(poll, 2000);
  }

  private stopPolling() {
    if (this.pollInterval) {
      clearInterval(this.pollInterval);
      this.pollInterval = null;
    }
  }

  public reconnect() {
    this.initMode(this.mode);
  }

  private handleWsMessage(msg: any) {
    if (msg.type === 'snapshot') {
      this.liveState = {
        server_time: msg.server_time,
        symbols: msg.symbols,
        recent: msg.recent,
        alerts: msg.alerts || [],
      };
      this.notifyListeners();
    } else if (msg.type === 'tick') {
      const s = msg.symbol;
      const cur = this.liveState.symbols[s] || { price: null, price_time: null, vol: null };
      const oldPrice = cur.price;
      const newPrice = msg.price;
      const dir = oldPrice !== null ? (newPrice > oldPrice ? 'up' : newPrice < oldPrice ? 'down' : 'same') : 'same';
      this.liveState.symbols[s] = {
        ...cur,
        previous_price: oldPrice,
        price: newPrice,
        price_direction: dir,
        price_time: msg.time,
      };
      this.notifyListeners();
    } else if (msg.type === 'vol') {
      const s = msg.symbol;
      if (!this.liveState.symbols[s]) {
        this.liveState.symbols[s] = { price: msg.close, price_time: msg.time, vol: msg };
      } else {
        this.liveState.symbols[s].vol = msg;
        if (msg.close !== null) {
          this.liveState.symbols[s].price = msg.close;
        }
      }
      if (!this.liveState.recent[s]) this.liveState.recent[s] = [];
      this.liveState.recent[s].push(msg);
      if (this.liveState.recent[s].length > 240) {
        this.liveState.recent[s].shift();
      }
      this.notifyListeners();
    } else if (msg.type === 'alert') {
      this.handleIncomingAlert(msg as AlertItem);
    } else if (msg.type === 'ping') {
      if (msg.health) {
        this.pipelineHealth = msg.health;
        this.healthListeners.forEach((fn) => fn(this.pipelineHealth));
      }
    }
  }

  private handleIncomingAlert(alert: AlertItem) {
    const existingIdx = this.liveState.alerts.findIndex((a) => a.id === alert.id);
    if (existingIdx !== -1) {
      const prev = this.liveState.alerts[existingIdx];
      alert.first_time = prev.first_time || prev.time;
      alert.escalated = true;
      this.liveState.alerts[existingIdx] = alert;
    } else {
      alert.first_time = alert.time;
      this.liveState.alerts.unshift(alert);
      if (this.liveState.alerts.length > 200) {
        this.liveState.alerts.pop();
      }
    }
    this.alertListeners.forEach((fn) => fn(alert));
    this.notifyListeners();
  }

  private notifyListeners() {
    this.listeners.forEach((fn) => fn(this.liveState));
  }

  // ==========================================
  // Public Endpoint Methods (Binance Live / FastAPI / Demo)
  // ==========================================

  public async getSymbols(): Promise<SymbolMeta[]> {
    if (this.mode === 'fastapi') {
      try {
        return await this.fetchWithTimeout<SymbolMeta[]>('/symbols');
      } catch {}
    }
    return [...SYMBOLS_META];
  }

  public async getQuality(): Promise<Record<string, QualityMeta>> {
    if (this.mode === 'fastapi') {
      try {
        return await this.fetchWithTimeout<Record<string, QualityMeta>>('/quality');
      } catch {}
    }
    return { ...QUALITY_META };
  }

  public async getSeries(
    symbol: string,
    bucket = '1d',
    from?: string,
    to?: string,
    maxPoints = 5000
  ): Promise<HistorySeriesResponse> {
    if (this.mode === 'binance') {
      if (['1m', '5m', '15m', '1h', '4h'].includes(bucket)) {
        try {
          const res = await fetch(
            `/api/cache/candles?symbol=${encodeURIComponent(symbol)}&bucket=${encodeURIComponent(bucket)}&days=7`,
            { signal: AbortSignal.timeout(4500) }
          );
          if (res.ok) {
            const cached = (await res.json()) as HistorySeriesResponse;
            if (cached?.data?.length > 0) return cached;
          }
        } catch {}
      }
      try {
        return await this.binanceEngine.fetchHistoricalSeries(symbol, bucket, maxPoints);
      } catch (err) {
        console.warn('Binance REST fetch failed, using fallback series:', err);
      }
    } else if (this.mode === 'fastapi') {
      try {
        const params = new URLSearchParams({ symbol, bucket, max_points: String(maxPoints) });
        if (from) params.set('from', from);
        if (to) params.set('to', to);
        return await this.fetchWithTimeout<HistorySeriesResponse>(`/history/series?${params.toString()}`);
      } catch {}
    }
    return getDemoSeries(symbol, bucket, maxPoints);
  }

  public async getRolling(
    symbol: string,
    days = 30,
    from?: string,
    to?: string
  ): Promise<HistoryRollingResponse> {
    if (this.mode === 'fastapi') {
      try {
        const params = new URLSearchParams({ symbol, days: String(days) });
        if (from) params.set('from', from);
        if (to) params.set('to', to);
        return await this.fetchWithTimeout<HistoryRollingResponse>(`/history/rolling?${params.toString()}`);
      } catch {}
    }
    return getDemoRolling(symbol, days);
  }

  public async getYearly(symbol: string): Promise<HistoryYearlyResponse> {
    if (this.mode === 'fastapi') {
      try {
        return await this.fetchWithTimeout<HistoryYearlyResponse>(`/history/yearly?symbol=${encodeURIComponent(symbol)}`);
      } catch {}
    }
    return YEARLY_STATS[symbol] || YEARLY_STATS['BTCUSDT'];
  }

  public async getHeatmap(symbol: string, from?: string, to?: string): Promise<HistoryHeatmapResponse> {
    if (this.mode === 'fastapi') {
      try {
        const params = new URLSearchParams({ symbol });
        if (from) params.set('from', from);
        if (to) params.set('to', to);
        return await this.fetchWithTimeout<HistoryHeatmapResponse>(`/history/heatmap?${params.toString()}`);
      } catch {}
    }
    return getDemoHeatmap(symbol);
  }

  public async getDrawdown(symbol: string): Promise<HistoryDrawdownResponse> {
    if (this.mode === 'fastapi') {
      try {
        return await this.fetchWithTimeout<HistoryDrawdownResponse>(`/history/drawdown?symbol=${encodeURIComponent(symbol)}`);
      } catch {}
    }
    return getDemoDrawdown(symbol);
  }

  public async getDistribution(symbol: string, bins = 60): Promise<HistoryDistributionResponse> {
    if (this.mode === 'binance') {
      try {
        const res = await fetch(
          `/api/cache/distribution?symbol=${encodeURIComponent(symbol)}&bins=${bins}`,
          { signal: AbortSignal.timeout(4000) }
        );
        if (res.ok) {
          const cached = (await res.json()) as HistoryDistributionResponse;
          if (cached?.counts?.length > 0) return cached;
        }
      } catch {}
    } else if (this.mode === 'fastapi') {
      try {
        return await this.fetchWithTimeout<HistoryDistributionResponse>(`/history/distribution?symbol=${encodeURIComponent(symbol)}&bins=${bins}`);
      } catch {}
    }
    const live = this.liveState.symbols[symbol]?.vol?.vol_1h;
    return getDemoDistribution(symbol, live);
  }

  public async getIntraday(
    symbol: string,
    from: string,
    to: string,
    window = 15,
    detect = true,
    step = 1
  ): Promise<HistoryIntradayResponse> {
    if (this.mode === 'fastapi') {
      try {
        const params = new URLSearchParams({
          symbol,
          from,
          to,
          window: String(window),
          detect: String(detect),
          step: String(step),
        });
        return await this.fetchWithTimeout<HistoryIntradayResponse>(`/history/intraday?${params.toString()}`);
      } catch {}
    }
    return getDemoIntraday(symbol, from, to, detect);
  }

  public async getCorrelation(bucket = '1d', from?: string, to?: string): Promise<CompareCorrelationResponse> {
    if (this.mode === 'binance' && bucket === '1h') {
      try {
        const res = await fetch('/api/cache/correlation?hours=168', {
          signal: AbortSignal.timeout(4000),
        });
        if (res.ok) {
          const cached = (await res.json()) as CompareCorrelationResponse;
          if (cached?.n > 0) return cached;
        }
      } catch {}
    } else if (this.mode === 'fastapi') {
      try {
        const params = new URLSearchParams({ bucket });
        if (from) params.set('from', from);
        if (to) params.set('to', to);
        return await this.fetchWithTimeout<CompareCorrelationResponse>(`/compare/correlation?${params.toString()}`);
      } catch {}
    }
    return getDemoCorrelation(bucket);
  }

  public async getRollingCorrelation(a = 'BTCUSDT', b = 'ETHUSDT', days = 30): Promise<CompareRollingResponse> {
    if (this.mode === 'fastapi') {
      try {
        const params = new URLSearchParams({ a, b, days: String(days) });
        return await this.fetchWithTimeout<CompareRollingResponse>(`/compare/rolling-correlation?${params.toString()}`);
      } catch {}
    }
    return getDemoRollingCorrelation(a, b, days);
  }

  public async getAlertFiles(): Promise<string[]> {
    if (this.mode === 'fastapi') {
      try {
        return await this.fetchWithTimeout<string[]>('/alerts/files');
      } catch {}
    }
    return ['alerts.jsonl', 'alerts_replay_202205.jsonl', 'alerts_replay_202211.jsonl'];
  }

  public async getAlerts(
    source = 'alerts.jsonl',
    symbol?: string,
    tier?: string,
    collapse = true,
    limit = 200
  ): Promise<AlertListResponse> {
    if (this.mode === 'fastapi') {
      try {
        const params = new URLSearchParams({ source, collapse: String(collapse), limit: String(limit) });
        if (symbol) params.set('symbol', symbol);
        if (tier) params.set('tier', tier);
        return await this.fetchWithTimeout<AlertListResponse>(`/alerts?${params.toString()}`);
      } catch {}
    }
    let items = [...this.liveState.alerts];
    if (symbol) items = items.filter((a) => a.symbol === symbol.toUpperCase());
    if (tier) items = items.filter((a) => a.tier.toLowerCase() === tier.toLowerCase());
    return { count: items.length, items: items.slice(0, limit) };
  }

  public getLiveStateSync(): LiveStateSnapshot {
    if (this.mode === 'binance') {
      return this.binanceEngine.getLiveState();
    }
    return this.liveState;
  }

  public async getLiveState(): Promise<LiveStateSnapshot> {
    if (this.mode === 'binance') {
      return this.binanceEngine.getLiveState();
    }
    if (this.mode === 'fastapi') {
      try {
        return await this.fetchWithTimeout<LiveStateSnapshot>('/live/state');
      } catch {}
    }
    return this.liveState;
  }

  public async getPipelineHealth(): Promise<PipelineHealth> {
    if (this.mode === 'binance') {
      try {
        const res = await fetch('/api/cache/health', { signal: AbortSignal.timeout(3000) });
        if (res.ok) {
          return (await res.json()) as PipelineHealth;
        }
      } catch {}
      return this.binanceEngine.getPipelineHealth();
    }
    if (this.mode === 'fastapi') {
      try {
        return await this.fetchWithTimeout<PipelineHealth>('/pipeline/health');
      } catch {}
    }
    return this.pipelineHealth;
  }

  // ==========================================
  // 7-Day Cache & LangGraph Agent Endpoints
  // ==========================================

  public async getCacheStatus(): Promise<CacheStatusSnapshot | null> {
    try {
      const res = await fetch('/api/cache/status', { signal: AbortSignal.timeout(4000) });
      if (!res.ok) return null;
      return (await res.json()) as CacheStatusSnapshot;
    } catch {
      return null;
    }
  }

  public async updateDetectorThresholds(
    thresholds: Partial<Pick<DetectorThresholds, 'elevated_z' | 'high_z' | 'exit_z' | 'cooldown_minutes'>>,
    source: 'agent_feedback' | 'manual' = 'manual'
  ): Promise<DetectorThresholds | null> {
    const res = await fetch('/api/detector/thresholds', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...thresholds, source }),
    });
    if (!res.ok) {
      throw new Error(`Failed to update detector thresholds (HTTP ${res.status})`);
    }
    const data = (await res.json()) as { thresholds: DetectorThresholds };
    return data.thresholds;
  }

  public async runAgentInvestigation(
    params: {
      symbol: CoinSymbol;
      triggerType: 'alert' | 'manual';
      alert?: AlertItem | null;
      includeNews?: boolean;
      provider?: 'auto' | 'gemini' | 'openrouter';
    },
    callbacks?: {
      onProgress?: (ev: {
        node: string;
        timelineEntry?: AgentTimelineEntry;
        supervisorPlan?: string;
        activatedAgents?: string[];
      }) => void;
    }
  ): Promise<InvestigationReportPayload> {
    const res = await fetch('/api/agents/investigate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });

    if (!res.ok || !res.body) {
      throw new Error(`Agent orchestration request failed (HTTP ${res.status})`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalReport: InvestigationReportPayload | null = null;
    let streamError: string | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const chunks = buffer.split('\n\n');
      buffer = chunks.pop() || '';

      for (const chunk of chunks) {
        const lines = chunk.split('\n');
        let eventName = 'message';
        let dataLine = '';
        for (const line of lines) {
          if (line.startsWith('event: ')) eventName = line.slice(7).trim();
          else if (line.startsWith('data: ')) dataLine += line.slice(6);
        }
        if (!dataLine) continue;
        const parsed = JSON.parse(dataLine);
        if (eventName === 'progress') {
          callbacks?.onProgress?.(parsed);
        } else if (eventName === 'complete') {
          finalReport = parsed as InvestigationReportPayload;
        } else if (eventName === 'error') {
          streamError = parsed.message || 'Agent orchestration error';
        }
      }
    }

    if (streamError) {
      throw new Error(streamError);
    }
    if (!finalReport) {
      throw new Error('Agent orchestration ended without returning a final investigation report.');
    }
    return finalReport;
  }
}

export const api = new ApiClient();
