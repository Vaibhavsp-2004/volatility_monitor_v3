import React from 'react';
import { CoinSymbol } from '../types';

interface CoinChipProps {
  symbol: string;
  size?: 'sm' | 'md' | 'lg';
  active?: boolean;
  onClick?: () => void;
  showName?: boolean;
}

export const COIN_CONFIG: Record<
  string,
  { label: string; name: string; color: string; bg: string; border: string; glow: string }
> = {
  BTCUSDT: {
    label: 'BTC',
    name: 'Bitcoin',
    color: '#f7931a',
    bg: 'rgba(247, 147, 26, 0.12)',
    border: 'rgba(247, 147, 26, 0.35)',
    glow: 'rgba(247, 147, 26, 0.25)',
  },
  ETHUSDT: {
    label: 'ETH',
    name: 'Ethereum',
    color: '#a78bfa',
    bg: 'rgba(167, 139, 250, 0.12)',
    border: 'rgba(167, 139, 250, 0.35)',
    glow: 'rgba(167, 139, 250, 0.25)',
  },
  SOLUSDT: {
    label: 'SOL',
    name: 'Solana',
    color: '#2dd4bf',
    bg: 'rgba(45, 212, 191, 0.12)',
    border: 'rgba(45, 212, 191, 0.35)',
    glow: 'rgba(45, 212, 191, 0.25)',
  },
};

export const CoinChip: React.FC<CoinChipProps> = ({
  symbol,
  size = 'md',
  active,
  onClick,
  showName = false,
}) => {
  const cfg = COIN_CONFIG[symbol.toUpperCase()] || {
    label: symbol.replace('USDT', ''),
    name: symbol,
    color: '#94a3b8',
    bg: 'rgba(148, 163, 184, 0.1)',
    border: 'rgba(148, 163, 184, 0.25)',
    glow: 'transparent',
  };

  const sizeClasses =
    size === 'sm'
      ? 'px-2 py-0.5 text-xs'
      : size === 'lg'
      ? 'px-3.5 py-1.5 text-sm font-semibold'
      : 'px-2.5 py-1 text-xs font-medium';

  return (
    <button
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-md transition-all ${sizeClasses} ${
        onClick ? 'cursor-pointer hover:opacity-90' : 'cursor-default'
      } ${active ? 'ring-2' : ''}`}
      style={{
        backgroundColor: cfg.bg,
        color: cfg.color,
        border: `1px solid ${cfg.border}`,
        boxShadow: active ? `0 0 12px ${cfg.glow}` : undefined,
      }}
    >
      <span
        className="w-1.5 h-1.5 rounded-full shrink-0"
        style={{ backgroundColor: cfg.color }}
      />
      <span className="font-mono font-bold tracking-tight">{cfg.label}</span>
      {showName && (
        <span className="text-slate-400 dark:text-slate-500 font-sans font-normal text-[11px] ml-0.5">
          {cfg.name}
        </span>
      )}
    </button>
  );
};
