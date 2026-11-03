import {
  AlertItem,
  AlertListResponse,
  CoinSymbol,
  CompareCorrelationResponse,
  CompareRollingResponse,
  ConnectionStatus,
  HistoryDistributionResponse,
  HistoryDrawdownResponse,
  HistoryHeatmapResponse,
  HistoryIntradayResponse,
  HistoryRollingResponse,
  HistorySeriesResponse,
  HistoryYearlyResponse,
  LiveStateSnapshot,
  PipelineHealth,
  QualityMeta,
  SymbolLiveState,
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
  private demoMode: boolean = getStoredValue('cvm_demo_mode', 'true') === 'true';

  // Live state cache
  private liveState: LiveStateSnapshot = getInitialLiveState();
  private pipelineHealth: PipelineHealth = { ...DEMO_PIPELINE_HEALTH };
  private listeners: Set<(state: LiveStateSnapshot) => void> = new Set();
  private alertListeners: Set<(alert: AlertItem) => void> = new Set();
  private statusListeners: Set<(status: ConnectionStatus) => void> = new Set();
  private healthListeners: Set<(health: PipelineHealth) => void> = new Set();

  private connectionStatus: ConnectionStatus = 'Demo';
  private ws: WebSocket | null = null;
  private wsReconnectTimeout: any = null;
  private wsReconnectDelay: number = 1000;
  private pollInterval: any = null;
  private demoInterval: any = null;

  constructor() {
    if (this.demoMode) {
      this.startDemoStream();
    }
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  public setBaseUrl(url: string) {
    this.baseUrl = url.replace(/\/+$/, '');
    setStoredValue('cvm_backend_url', this.baseUrl);
    if (!this.demoMode) {
      this.reconnect();
    }
  }

  public isDemo(): boolean {
    return this.demoMode;
  }

  public setDemoMode(demo: boolean) {
    this.demoMode = demo;
    setStoredValue('cvm_demo_mode', demo ? 'true' : 'false');
    if (demo) {
      this.stopRealStream();
      this.startDemoStream();
      this.updateStatus('Demo');
    } else {
      this.stopDemoStream();
      this.startRealStream();
    }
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

  // --- Real Backend Network Calls ---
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

  // Check health of backend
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
    this.updateStatus('Demo');

    let tickCounter = 0;
    this.demoInterval = setInterval(() => {
      tickCounter++;
      const symbols: CoinSymbol[] = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'];

      // Tick update every 1 second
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

      // 1-minute VolRow simulated every 5 seconds (tickCounter % 5 === 0)
      if (tickCounter % 5 === 0) {
        const nowMs = Date.now();
        // Occasional spike every 35 ticks (~3 mins in demo time)
        const isSpikeTime = tickCounter % 35 === 0;
        const spikeSymbol = isSpikeTime
          ? symbols[Math.floor(Math.random() * symbols.length)]
          : null;

        for (const s of symbols) {
          const price = this.liveState.symbols[s]?.price || 50000;
          const tierOverride = spikeSymbol === s ? 'High' : undefined;
          const volRow = generateVolRow(s, price, nowMs, tierOverride);

          // Update symbol
          this.liveState.symbols[s].vol = volRow;

          // Append to recent
          if (!this.liveState.recent[s]) this.liveState.recent[s] = [];
          this.liveState.recent[s].push(volRow);
          if (this.liveState.recent[s].length > 240) {
            this.liveState.recent[s].shift();
          }

          // Trigger alert if High / Elevated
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

            // Merge or prepend
            this.handleIncomingAlert(alert);
          }
        }
      }

      // Update pipeline message counter & ages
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

  // --- Real Live WebSocket & Polling Fallback ---
  private startRealStream() {
    this.stopRealStream();
    this.updateStatus('Reconnecting');

    // Convert http:// to ws:// and https:// to wss://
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
        if (!this.demoMode) {
          this.updateStatus('Reconnecting');
          this.startPolling(); // poll while WS is reconnecting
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
      if (!this.demoMode) {
        this.startRealStream();
      }
    }, this.wsReconnectDelay);
    // Exponential backoff up to 30 seconds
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
    if (this.demoMode) {
      this.stopDemoStream();
      this.startDemoStream();
    } else {
      this.stopRealStream();
      this.startRealStream();
    }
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
    // If escalated or update=true: merge with same id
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
  // Public Endpoint Methods (Real or Demo)
  // ==========================================

  public async getSymbols(): Promise<SymbolMeta[]> {
    if (this.demoMode) {
      return [...SYMBOLS_META];
    }
    return this.fetchWithTimeout<SymbolMeta[]>('/symbols');
  }

  public async getQuality(): Promise<Record<string, QualityMeta>> {
    if (this.demoMode) {
      return { ...QUALITY_META };
    }
    return this.fetchWithTimeout<Record<string, QualityMeta>>('/quality');
  }

  public async getSeries(
    symbol: string,
    bucket = '1d',
    from?: string,
    to?: string,
    maxPoints = 5000
  ): Promise<HistorySeriesResponse> {
    if (this.demoMode) {
      return getDemoSeries(symbol, bucket, maxPoints);
    }
    const params = new URLSearchParams({ symbol, bucket, max_points: String(maxPoints) });
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    return this.fetchWithTimeout<HistorySeriesResponse>(`/history/series?${params.toString()}`);
  }

  public async getRolling(
    symbol: string,
    days = 30,
    from?: string,
    to?: string
  ): Promise<HistoryRollingResponse> {
    if (this.demoMode) {
      return getDemoRolling(symbol, days);
    }
    const params = new URLSearchParams({ symbol, days: String(days) });
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    return this.fetchWithTimeout<HistoryRollingResponse>(`/history/rolling?${params.toString()}`);
  }

  public async getYearly(symbol: string): Promise<HistoryYearlyResponse> {
    if (this.demoMode) {
      return YEARLY_STATS[symbol] || YEARLY_STATS['BTCUSDT'];
    }
    return this.fetchWithTimeout<HistoryYearlyResponse>(`/history/yearly?symbol=${encodeURIComponent(symbol)}`);
  }

  public async getHeatmap(symbol: string, from?: string, to?: string): Promise<HistoryHeatmapResponse> {
    if (this.demoMode) {
      return getDemoHeatmap(symbol);
    }
    const params = new URLSearchParams({ symbol });
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    return this.fetchWithTimeout<HistoryHeatmapResponse>(`/history/heatmap?${params.toString()}`);
  }

  public async getDrawdown(symbol: string): Promise<HistoryDrawdownResponse> {
    if (this.demoMode) {
      return getDemoDrawdown(symbol);
    }
    return this.fetchWithTimeout<HistoryDrawdownResponse>(`/history/drawdown?symbol=${encodeURIComponent(symbol)}`);
  }

  public async getDistribution(symbol: string, bins = 60): Promise<HistoryDistributionResponse> {
    if (this.demoMode) {
      const live = this.liveState.symbols[symbol]?.vol?.vol_1h;
      return getDemoDistribution(symbol, live);
    }
    return this.fetchWithTimeout<HistoryDistributionResponse>(`/history/distribution?symbol=${encodeURIComponent(symbol)}&bins=${bins}`);
  }

  public async getIntraday(
    symbol: string,
    from: string,
    to: string,
    window = 15,
    detect = true,
    step = 1
  ): Promise<HistoryIntradayResponse> {
    if (this.demoMode) {
      return getDemoIntraday(symbol, from, to, detect);
    }
    const params = new URLSearchParams({
      symbol,
      from,
      to,
      window: String(window),
      detect: String(detect),
      step: String(step),
    });
    return this.fetchWithTimeout<HistoryIntradayResponse>(`/history/intraday?${params.toString()}`);
  }

  public async getCorrelation(bucket = '1d', from?: string, to?: string): Promise<CompareCorrelationResponse> {
    if (this.demoMode) {
      return getDemoCorrelation(bucket);
    }
    const params = new URLSearchParams({ bucket });
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    return this.fetchWithTimeout<CompareCorrelationResponse>(`/compare/correlation?${params.toString()}`);
  }

  public async getRollingCorrelation(a = 'BTCUSDT', b = 'ETHUSDT', days = 30): Promise<CompareRollingResponse> {
    if (this.demoMode) {
      return getDemoRollingCorrelation(a, b, days);
    }
    const params = new URLSearchParams({ a, b, days: String(days) });
    return this.fetchWithTimeout<CompareRollingResponse>(`/compare/rolling-correlation?${params.toString()}`);
  }

  public async getAlertFiles(): Promise<string[]> {
    if (this.demoMode) {
      return ['alerts.jsonl', 'alerts_replay_202205.jsonl', 'alerts_replay_202211.jsonl'];
    }
    return this.fetchWithTimeout<string[]>('/alerts/files');
  }

  public async getAlerts(
    source = 'alerts.jsonl',
    symbol?: string,
    tier?: string,
    collapse = true,
    limit = 200
  ): Promise<AlertListResponse> {
    if (this.demoMode) {
      let items = [...this.liveState.alerts];
      if (symbol) items = items.filter((a) => a.symbol === symbol.toUpperCase());
      if (tier) items = items.filter((a) => a.tier.toLowerCase() === tier.toLowerCase());
      return { count: items.length, items: items.slice(0, limit) };
    }
    const params = new URLSearchParams({ source, collapse: String(collapse), limit: String(limit) });
    if (symbol) params.set('symbol', symbol);
    if (tier) params.set('tier', tier);
    return this.fetchWithTimeout<AlertListResponse>(`/alerts?${params.toString()}`);
  }

  public async getLiveState(): Promise<LiveStateSnapshot> {
    if (this.demoMode) {
      return this.liveState;
    }
    return this.fetchWithTimeout<LiveStateSnapshot>('/live/state');
  }

  public async getPipelineHealth(): Promise<PipelineHealth> {
    if (this.demoMode) {
      return this.pipelineHealth;
    }
    return this.fetchWithTimeout<PipelineHealth>('/pipeline/health');
  }
}

export const api = new ApiClient();
