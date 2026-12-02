import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { binanceCache } from './server/binanceCache.ts';
import {
  runInvestigationGraph,
  testOpenRouterConnection,
  type LlmProviderMode,
} from './server/agents/investigationGraph.ts';
import type { AlertItem, CoinSymbol } from './src/types/index.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VALID_SYMBOLS: CoinSymbol[] = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'];

function parseSymbol(raw: unknown): CoinSymbol | null {
  if (typeof raw !== 'string') return null;
  const upper = raw.toUpperCase() as CoinSymbol;
  return VALID_SYMBOLS.includes(upper) ? upper : null;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Start 7-day Binance cache backfill + WebSocket stream asynchronously
  void binanceCache.start();

  app.get('/api/health', (_req, res) => {
    const status = binanceCache.getCacheStatus();
    res.json({
      status: 'ok',
      cache_ready: status.cache_ready,
      ws_connected: status.ws_connected,
      gemini_configured: Boolean(process.env.GEMINI_API_KEY),
      openrouter_configured: Boolean(process.env.OPENROUTER_API_KEY),
      telegram_configured: Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID),
      symbols: VALID_SYMBOLS,
    });
  });

  app.get('/api/cache/status', (_req, res) => {
    res.json(binanceCache.getCacheStatus());
  });

  app.get('/api/cache/live', (_req, res) => {
    res.json(binanceCache.getLiveState());
  });

  app.get('/api/cache/health', (_req, res) => {
    res.json(binanceCache.getPipelineHealth());
  });

  app.get('/api/cache/candles', (req, res) => {
    const symbol = parseSymbol(req.query.symbol) ?? 'BTCUSDT';
    const bucketRaw = typeof req.query.bucket === 'string' ? req.query.bucket : '1h';
    const allowedBuckets = ['1m', '5m', '15m', '1h', '4h', '1d'];
    const bucket = allowedBuckets.includes(bucketRaw) ? bucketRaw : '1h';
    const daysNum = Number(req.query.days ?? 7);
    const days = Number.isFinite(daysNum) ? Math.min(7, Math.max(1, daysNum)) : 7;

    res.json(binanceCache.getCachedSeries(symbol, bucket, days));
  });

  app.get('/api/cache/distribution', (req, res) => {
    const symbol = parseSymbol(req.query.symbol) ?? 'BTCUSDT';
    const binsNum = Number(req.query.bins ?? 40);
    const bins = Number.isFinite(binsNum) ? Math.min(80, Math.max(10, Math.round(binsNum))) : 40;
    res.json(binanceCache.getCachedDistribution(symbol, bins));
  });

  app.get('/api/cache/correlation', (req, res) => {
    const hoursNum = Number(req.query.hours ?? 168);
    const hours = Number.isFinite(hoursNum) ? Math.min(168, Math.max(6, Math.round(hoursNum))) : 168;
    res.json(binanceCache.getCachedCorrelation(hours));
  });

  app.post('/api/detector/thresholds', (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const elevated_z = typeof body.elevated_z === 'number' ? body.elevated_z : undefined;
    const high_z = typeof body.high_z === 'number' ? body.high_z : undefined;
    const exit_z = typeof body.exit_z === 'number' ? body.exit_z : undefined;
    const cooldown_minutes = typeof body.cooldown_minutes === 'number' ? body.cooldown_minutes : undefined;
    const source = body.source === 'agent_feedback' ? 'agent_feedback' : 'manual';

    const updated = binanceCache.updateThresholds(
      { elevated_z, high_z, exit_z, cooldown_minutes },
      source
    );
    res.json({ ok: true, thresholds: updated });
  });

  app.post('/api/agents/test-openrouter', async (_req, res) => {
    try {
      const result = await testOpenRouterConnection();
      res.json(result);
    } catch (err: any) {
      const msg = err?.message || 'OpenRouter connection test failed.';
      res.status(err?.statusCode || 500).json({ ok: false, error: msg });
    }
  });

  // LangGraph Multi-Agent Investigation (SSE stream)
  app.post('/api/agents/investigate', async (req, res) => {
    const body = (req.body || {}) as {
      symbol?: string;
      triggerType?: 'alert' | 'manual';
      alert?: AlertItem | null;
      includeNews?: boolean;
      provider?: string;
    };

    const symbol = parseSymbol(body.symbol) ?? 'BTCUSDT';
    const triggerType = body.triggerType === 'alert' ? 'alert' : 'manual';
    const provider: LlmProviderMode =
      body.provider === 'openrouter' || body.provider === 'gemini' ? body.provider : 'auto';

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (eventName: string, data: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${eventName}\n`);
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    const keepalive = setInterval(() => {
      if (!res.writableEnded) {
        res.write(`: keepalive\n\n`);
      }
    }, 8000);

    try {
      sendEvent('started', { symbol, triggerType, provider, timestamp: new Date().toISOString() });
      const report = await runInvestigationGraph(
        {
          symbol,
          triggerType,
          alert: body.alert ?? null,
          includeNews: body.includeNews !== false,
          provider,
        },
        (progress) => {
          sendEvent('progress', progress);
        }
      );
      sendEvent('complete', report);
    } catch (err: any) {
      console.error('[AgentGraph] Execution failed:', err);
      let msg = err?.message || 'Agent investigation failed.';
      try {
        const parsedErr = JSON.parse(msg);
        if (parsedErr?.error?.message) {
          msg = `${parsedErr.error.status || parsedErr.error.code || 'API Error'}: ${parsedErr.error.message}`;
        }
      } catch {
        // Not a JSON string; keep original message
      }
      sendEvent('error', { message: msg });
    } finally {
      clearInterval(keepalive);
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        host: '0.0.0.0',
        port: 3000,
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Server] Full-stack Crypto Volatility Monitor + LangGraph Agents running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[Server] Fatal startup error:', err);
  process.exit(1);
});
