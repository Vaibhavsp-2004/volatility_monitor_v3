import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import { DynamicStructuredTool } from '@langchain/core/tools';
import { GoogleGenAI, ThinkingLevel, Type, type GenerateContentParameters, type GenerateContentResponse } from '@google/genai';
import { OpenRouter } from '@openrouter/sdk';
import { z } from 'zod';
import type { AlertItem, CoinSymbol } from '../../src/types/index.ts';
import { binanceCache } from '../binanceCache.ts';

export type LlmProviderMode = 'auto' | 'gemini' | 'openrouter';
const OPENROUTER_MODEL = '~google/gemini-hydrogen-latest';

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

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getOpenRouterClient(): OpenRouter | null {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return null;
  return new OpenRouter({ apiKey });
}

function stripJsonCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced) return fenced[1].trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

async function callOpenRouterStream(
  client: OpenRouter,
  prompt: string,
  options?: { maxTokens?: number; expectJson?: boolean }
): Promise<{ text: string; reasoningTokens?: number; totalTokens?: number }> {
  const finalPrompt = options?.expectJson
    ? `${prompt}\n\nRespond strictly with a single valid JSON object matching the requested schema, with no markdown fences or extra text.`
    : prompt;

  const stream = await client.chat.send({
    chatRequest: {
      model: OPENROUTER_MODEL,
      maxTokens: options?.maxTokens ?? 1200,
      reasoning: { effort: 'low' },
      messages: [
        {
          role: 'user',
          content: finalPrompt,
        },
      ],
      stream: true,
    },
  });

  let text = '';
  let reasoningTokens: number | undefined;
  let totalTokens: number | undefined;

  for await (const chunk of stream) {
    const content = chunk.choices?.[0]?.delta?.content;
    if (content) {
      text += content;
    }
    if (chunk.usage) {
      reasoningTokens = chunk.usage.completionTokensDetails?.reasoningTokens ?? undefined;
      totalTokens = chunk.usage.totalTokens ?? undefined;
    }
  }

  return { text: text.trim(), reasoningTokens, totalTokens };
}

export async function testOpenRouterConnection(): Promise<{
  ok: boolean;
  model: string;
  response: string;
  reasoningTokens?: number;
  totalTokens?: number;
}> {
  const client = getOpenRouterClient();
  if (!client) {
    throw new Error(
      'OPENROUTER_API_KEY is not configured on the server. Add OPENROUTER_API_KEY in Settings > Secrets.'
    );
  }
  const result = await callOpenRouterStream(
    client,
    "How many r's are in the word 'strawberry'? Reply concisely.",
    { maxTokens: 300, expectJson: false }
  );
  return {
    ok: true,
    model: OPENROUTER_MODEL,
    response: result.text,
    reasoningTokens: result.reasoningTokens,
    totalTokens: result.totalTokens,
  };
}

async function generateWithRetry(
  ai: GoogleGenAI,
  params: GenerateContentParameters,
  maxAttempts = 3,
  attemptTimeoutMs = 35000
): Promise<GenerateContentResponse> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const useFallbackModel = attempt === maxAttempts && params.model === 'gemini-4-hydrogen';
    const reqParams: GenerateContentParameters = useFallbackModel
      ? {
          ...params,
          model: 'gemini-3.1-flash-lite',
          config: params.config
            ? (() => {
                const { thinkingConfig: _omit, ...rest } = params.config;
                return rest;
              })()
            : undefined,
        }
      : params;

    if (useFallbackModel) {
      console.warn('[AgentGraph] Falling back to gemini-3.1-flash-lite due to gemini-4-hydrogen high demand.');
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        ai.models.generateContent(reqParams),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new Error(`Gemini request timed out after ${attemptTimeoutMs}ms (attempt ${attempt}/${maxAttempts})`));
          }, attemptTimeoutMs);
        }),
      ]);
      if (timer) clearTimeout(timer);
      return result;
    } catch (err: any) {
      if (timer) clearTimeout(timer);
      lastError = err;
      const msg = String(err?.message || err || '');
      const status = Number(err?.status ?? err?.code ?? 0);
      const isTransient =
        status === 429 ||
        status === 500 ||
        status === 503 ||
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('429') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('high demand') ||
        msg.includes('timed out');
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      const delayMs = Math.min(4000, 800 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 300));
      console.warn(`[AgentGraph] Transient Gemini error (attempt ${attempt}/${maxAttempts}): ${msg}. Retrying in ${delayMs}ms...`);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastError;
}

async function generateUnified(
  provider: LlmProviderMode,
  geminiClient: GoogleGenAI | null,
  openRouterClient: OpenRouter | null,
  options: {
    prompt: string;
    geminiConfig?: GenerateContentParameters['config'];
    expectJson?: boolean;
    jsonSchemaHint?: string;
  }
): Promise<{
  text: string;
  groundingChunks: Array<{ web?: { uri?: string; title?: string } }>;
  usedProvider: 'gemini' | 'openrouter';
}> {
  if (provider === 'openrouter') {
    if (!openRouterClient) {
      throw new Error(
        'OPENROUTER_API_KEY is not configured on the server. Add OPENROUTER_API_KEY in Settings > Secrets.'
      );
    }
    const promptWithHint = options.jsonSchemaHint
      ? `${options.prompt}\n\nExpected JSON structure: ${options.jsonSchemaHint}`
      : options.prompt;
    const res = await callOpenRouterStream(openRouterClient, promptWithHint, {
      expectJson: options.expectJson,
    });
    return {
      text: options.expectJson ? stripJsonCodeFence(res.text) : res.text,
      groundingChunks: [],
      usedProvider: 'openrouter',
    };
  }

  if (geminiClient) {
    try {
      const res = await generateWithRetry(geminiClient, {
        model: 'gemini-4-hydrogen',
        contents: options.prompt,
        config: options.geminiConfig,
      });
      return {
        text: (res.text ?? '').trim(),
        groundingChunks: (res.candidates?.[0]?.groundingMetadata?.groundingChunks || []) as Array<{
          web?: { uri?: string; title?: string };
        }>,
        usedProvider: 'gemini',
      };
    } catch (err) {
      if (provider === 'auto' && openRouterClient) {
        console.warn('[AgentGraph] Gemini failed, falling back to OpenRouter (~google/gemini-hydrogen-latest)...');
        const promptWithHint = options.jsonSchemaHint
          ? `${options.prompt}\n\nExpected JSON structure: ${options.jsonSchemaHint}`
          : options.prompt;
        const res = await callOpenRouterStream(openRouterClient, promptWithHint, {
          expectJson: options.expectJson,
        });
        return {
          text: options.expectJson ? stripJsonCodeFence(res.text) : res.text,
          groundingChunks: [],
          usedProvider: 'openrouter',
        };
      }
      throw err;
    }
  }

  if (provider === 'auto' && openRouterClient) {
    const promptWithHint = options.jsonSchemaHint
      ? `${options.prompt}\n\nExpected JSON structure: ${options.jsonSchemaHint}`
      : options.prompt;
    const res = await callOpenRouterStream(openRouterClient, promptWithHint, {
      expectJson: options.expectJson,
    });
    return {
      text: options.expectJson ? stripJsonCodeFence(res.text) : res.text,
      groundingChunks: [],
      usedProvider: 'openrouter',
    };
  }

  throw new Error(
    'Neither GEMINI_API_KEY nor OPENROUTER_API_KEY is configured on the server. Add your secret in Settings > Secrets.'
  );
}

// LangChain Tools backed by the 7-day Binance Cache
const statisticalAnomalyTool = new DynamicStructuredTool({
  name: 'statistical_anomaly_analysis',
  description:
    'Inspects 7-day cached 1m Binance candle volatility, 15m realized vol, EWMA, Parkinson estimator, 24h baseline mean/std, and z-score.',
  schema: z.object({
    symbol: z.enum(['BTCUSDT', 'ETHUSDT', 'SOLUSDT']),
  }),
  func: async ({ symbol }) => {
    const stats = binanceCache.getAnomalyStatsForAgent(symbol);
    return JSON.stringify(stats);
  },
});

const marketMovementTool = new DynamicStructuredTool({
  name: 'market_movement_and_correlation',
  description:
    'Analyzes multi-horizon price returns (15m to 7d), notional volume surges, and 7-day cross-asset Pearson correlation across BTC, ETH, SOL.',
  schema: z.object({
    symbol: z.enum(['BTCUSDT', 'ETHUSDT', 'SOLUSDT']),
  }),
  func: async ({ symbol }) => {
    const ctx = binanceCache.getMarketContextForAgent(symbol);
    return JSON.stringify(ctx);
  },
});

const riskScoringTool = new DynamicStructuredTool({
  name: 'quantitative_risk_scorer',
  description:
    'Computes a deterministic baseline risk score (0-100) from z-score, volume surge ratio, and peer contagion.',
  schema: z.object({
    zScore: z.number(),
    volumeRatio: z.number(),
    elevatedPeers: z.number(),
  }),
  func: async ({ zScore, volumeRatio, elevatedPeers }) => {
    const zComponent = Math.min(55, Math.max(0, Math.abs(zScore) * 9));
    const volComponent = Math.min(25, Math.max(0, (volumeRatio - 1) * 12));
    const peerComponent = Math.min(20, elevatedPeers * 8);
    const score = Math.round(Math.min(100, Math.max(5, zComponent + volComponent + peerComponent)));
    return JSON.stringify({ baseline_score: score, zComponent, volComponent, peerComponent });
  },
});

// LangGraph State Annotation
const InvestigationAnnotation = Annotation.Root({
  investigationId: Annotation<string>,
  symbol: Annotation<CoinSymbol>,
  triggerType: Annotation<'alert' | 'manual'>,
  alert: Annotation<AlertItem | null>,
  startedAtMs: Annotation<number>,
  supervisorPlan: Annotation<string>,
  specialistNodes: Annotation<string[]>,
  activatedAgents: Annotation<string[]>,
  anomalyMetrics: Annotation<Record<string, unknown>>,
  anomalySummary: Annotation<string>,
  anomalySignificant: Annotation<boolean>,
  marketMetrics: Annotation<Record<string, unknown>>,
  marketSummary: Annotation<string>,
  marketRegimeNote: Annotation<string>,
  newsSummary: Annotation<string>,
  newsCatalysts: Annotation<string[]>,
  newsSources: Annotation<NewsSourceLink[]>,
  riskSummary: Annotation<string>,
  riskLevel: Annotation<'Low' | 'Medium' | 'High' | 'Critical'>,
  riskScore: Annotation<number>,
  riskAlertAction: Annotation<string>,
  thresholdRecommendation: Annotation<string>,
  suggestedThresholds: Annotation<ThresholdSuggestion | null>,
  headline: Annotation<string>,
  executiveSummary: Annotation<string>,
  recommendedActions: Annotation<string[]>,
  telegramDispatched: Annotation<boolean>,
  telegramDetail: Annotation<string>,
  timeline: Annotation<AgentTimelineEntry[]>({
    reducer: (curr, next) => [...curr, ...next],
    default: () => [],
  }),
});

type GraphState = typeof InvestigationAnnotation.State;

function getCoinLabel(symbol: CoinSymbol): string {
  if (symbol === 'BTCUSDT') return 'Bitcoin (BTC)';
  if (symbol === 'ETHUSDT') return 'Ethereum (ETH)';
  return 'Solana (SOL)';
}

export async function runInvestigationGraph(
  params: {
    symbol: CoinSymbol;
    triggerType: 'alert' | 'manual';
    alert?: AlertItem | null;
    includeNews?: boolean;
    provider?: LlmProviderMode;
  },
  onProgress?: (event: {
    node: string;
    timelineEntry?: AgentTimelineEntry;
    supervisorPlan?: string;
    activatedAgents?: string[];
  }) => void
): Promise<InvestigationReportPayload> {
  const provider: LlmProviderMode = params.provider ?? 'auto';
  const ai = getGeminiClient();
  const openRouterClient = getOpenRouterClient();
  const investigationId = `inv_${params.symbol}_${Date.now()}`;
  const startedAtMs = Date.now();
  let stepCounter = 0;

  const supervisorNode = async (state: GraphState) => {
    const t0 = Date.now();
    const quickStats = binanceCache.getAnomalyStatsForAgent(state.symbol);
    const res = await generateUnified(provider, ai, openRouterClient, {
      prompt: `You are the Supervisor Agent in a LangGraph crypto volatility investigation system.
Target Asset: ${state.symbol} (${getCoinLabel(state.symbol)})
Trigger Type: ${state.triggerType}
Alert Context: ${state.alert ? JSON.stringify(state.alert) : 'Manual diagnostic scan'}
Live 7-Day Cache Snapshot: ${JSON.stringify({
        price: quickStats.current_price,
        vol_15m_bp: quickStats.vol_15m_bp,
        z_score: quickStats.z_score,
        tier: quickStats.tier,
        cached_candles: quickStats.cached_candles_count,
      })}

Decide which specialist agents to activate and write a concise 2-sentence orchestration plan.
Available specialist agents: "anomaly_investigator", "market_analyst", "news_intelligence", "risk_assessment".
Always include "anomaly_investigator", "market_analyst", and "risk_assessment". Include "news_intelligence" unless explicitly disabled.`,
      expectJson: true,
      jsonSchemaHint: '{"plan": string, "agents": string[]}',
      geminiConfig: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            plan: { type: Type.STRING, description: 'Concise 1-2 sentence investigation plan' },
            agents: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'List of specialist agent IDs to invoke',
            },
          },
          required: ['plan', 'agents'],
        },
      },
    });

    const parsed = JSON.parse(res.text || '{}') as {
      plan?: string;
      agents?: string[];
    };

    const parallelSpecialists = [
      'anomaly_investigator',
      'market_analyst',
      ...(params.includeNews === false ? [] : ['news_intelligence']),
    ];
    const requested = Array.isArray(parsed.agents) ? parsed.agents : [...parallelSpecialists, 'risk_assessment'];
    const activeParallel = parallelSpecialists.filter((a) => requested.includes(a));
    const fanOut = activeParallel.length > 0 ? activeParallel : parallelSpecialists;
    const finalAgents = [...fanOut, 'risk_assessment'];

    stepCounter++;
    const entry: AgentTimelineEntry = {
      step: stepCounter,
      agent: 'Supervisor Agent',
      status: 'completed',
      started_at: new Date(t0).toISOString(),
      completed_at: new Date().toISOString(),
      duration_ms: Date.now() - t0,
      tools_used: ['cache_snapshot_inspector', 'langgraph_router'],
      summary: parsed.plan || `Coordinating ${finalAgents.length} specialist agents in parallel for ${state.symbol}.`,
    };
    onProgress?.({
      node: fanOut.join(','),
      timelineEntry: entry,
      supervisorPlan: entry.summary,
      activatedAgents: finalAgents,
    });

    return {
      supervisorPlan: entry.summary,
      activatedAgents: finalAgents,
      specialistNodes: fanOut,
      timeline: [entry],
    };
  };

  const anomalyInvestigatorNode = async (state: GraphState) => {
    const t0 = Date.now();
    const rawStatsJson = await statisticalAnomalyTool.invoke({ symbol: state.symbol });
    const metrics = JSON.parse(rawStatsJson) as Record<string, unknown>;

    const res = await generateUnified(provider, ai, openRouterClient, {
      prompt: `You are the Anomaly Investigator agent. Validate whether the current volatility state for ${state.symbol} represents a genuine statistical regime break or normal noise.
Alert: ${state.alert ? JSON.stringify(state.alert) : 'None (proactive scan)'}
7-Day Statistical Cache Metrics: ${rawStatsJson}`,
      expectJson: true,
      jsonSchemaHint: '{"summary": string, "is_statistically_significant": boolean}',
      geminiConfig: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: {
              type: Type.STRING,
              description: '2-3 sentence quantitative validation referencing exact bp/min, z-score, and baseline values.',
            },
            is_statistically_significant: { type: Type.BOOLEAN },
          },
          required: ['summary', 'is_statistically_significant'],
        },
      },
    });

    const parsed = JSON.parse(res.text || '{}') as {
      summary?: string;
      is_statistically_significant?: boolean;
    };

    stepCounter++;
    const entry: AgentTimelineEntry = {
      step: stepCounter,
      agent: 'Anomaly Investigator',
      status: 'completed',
      started_at: new Date(t0).toISOString(),
      completed_at: new Date().toISOString(),
      duration_ms: Date.now() - t0,
      tools_used: ['statistical_anomaly_analysis', '7d_baseline_cache'],
      summary: parsed.summary || 'Completed statistical validation against 24h & 7d baselines.',
    };
    onProgress?.({ node: 'anomaly_investigator', timelineEntry: entry });

    return {
      anomalyMetrics: metrics,
      anomalySummary: entry.summary,
      anomalySignificant: Boolean(parsed.is_statistically_significant),
      timeline: [entry],
    };
  };

  const marketAnalystNode = async (state: GraphState) => {
    const t0 = Date.now();
    const rawMarketJson = await marketMovementTool.invoke({ symbol: state.symbol });
    const metrics = JSON.parse(rawMarketJson) as Record<string, unknown>;

    const res = await generateUnified(provider, ai, openRouterClient, {
      prompt: `You are the Market Analyst agent. Study price momentum, 1h vs 24h volume surge, and cross-asset BTC/ETH/SOL correlation from the 7-day cache.
Target: ${state.symbol}
Market & Correlation Metrics: ${rawMarketJson}`,
      expectJson: true,
      jsonSchemaHint: '{"summary": string, "regime_note": string}',
      geminiConfig: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: {
              type: Type.STRING,
              description: '2-3 sentence analysis of price direction, volume expansion, and cross-market spillover.',
            },
            regime_note: {
              type: Type.STRING,
              description: 'Short label for current market behavior, e.g. "Idiosyncratic Breakout" or "Broad Market Risk-Off".',
            },
          },
          required: ['summary', 'regime_note'],
        },
      },
    });

    const parsed = JSON.parse(res.text || '{}') as {
      summary?: string;
      regime_note?: string;
    };

    stepCounter++;
    const entry: AgentTimelineEntry = {
      step: stepCounter,
      agent: 'Market Analyst',
      status: 'completed',
      started_at: new Date(t0).toISOString(),
      completed_at: new Date().toISOString(),
      duration_ms: Date.now() - t0,
      tools_used: ['market_movement_and_correlation', '7d_pearson_matrix'],
      summary: parsed.summary || 'Evaluated multi-horizon returns, volume ratios, and cross-asset correlation.',
    };
    onProgress?.({ node: 'market_analyst', timelineEntry: entry });

    return {
      marketMetrics: metrics,
      marketSummary: entry.summary,
      marketRegimeNote: parsed.regime_note || 'Normal Cross-Asset Coupling',
      timeline: [entry],
    };
  };

  const newsIntelligenceNode = async (state: GraphState) => {
    const t0 = Date.now();
    const coinLabel = getCoinLabel(state.symbol);
    const todayStr = new Date().toISOString().slice(0, 10);

    const res = await generateUnified(provider, ai, openRouterClient, {
      prompt: `You are the News Intelligence agent for a crypto volatility monitor.
Search for the most recent news, macro events, ETF flows, protocol updates, or liquidation catalysts affecting ${coinLabel} around ${todayStr} (last 24-48 hours).
Provide:
1) A concise 2-3 sentence summary of relevant catalysts (or note if no major breaking catalyst explains the move).
2) Up to 3 bullet catalysts prefixed with "- ".`,
      expectJson: false,
      geminiConfig: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        tools: [{ googleSearch: {} }],
      },
    });

    const text = res.text || 'No recent external catalysts identified.';
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    const catalysts = lines
      .filter((l) => l.startsWith('- ') || l.startsWith('* '))
      .map((l) => l.replace(/^[-*]\s+/, ''))
      .slice(0, 4);
    const summaryText = lines.filter((l) => !l.startsWith('- ') && !l.startsWith('* ')).join(' ').slice(0, 1200) || text.slice(0, 1200);

    const rawChunks = res.groundingChunks || [];
    const sources: NewsSourceLink[] = [];
    for (const ch of rawChunks) {
      const web = ch.web;
      if (web?.uri) {
        sources.push({
          title: web.title || web.uri,
          uri: web.uri,
        });
      }
    }

    stepCounter++;
    const entry: AgentTimelineEntry = {
      step: stepCounter,
      agent: 'News Intelligence',
      status: 'completed',
      started_at: new Date(t0).toISOString(),
      completed_at: new Date().toISOString(),
      duration_ms: Date.now() - t0,
      tools_used: ['google_search_grounding', 'time_window_filter'],
      summary: summaryText,
    };
    onProgress?.({ node: 'news_intelligence', timelineEntry: entry });

    return {
      newsSummary: summaryText,
      newsCatalysts: catalysts.length ? catalysts : [summaryText.slice(0, 180)],
      newsSources: sources.slice(0, 6),
      timeline: [entry],
    };
  };

  const riskAssessmentNode = async (state: GraphState) => {
    const t0 = Date.now();
    const zVal = Number((state.anomalyMetrics?.z_score as number) ?? 0);
    const volRatio = Number((state.marketMetrics?.volume_ratio_1h_vs_24h_avg as number) ?? 1);
    const peers = (state.marketMetrics?.cross_asset_live_peers as Array<{ tier?: string }>) || [];
    const elevatedPeers = peers.filter((p) => p.tier && p.tier !== 'Normal').length;

    const baseScoreJson = await riskScoringTool.invoke({
      zScore: zVal,
      volumeRatio: volRatio,
      elevatedPeers,
    });

    const activeThresholds = binanceCache.getThresholds();

    const res = await generateUnified(provider, ai, openRouterClient, {
      prompt: `You are the Risk Assessment agent. Evaluate severity, operational impact, alert escalation logic, and Optional Feedback Loop threshold tuning.
Symbol: ${state.symbol}
Quantitative Baseline Score: ${baseScoreJson}
Anomaly Findings: ${state.anomalySummary}
Market Findings: ${state.marketSummary}
News Findings: ${state.newsSummary}
Current Detector Thresholds: ${JSON.stringify(activeThresholds)}`,
      expectJson: true,
      jsonSchemaHint:
        '{"risk_level": "Low"|"Medium"|"High"|"Critical", "risk_score": number, "summary": string, "alert_action": string, "threshold_recommendation": string, "suggested_elevated_z": number, "suggested_high_z": number, "suggested_exit_z": number, "suggested_cooldown_minutes": number}',
      geminiConfig: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            risk_level: { type: Type.STRING, enum: ['Low', 'Medium', 'High', 'Critical'] },
            risk_score: { type: Type.NUMBER },
            summary: { type: Type.STRING, description: '2 sentence risk & severity evaluation' },
            alert_action: { type: Type.STRING, description: 'Recommended alert routing decision' },
            threshold_recommendation: {
              type: Type.STRING,
              description: 'Optional feedback loop guidance on whether to keep or tune detector thresholds',
            },
            suggested_elevated_z: { type: Type.NUMBER },
            suggested_high_z: { type: Type.NUMBER },
            suggested_exit_z: { type: Type.NUMBER },
            suggested_cooldown_minutes: { type: Type.NUMBER },
          },
          required: [
            'risk_level',
            'risk_score',
            'summary',
            'alert_action',
            'threshold_recommendation',
            'suggested_elevated_z',
            'suggested_high_z',
            'suggested_exit_z',
            'suggested_cooldown_minutes',
          ],
        },
      },
    });

    const parsed = JSON.parse(res.text || '{}') as {
      risk_level?: 'Low' | 'Medium' | 'High' | 'Critical';
      risk_score?: number;
      summary?: string;
      alert_action?: string;
      threshold_recommendation?: string;
      suggested_elevated_z?: number;
      suggested_high_z?: number;
      suggested_exit_z?: number;
      suggested_cooldown_minutes?: number;
    };

    const clampedScore = Math.round(Math.min(100, Math.max(0, Number(parsed.risk_score ?? 25))));
    const riskLevel = parsed.risk_level || (clampedScore >= 75 ? 'High' : clampedScore >= 40 ? 'Medium' : 'Low');

    const suggestedThresholds: ThresholdSuggestion = {
      elevated_z: Number(Math.min(8, Math.max(2, parsed.suggested_elevated_z ?? activeThresholds.elevated_z)).toFixed(2)),
      high_z: Number(Math.min(12, Math.max(3.5, parsed.suggested_high_z ?? activeThresholds.high_z)).toFixed(2)),
      exit_z: Number(Math.min(2.5, Math.max(0.8, parsed.suggested_exit_z ?? activeThresholds.exit_z)).toFixed(2)),
      cooldown_minutes: Math.round(Math.min(90, Math.max(10, parsed.suggested_cooldown_minutes ?? activeThresholds.cooldown_minutes))),
      rationale: parsed.threshold_recommendation || 'Maintain current z-score thresholds.',
    };

    stepCounter++;
    const entry: AgentTimelineEntry = {
      step: stepCounter,
      agent: 'Risk Assessment',
      status: 'completed',
      started_at: new Date(t0).toISOString(),
      completed_at: new Date().toISOString(),
      duration_ms: Date.now() - t0,
      tools_used: ['quantitative_risk_scorer', 'detector_threshold_evaluator'],
      summary: parsed.summary || `Assigned ${riskLevel} risk (${clampedScore}/100).`,
    };
    onProgress?.({ node: 'risk_assessment', timelineEntry: entry });

    return {
      riskLevel,
      riskScore: clampedScore,
      riskSummary: entry.summary,
      riskAlertAction: parsed.alert_action || 'Monitor live stream',
      thresholdRecommendation: suggestedThresholds.rationale,
      suggestedThresholds,
      timeline: [entry],
    };
  };

  const finalReportNode = async (state: GraphState) => {
    const t0 = Date.now();
    const res = await generateUnified(provider, ai, openRouterClient, {
      prompt: `You are synthesizing the Final Investigation Report for the Crypto Volatility Monitor dashboard.
Asset: ${state.symbol}
Risk Level: ${state.riskLevel} (${state.riskScore}/100)
Anomaly Investigator: ${state.anomalySummary}
Market Analyst: ${state.marketSummary} (${state.marketRegimeNote})
News Intelligence: ${state.newsSummary}
Risk Assessment: ${state.riskSummary}

Produce a clear headline, a crisp 3-4 sentence executive explanation suitable for a risk/monitoring desk (no trading advice), and 3 concrete monitoring actions.`,
      expectJson: true,
      jsonSchemaHint: '{"headline": string, "executive_summary": string, "recommended_actions": string[]}',
      geminiConfig: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            headline: { type: Type.STRING },
            executive_summary: { type: Type.STRING },
            recommended_actions: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['headline', 'executive_summary', 'recommended_actions'],
        },
      },
    });

    const parsed = JSON.parse(res.text || '{}') as {
      headline?: string;
      executive_summary?: string;
      recommended_actions?: string[];
    };

    stepCounter++;
    const entry: AgentTimelineEntry = {
      step: stepCounter,
      agent: 'Final Report',
      status: 'completed',
      started_at: new Date(t0).toISOString(),
      completed_at: new Date().toISOString(),
      duration_ms: Date.now() - t0,
      tools_used: ['report_synthesizer'],
      summary: parsed.headline || `${state.symbol} ${state.riskLevel} Risk Volatility Investigation Complete`,
    };
    onProgress?.({ node: 'final_report', timelineEntry: entry });

    return {
      headline: entry.summary,
      executiveSummary:
        parsed.executive_summary ||
        `${state.anomalySummary} ${state.marketSummary} ${state.riskSummary}`,
      recommendedActions: (parsed.recommended_actions || ['Continue live monitoring']).slice(0, 5),
      timeline: [entry],
    };
  };

  const actionsDispatchNode = async (state: GraphState) => {
    const t0 = Date.now();
    let dispatched = false;
    let detail = 'Telegram Bot not configured (set TELEGRAM_BOT_TOKEN & TELEGRAM_CHAT_ID in Secrets to enable instant Telegram alerts).';

    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    const chatId = process.env.TELEGRAM_CHAT_ID;

    if (botToken && chatId && (state.riskLevel === 'High' || state.riskLevel === 'Critical' || state.triggerType === 'alert')) {
      try {
        const messageText = [
          `*[${state.riskLevel.toUpperCase()} RISK]* ${state.symbol} (${state.riskScore}/100)`,
          state.headline,
          '',
          state.executiveSummary.slice(0, 600),
        ].join('\n');
        const tgRes = await fetch(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            text: messageText,
            parse_mode: 'Markdown',
          }),
          signal: AbortSignal.timeout(5000),
        });
        if (tgRes.ok) {
          dispatched = true;
          detail = `Dispatched ${state.riskLevel} alert report to Telegram chat.`;
        } else {
          detail = `Telegram API responded with HTTP ${tgRes.status}.`;
        }
      } catch (err: any) {
        detail = `Telegram delivery error: ${err?.message || 'network error'}`;
      }
    }

    stepCounter++;
    const entry: AgentTimelineEntry = {
      step: stepCounter,
      agent: 'Actions & Outputs',
      status: dispatched ? 'completed' : 'skipped',
      started_at: new Date(t0).toISOString(),
      completed_at: new Date().toISOString(),
      duration_ms: Date.now() - t0,
      tools_used: ['dashboard_emitter', 'telegram_webhook', 'firestore_ready'],
      summary: `Dashboard report ready for Firestore storage. ${detail}`,
    };
    onProgress?.({ node: 'actions_dispatch', timelineEntry: entry });

    return {
      telegramDispatched: dispatched,
      telegramDetail: detail,
      timeline: [entry],
    };
  };

  // Assemble the LangGraph StateGraph (Supervisor -> Parallel Specialists -> Risk Assessment -> Final Report -> Actions)
  const workflow = new StateGraph(InvestigationAnnotation)
    .addNode('supervisor', supervisorNode)
    .addNode('anomaly_investigator', anomalyInvestigatorNode)
    .addNode('market_analyst', marketAnalystNode)
    .addNode('news_intelligence', newsIntelligenceNode)
    .addNode('risk_assessment', riskAssessmentNode)
    .addNode('final_report', finalReportNode)
    .addNode('actions_dispatch', actionsDispatchNode)
    .addEdge(START, 'supervisor')
    .addConditionalEdges(
      'supervisor',
      (state: GraphState) => state.specialistNodes,
      ['anomaly_investigator', 'market_analyst', 'news_intelligence']
    )
    .addEdge('anomaly_investigator', 'risk_assessment')
    .addEdge('market_analyst', 'risk_assessment')
    .addEdge('news_intelligence', 'risk_assessment')
    .addEdge('risk_assessment', 'final_report')
    .addEdge('final_report', 'actions_dispatch')
    .addEdge('actions_dispatch', END);

  const compiledGraph = workflow.compile();

  const finalState = await compiledGraph.invoke({
    investigationId,
    symbol: params.symbol,
    triggerType: params.triggerType,
    alert: params.alert ?? null,
    startedAtMs,
    supervisorPlan: '',
    specialistNodes: ['anomaly_investigator', 'market_analyst'],
    activatedAgents: [],
    anomalyMetrics: {},
    anomalySummary: '',
    anomalySignificant: false,
    marketMetrics: {},
    marketSummary: '',
    marketRegimeNote: '',
    newsSummary: 'Skipped by Supervisor.',
    newsCatalysts: [],
    newsSources: [],
    riskSummary: '',
    riskLevel: 'Low',
    riskScore: 0,
    riskAlertAction: '',
    thresholdRecommendation: '',
    suggestedThresholds: null,
    headline: '',
    executiveSummary: '',
    recommendedActions: [],
    telegramDispatched: false,
    telegramDetail: '',
    timeline: [],
  });

  return {
    investigation_id: finalState.investigationId,
    symbol: finalState.symbol,
    trigger_type: finalState.triggerType,
    alert_id: finalState.alert?.id || 'manual_scan',
    headline: finalState.headline,
    risk_level: finalState.riskLevel,
    risk_score: finalState.riskScore,
    executive_summary: finalState.executiveSummary,
    supervisor_plan: finalState.supervisorPlan,
    activated_agents: finalState.activatedAgents,
    anomaly_findings: {
      summary: finalState.anomalySummary,
      is_statistically_significant: finalState.anomalySignificant,
      metrics: finalState.anomalyMetrics,
    },
    market_findings: {
      summary: finalState.marketSummary,
      regime_note: finalState.marketRegimeNote,
      metrics: finalState.marketMetrics,
    },
    news_findings: {
      summary: finalState.newsSummary,
      catalysts: finalState.newsCatalysts,
      sources: finalState.newsSources,
    },
    risk_findings: {
      summary: finalState.riskSummary,
      risk_level: finalState.riskLevel,
      risk_score: finalState.riskScore,
      alert_action: finalState.riskAlertAction,
    },
    recommended_actions: finalState.recommendedActions,
    threshold_recommendation: finalState.thresholdRecommendation,
    suggested_thresholds: finalState.suggestedThresholds,
    telegram_status: {
      dispatched: finalState.telegramDispatched,
      detail: finalState.telegramDetail,
    },
    timeline: finalState.timeline,
    total_duration_ms: Date.now() - startedAtMs,
    created_at: new Date().toISOString(),
  };
}
