import React from 'react';
import { Tier, Regime } from '../types';
import { ShieldCheck, AlertTriangle, Flame, ShieldAlert, Sparkles, TrendingUp } from 'lucide-react';

interface TierBadgeProps {
  tier: Tier | string | null | undefined;
  size?: 'sm' | 'md' | 'lg';
  showIcon?: boolean;
  className?: string;
}

export const TierBadge: React.FC<TierBadgeProps> = ({
  tier,
  size = 'md',
  showIcon = true,
  className = '',
}) => {
  const t = (tier || 'Normal') as Tier;

  const sizeClasses =
    size === 'sm'
      ? 'px-2 py-0.5 text-[11px] gap-1'
      : size === 'lg'
      ? 'px-3.5 py-1.5 text-sm gap-2 font-semibold'
      : 'px-2.5 py-1 text-xs gap-1.5 font-medium';

  const iconSize = size === 'sm' ? 12 : size === 'lg' ? 16 : 14;

  if (t === 'High') {
    return (
      <span
        className={`inline-flex items-center rounded-md font-mono tracking-tight border bg-rose-500/15 text-rose-400 border-rose-500/40 shadow-[0_0_12px_rgba(244,63,94,0.3)] animate-pulse ${sizeClasses} ${className}`}
        title="High Volatility Spike (z >= 5.0)"
      >
        {showIcon && <Flame size={iconSize} className="text-rose-400 shrink-0 fill-rose-500/30" />}
        <span>HIGH</span>
      </span>
    );
  }

  if (t === 'Elevated') {
    return (
      <span
        className={`inline-flex items-center rounded-md font-mono tracking-tight border bg-amber-500/15 text-amber-400 border-amber-500/40 shadow-[0_0_8px_rgba(245,158,11,0.2)] ${sizeClasses} ${className}`}
        title="Elevated Volatility (z >= 3.0)"
      >
        {showIcon && <AlertTriangle size={iconSize} className="text-amber-400 shrink-0" />}
        <span>ELEVATED</span>
      </span>
    );
  }

  // Normal
  return (
    <span
      className={`inline-flex items-center rounded-md font-mono tracking-tight border bg-emerald-500/15 text-emerald-400 border-emerald-500/30 ${sizeClasses} ${className}`}
      title="Normal Volatility (z < 3.0)"
    >
      {showIcon && <ShieldCheck size={iconSize} className="text-emerald-400 shrink-0" />}
      <span>NORMAL</span>
    </span>
  );
};

interface RegimeBadgeProps {
  regime: Regime | string | null | undefined;
  size?: 'sm' | 'md';
}

export const RegimeBadge: React.FC<RegimeBadgeProps> = ({ regime, size = 'sm' }) => {
  const r = (regime || 'Normal') as Regime;
  const sizeClasses = size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs';

  const configs: Record<Regime, { bg: string; text: string; border: string }> = {
    Low: { bg: 'bg-sky-500/15', text: 'text-sky-400', border: 'border-sky-500/30' },
    Normal: { bg: 'bg-emerald-500/15', text: 'text-emerald-400', border: 'border-emerald-500/30' },
    Elevated: { bg: 'bg-amber-500/15', text: 'text-amber-400', border: 'border-amber-500/30' },
    High: { bg: 'bg-orange-500/15', text: 'text-orange-400', border: 'border-orange-500/30' },
    Extreme: { bg: 'bg-rose-500/15', text: 'text-rose-400', border: 'border-rose-500/40' },
  };

  const cfg = configs[r] || configs.Normal;

  return (
    <span
      className={`inline-flex items-center rounded font-mono font-medium border ${cfg.bg} ${cfg.text} ${cfg.border} ${sizeClasses}`}
    >
      {r.toUpperCase()}
    </span>
  );
};
