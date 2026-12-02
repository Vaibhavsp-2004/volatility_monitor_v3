import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  AlertItem,
  CacheSymbolStatus,
  CoinSymbol,
  DetectorConfigLog,
  DetectorThresholds,
  InvestigationReportPayload,
  SavedAlertRecord,
  SavedCacheSnapshot,
  SavedInvestigationRecord,
} from '../types';

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || `doc_${Date.now()}`;
}

export async function ensureUserProfile(user: User): Promise<void> {
  const profilePath = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const existingSnap = await getDoc(ref);
    const displayName = (user.displayName || user.email?.split('@')[0] || 'Analyst').slice(0, 120);
    const photoURL = (user.photoURL || '').slice(0, 500);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        ...(photoURL ? { photoURL } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        ...(photoURL ? { photoURL } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, profilePath);
  }
}

export async function saveAlertRecord(userId: string, alert: AlertItem): Promise<void> {
  const alertId = sanitizeId(alert.id);
  const path = `users/${userId}/alerts/${alertId}`;
  try {
    const sym: CoinSymbol =
      alert.symbol === 'ETHUSDT' || alert.symbol === 'SOLUSDT' ? alert.symbol : 'BTCUSDT';
    await setDoc(doc(db, 'users', userId, 'alerts', alertId), {
      userId,
      alertId,
      symbol: sym,
      tier: alert.tier,
      time: alert.time.slice(0, 64),
      episodeStart: (alert.episode_start || alert.time).slice(0, 64),
      vol15m: Number(alert.vol_15m ?? 0),
      baselineMean: Number(alert.baseline_mean ?? 0),
      baselineStd: Number(alert.baseline_std ?? 0),
      z: Number(alert.z ?? 0),
      reason: (alert.reason || '').slice(0, 500),
      escalated: Boolean(alert.escalated),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveInvestigationRecord(
  userId: string,
  report: InvestigationReportPayload
): Promise<string> {
  const investigationId = sanitizeId(report.investigation_id);
  const path = `users/${userId}/investigations/${investigationId}`;
  try {
    const activatedAgents = (report.activated_agents.length ? report.activated_agents : ['supervisor'])
      .slice(0, 4)
      .map((s) => String(s).slice(0, 64));
    const recommendedActions = (report.recommended_actions || [])
      .slice(0, 10)
      .map((s) => String(s).slice(0, 300));

    await setDoc(doc(db, 'users', userId, 'investigations', investigationId), {
      userId,
      investigationId,
      symbol: report.symbol,
      triggerType: report.trigger_type,
      alertId: (report.alert_id || 'manual_scan').slice(0, 128),
      riskLevel: report.risk_level,
      riskScore: Math.min(100, Math.max(0, Number(report.risk_score || 0))),
      headline: (report.headline || '').slice(0, 240),
      executiveSummary: (report.executive_summary || '').slice(0, 2000),
      supervisorPlan: (report.supervisor_plan || '').slice(0, 1000),
      activatedAgents,
      anomalySummary: (report.anomaly_findings?.summary || '').slice(0, 1500),
      marketSummary: (report.market_findings?.summary || '').slice(0, 1500),
      newsSummary: (report.news_findings?.summary || '').slice(0, 1500),
      riskSummary: (report.risk_findings?.summary || '').slice(0, 1500),
      recommendedActions,
      thresholdRecommendation: (report.threshold_recommendation || '').slice(0, 500),
      feedbackApplied: false,
      telegramDispatched: Boolean(report.telegram_status?.dispatched),
      timelineSteps: Math.min(20, Math.max(1, report.timeline?.length || 1)),
      totalDurationMs: Math.max(0, Number(report.total_duration_ms || 0)),
      createdAt: serverTimestamp(),
    });
    return investigationId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function markInvestigationFeedbackApplied(
  userId: string,
  investigationId: string
): Promise<void> {
  const safeId = sanitizeId(investigationId);
  const path = `users/${userId}/investigations/${safeId}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'investigations', safeId), {
      feedbackApplied: true,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveCacheSnapshotRecord(
  userId: string,
  symStatus: CacheSymbolStatus,
  windowDays: number
): Promise<void> {
  const snapshotId = sanitizeId(`snap_${symStatus.symbol}_${Date.now()}`);
  const path = `users/${userId}/cacheSnapshots/${snapshotId}`;
  try {
    await setDoc(doc(db, 'users', userId, 'cacheSnapshots', snapshotId), {
      userId,
      snapshotId,
      symbol: symStatus.symbol,
      windowDays: Math.min(30, Math.max(1, windowDays)),
      candleCount: Math.max(0, symStatus.candle_count),
      firstTime: Number(symStatus.first_time ?? 0),
      lastTime: Number(symStatus.last_time ?? 0),
      latestClose: Number(symStatus.latest_close ?? 0),
      avgVol15mBp: Number(symStatus.avg_vol_15m_bp ?? 0),
      p95Vol15mBp: Number(symStatus.p95_vol_15m_bp ?? 0),
      maxZ: Number(symStatus.max_z ?? 0),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveDetectorConfigLog(
  userId: string,
  thresholds: DetectorThresholds,
  note: string
): Promise<void> {
  const configId = sanitizeId(`cfg_${Date.now()}`);
  const path = `users/${userId}/detectorConfigs/${configId}`;
  try {
    await setDoc(doc(db, 'users', userId, 'detectorConfigs', configId), {
      userId,
      configId,
      elevatedZ: thresholds.elevated_z,
      highZ: thresholds.high_z,
      exitZ: thresholds.exit_z,
      cooldownMinutes: thresholds.cooldown_minutes,
      source: thresholds.source,
      note: note.slice(0, 300),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

function getCreatedAtMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'object' && val !== null && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'number') return val;
  return 0;
}

export function subscribeUserInvestigations(
  userId: string,
  onData: (items: SavedInvestigationRecord[]) => void
): Unsubscribe {
  const path = `users/${userId}/investigations`;
  const q = query(
    collection(db, 'users', userId, 'investigations'),
    where('userId', '==', userId),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as SavedInvestigationRecord)
        .sort((a, b) => getCreatedAtMs(b.createdAt) - getCreatedAtMs(a.createdAt))
        .slice(0, 25);
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeUserAlerts(
  userId: string,
  onData: (items: SavedAlertRecord[]) => void
): Unsubscribe {
  const path = `users/${userId}/alerts`;
  const q = query(
    collection(db, 'users', userId, 'alerts'),
    where('userId', '==', userId),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as SavedAlertRecord)
        .sort((a, b) => getCreatedAtMs(b.createdAt) - getCreatedAtMs(a.createdAt))
        .slice(0, 50);
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeUserCacheSnapshots(
  userId: string,
  onData: (items: SavedCacheSnapshot[]) => void
): Unsubscribe {
  const path = `users/${userId}/cacheSnapshots`;
  const q = query(
    collection(db, 'users', userId, 'cacheSnapshots'),
    where('userId', '==', userId),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as SavedCacheSnapshot)
        .sort((a, b) => getCreatedAtMs(b.createdAt) - getCreatedAtMs(a.createdAt))
        .slice(0, 15);
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeUserDetectorConfigs(
  userId: string,
  onData: (items: DetectorConfigLog[]) => void
): Unsubscribe {
  const path = `users/${userId}/detectorConfigs`;
  const q = query(
    collection(db, 'users', userId, 'detectorConfigs'),
    where('userId', '==', userId),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as DetectorConfigLog)
        .sort((a, b) => getCreatedAtMs(b.createdAt) - getCreatedAtMs(a.createdAt))
        .slice(0, 15);
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}
