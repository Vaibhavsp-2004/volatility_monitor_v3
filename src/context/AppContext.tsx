import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  AlertItem,
  CacheStatusSnapshot,
  CoinSymbol,
  ConnectionStatus,
  DataSourceMode,
  DetectorConfigLog,
  DetectorThresholds,
  InvestigationReportPayload,
  LiveStateSnapshot,
  PipelineHealth,
  SavedAlertRecord,
  SavedCacheSnapshot,
  SavedInvestigationRecord,
  TimeMode,
} from '../types';
import { api, getStoredValue, setStoredValue } from '../lib/api';
import { auth, googleAuthProvider } from '../lib/firebase';
import {
  ensureUserProfile,
  markInvestigationFeedbackApplied,
  saveAlertRecord,
  saveCacheSnapshotRecord,
  saveDetectorConfigLog,
  saveInvestigationRecord,
  subscribeUserAlerts,
  subscribeUserCacheSnapshots,
  subscribeUserDetectorConfigs,
  subscribeUserInvestigations,
} from '../lib/firestoreStore';

interface AppContextValue {
  timeMode: TimeMode;
  setTimeMode: (mode: TimeMode) => void;
  toggleTimeMode: () => void;
  theme: 'dark' | 'light';
  setTheme: (t: 'dark' | 'light') => void;
  toggleTheme: () => void;
  connectionStatus: ConnectionStatus;
  dataMode: DataSourceMode;
  setDataMode: (mode: DataSourceMode) => void;
  isDemoMode: boolean;
  toggleDemoMode: (val?: boolean) => void;
  backendUrl: string;
  updateBackendUrl: (url: string) => void;
  liveState: LiveStateSnapshot;
  pipelineHealth: PipelineHealth;
  latestAlert: AlertItem | null;
  clearLatestAlertToast: () => void;
  selectedCoin: CoinSymbol | 'ALL';
  setSelectedCoin: (coin: CoinSymbol | 'ALL') => void;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  showBackendUnreachableBanner: boolean;
  dismissBackendBanner: () => void;
  checkBackendConnection: () => Promise<boolean>;

  // 7-day Cache & Thresholds
  cacheStatus: CacheStatusSnapshot | null;
  refreshCacheStatus: () => Promise<void>;
  applyThresholds: (
    thresholds: Partial<Pick<DetectorThresholds, 'elevated_z' | 'high_z' | 'exit_z' | 'cooldown_minutes'>>,
    source: 'agent_feedback' | 'manual',
    note: string,
    investigationId?: string
  ) => Promise<DetectorThresholds | null>;

  // Firebase Auth & Firestore Persistence
  user: User | null;
  authReady: boolean;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  savedInvestigations: SavedInvestigationRecord[];
  savedAlerts: SavedAlertRecord[];
  cacheSnapshots: SavedCacheSnapshot[];
  detectorConfigLogs: DetectorConfigLog[];
  persistInvestigation: (report: InvestigationReportPayload) => Promise<void>;
  persistAlert: (alert: AlertItem) => Promise<void>;
  persistCacheSnapshot: (symbol: CoinSymbol) => Promise<void>;

  // Cross-page Alert -> Agent Investigation Handoff
  pendingInvestigationAlert: AlertItem | null;
  clearPendingInvestigationAlert: () => void;
  requestAgentInvestigation: (alert: AlertItem) => void;
  onNavigateToAgents?: () => void;
  registerNavigateToAgents: (fn: () => void) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [timeMode, setTimeModeState] = useState<TimeMode>(() => {
    return (getStoredValue('cvm_time_mode', 'UTC') as TimeMode) || 'UTC';
  });

  const [theme, setThemeState] = useState<'dark' | 'light'>(() => {
    return (getStoredValue('cvm_theme', 'dark') as 'dark' | 'light') || 'dark';
  });

  const [dataMode, setDataModeState] = useState<DataSourceMode>(api.getMode());
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>(api.getConnectionStatus());
  const [backendUrl, setBackendUrlState] = useState<string>(api.getBaseUrl());
  const [liveState, setLiveState] = useState<LiveStateSnapshot>(() => api.getLiveStateSync());
  const [pipelineHealth, setPipelineHealth] = useState<PipelineHealth>(() => ({
    kafka_ok: true,
    last_error: null,
    topics: {
      ticks: { messages: 0, last_message_age_s: null },
      vol: { messages: 0, last_message_age_s: null },
      alerts: { messages: 0, last_message_age_s: null },
    },
    avg_latency_ms: null,
    processor_stale: false,
    ws_clients: 1,
  }));

  const [latestAlert, setLatestAlert] = useState<AlertItem | null>(null);
  const [selectedCoin, setSelectedCoin] = useState<CoinSymbol | 'ALL'>('BTCUSDT');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showBackendUnreachableBanner, setShowBackendUnreachableBanner] = useState(false);

  // 7-day server cache state
  const [cacheStatus, setCacheStatus] = useState<CacheStatusSnapshot | null>(null);

  // Firebase Auth & Firestore state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [savedInvestigations, setSavedInvestigations] = useState<SavedInvestigationRecord[]>([]);
  const [savedAlerts, setSavedAlerts] = useState<SavedAlertRecord[]>([]);
  const [cacheSnapshots, setCacheSnapshots] = useState<SavedCacheSnapshot[]>([]);
  const [detectorConfigLogs, setDetectorConfigLogs] = useState<DetectorConfigLog[]>([]);

  const [pendingInvestigationAlert, setPendingInvestigationAlert] = useState<AlertItem | null>(null);
  const [navigateToAgentsFn, setNavigateToAgentsFn] = useState<(() => void) | undefined>(undefined);

  // Sync theme to <html> tag
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
      root.classList.remove('light');
    } else {
      root.classList.add('light');
      root.classList.remove('dark');
    }
    setStoredValue('cvm_theme', theme);
  }, [theme]);

  // Subscriptions to API live state
  useEffect(() => {
    const unsubLive = api.subscribeLive((st) => setLiveState({ ...st }));
    const unsubStatus = api.subscribeStatus((st) => setConnectionStatus(st));
    const unsubHealth = api.subscribeHealth((hl) => setPipelineHealth({ ...hl }));
    const unsubAlerts = api.subscribeAlerts((alt) => {
      setLatestAlert(alt);
    });

    return () => {
      unsubLive();
      unsubStatus();
      unsubHealth();
      unsubAlerts();
    };
  }, []);

  const refreshCacheStatus = useCallback(async () => {
    const st = await api.getCacheStatus();
    if (st) setCacheStatus(st);
  }, []);

  // Poll 7-day server cache status
  useEffect(() => {
    void refreshCacheStatus();
    const timer = setInterval(() => {
      void refreshCacheStatus();
    }, 10000);
    return () => clearInterval(timer);
  }, [refreshCacheStatus]);

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        try {
          await ensureUserProfile(nextUser);
        } catch (err) {
          console.error('Failed to ensure user profile:', err);
        }
      } else {
        setSavedInvestigations([]);
        setSavedAlerts([]);
        setCacheSnapshots([]);
        setDetectorConfigLogs([]);
      }
    });
    return () => unsub();
  }, []);

  // Firestore real-time subscriptions once authenticated
  useEffect(() => {
    if (!authReady || !user) return;
    const unsubInv = subscribeUserInvestigations(user.uid, setSavedInvestigations);
    const unsubAlerts = subscribeUserAlerts(user.uid, setSavedAlerts);
    const unsubSnaps = subscribeUserCacheSnapshots(user.uid, setCacheSnapshots);
    const unsubCfgs = subscribeUserDetectorConfigs(user.uid, setDetectorConfigLogs);

    return () => {
      unsubInv();
      unsubAlerts();
      unsubSnaps();
      unsubCfgs();
    };
  }, [authReady, user]);

  const signInWithGoogle = async () => {
    await signInWithPopup(auth, googleAuthProvider);
  };

  const signOutUser = async () => {
    await signOut(auth);
  };

  const persistInvestigation = async (report: InvestigationReportPayload) => {
    if (!user) return;
    await saveInvestigationRecord(user.uid, report);
  };

  const persistAlert = async (alert: AlertItem) => {
    if (!user) return;
    await saveAlertRecord(user.uid, alert);
  };

  const persistCacheSnapshot = async (symbol: CoinSymbol) => {
    if (!user || !cacheStatus) return;
    const symStatus = cacheStatus.symbols[symbol];
    if (!symStatus) return;
    await saveCacheSnapshotRecord(user.uid, symStatus, cacheStatus.window_days);
  };

  const applyThresholds = async (
    thresholds: Partial<Pick<DetectorThresholds, 'elevated_z' | 'high_z' | 'exit_z' | 'cooldown_minutes'>>,
    source: 'agent_feedback' | 'manual',
    note: string,
    investigationId?: string
  ) => {
    const updated = await api.updateDetectorThresholds(thresholds, source);
    await refreshCacheStatus();
    if (user && updated) {
      await saveDetectorConfigLog(user.uid, updated, note);
      if (investigationId) {
        await markInvestigationFeedbackApplied(user.uid, investigationId);
      }
    }
    return updated;
  };

  const setTimeMode = (mode: TimeMode) => {
    setTimeModeState(mode);
    setStoredValue('cvm_time_mode', mode);
  };

  const toggleTimeMode = () => {
    setTimeMode(timeMode === 'UTC' ? 'Local' : 'UTC');
  };

  const setTheme = (t: 'dark' | 'light') => {
    setThemeState(t);
  };

  const toggleTheme = () => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  };

  const setDataMode = (mode: DataSourceMode) => {
    setDataModeState(mode);
    api.setMode(mode);
    if (mode === 'fastapi') {
      api.checkHealth().then((res) => {
        if (!res.reachable) {
          setShowBackendUnreachableBanner(true);
        }
      });
    } else {
      setShowBackendUnreachableBanner(false);
    }
  };

  const toggleDemoMode = (val?: boolean) => {
    const nextVal = typeof val === 'boolean' ? val : dataMode !== 'demo';
    setDataMode(nextVal ? 'demo' : 'binance');
  };

  const updateBackendUrl = (url: string) => {
    setBackendUrlState(url);
    api.setBaseUrl(url);
  };

  const checkBackendConnection = async () => {
    const res = await api.checkHealth();
    if (!res.reachable) {
      setShowBackendUnreachableBanner(true);
      return false;
    }
    setShowBackendUnreachableBanner(false);
    return true;
  };

  const dismissBackendBanner = () => {
    setShowBackendUnreachableBanner(false);
  };

  const clearLatestAlertToast = () => {
    setLatestAlert(null);
  };

  const registerNavigateToAgents = useCallback((fn: () => void) => {
    setNavigateToAgentsFn(() => fn);
  }, []);

  const requestAgentInvestigation = (alert: AlertItem) => {
    setPendingInvestigationAlert(alert);
    navigateToAgentsFn?.();
  };

  const clearPendingInvestigationAlert = () => {
    setPendingInvestigationAlert(null);
  };

  return (
    <AppContext.Provider
      value={{
        timeMode,
        setTimeMode,
        toggleTimeMode,
        theme,
        setTheme,
        toggleTheme,
        connectionStatus,
        dataMode,
        setDataMode,
        isDemoMode: dataMode === 'demo',
        toggleDemoMode,
        backendUrl,
        updateBackendUrl,
        liveState,
        pipelineHealth,
        latestAlert,
        clearLatestAlertToast,
        selectedCoin,
        setSelectedCoin,
        settingsOpen,
        setSettingsOpen,
        showBackendUnreachableBanner,
        dismissBackendBanner,
        checkBackendConnection,
        cacheStatus,
        refreshCacheStatus,
        applyThresholds,
        user,
        authReady,
        signInWithGoogle,
        signOutUser,
        savedInvestigations,
        savedAlerts,
        cacheSnapshots,
        detectorConfigLogs,
        persistInvestigation,
        persistAlert,
        persistCacheSnapshot,
        pendingInvestigationAlert,
        clearPendingInvestigationAlert,
        requestAgentInvestigation,
        onNavigateToAgents: navigateToAgentsFn,
        registerNavigateToAgents,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
};
