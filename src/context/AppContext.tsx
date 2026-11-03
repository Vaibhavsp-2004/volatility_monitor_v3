import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  AlertItem,
  CoinSymbol,
  ConnectionStatus,
  DataSourceMode,
  LiveStateSnapshot,
  PipelineHealth,
  TimeMode,
} from '../types';
import { api, getStoredValue, setStoredValue } from '../lib/api';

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
