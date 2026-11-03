import { TimeMode } from '../types';

export const EM_DASH = '—';

export function safeNum(
  val: number | null | undefined,
  formatFn?: (n: number) => string,
  fallback = EM_DASH
): string {
  if (val === null || val === undefined || Number.isNaN(val) || !Number.isFinite(val)) {
    return fallback;
  }
  return formatFn ? formatFn(val) : val.toString();
}

/**
 * Format price with coin-appropriate decimals:
 * BTC: 2 decimals, ETH: 2 decimals, SOL: 3 decimals, others: 2-4
 */
export function formatPrice(price: number | null | undefined, symbol?: string): string {
  if (price === null || price === undefined || !Number.isFinite(price)) {
    return EM_DASH;
  }
  const sym = symbol?.toUpperCase() || '';
  const decimals = sym.includes('SOL') ? 3 : 2;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(price);
}

/**
 * Format 1-minute standard deviation in basis points per minute:
 * value * 10000, e.g. 0.00033 -> "3.3 bp/min"
 */
export function formatBpMin(val: number | null | undefined, decimals = 1): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return EM_DASH;
  }
  const bp = val * 10000;
  return `${bp.toFixed(decimals)} bp/min`;
}

/**
 * Format percentage. E.g. 0.456 -> "45.6%" or from raw return
 */
export function formatPercent(
  val: number | null | undefined,
  decimals = 1,
  multiplier = 1,
  showPlus = false
): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return EM_DASH;
  }
  const num = val * multiplier;
  const prefix = showPlus && num > 0 ? '+' : '';
  return `${prefix}${num.toFixed(decimals)}%`;
}

/**
 * Format z-score to 2 decimals with optional + sign
 */
export function formatZScore(z: number | null | undefined, showPlus = true): string {
  if (z === null || z === undefined || !Number.isFinite(z)) {
    return EM_DASH;
  }
  const prefix = showPlus && z > 0 ? '+' : '';
  return `${prefix}${z.toFixed(2)}σ`;
}

/**
 * Formats a timestamp (unix seconds, ms, or ISO string)
 * respecting UTC or Local time, and always appends the zone label.
 */
export function formatTime(
  tsOrIso: number | string | Date | null | undefined,
  timeMode: TimeMode = 'UTC',
  formatType: 'time' | 'datetime' | 'date' = 'datetime'
): string {
  if (!tsOrIso) return EM_DASH;

  let d: Date;
  if (typeof tsOrIso === 'number') {
    if (tsOrIso > 1e14) {
      d = new Date(Math.floor(tsOrIso / 1000));
    } else if (tsOrIso > 1e11) {
      d = new Date(tsOrIso);
    } else {
      d = new Date(tsOrIso * 1000);
    }
  } else if (typeof tsOrIso === 'string') {
    const trimmed = tsOrIso.trim();
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      if (num > 1e14) {
        d = new Date(Math.floor(num / 1000));
      } else if (num > 1e11) {
        d = new Date(num);
      } else {
        d = new Date(num * 1000);
      }
    } else {
      d = new Date(trimmed);
    }
  } else {
    d = tsOrIso;
  }

  if (Number.isNaN(d.getTime())) return EM_DASH;

  const isUTC = timeMode === 'UTC';

  const pad = (n: number) => n.toString().padStart(2, '0');

  if (isUTC) {
    const yr = d.getUTCFullYear();
    const mo = pad(d.getUTCMonth() + 1);
    const day = pad(d.getUTCDate());
    const hr = pad(d.getUTCHours());
    const min = pad(d.getUTCMinutes());
    const sec = pad(d.getUTCSeconds());

    if (formatType === 'time') {
      return `${hr}:${min}:${sec} UTC`;
    }
    if (formatType === 'date') {
      return `${yr}-${mo}-${day} UTC`;
    }
    return `${yr}-${mo}-${day} ${hr}:${min}:${sec} UTC`;
  }

  // Local time
  // Get time zone abbreviation
  const tzAbbr =
    new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' })
      .formatToParts(d)
      .find((p) => p.type === 'timeZoneName')?.value || 'Local';

  const yr = d.getFullYear();
  const mo = pad(d.getMonth() + 1);
  const day = pad(d.getDate());
  const hr = pad(d.getHours());
  const min = pad(d.getMinutes());
  const sec = pad(d.getSeconds());

  if (formatType === 'time') {
    return `${hr}:${min}:${sec} ${tzAbbr}`;
  }
  if (formatType === 'date') {
    return `${yr}-${mo}-${day} ${tzAbbr}`;
  }
  return `${yr}-${mo}-${day} ${hr}:${min}:${sec} ${tzAbbr}`;
}

/**
 * Format relative time: "3s ago", "45s ago", "2m ago", "1h ago"
 */
export function formatRelativeTime(tsOrIso: number | string | Date | null | undefined): string {
  if (!tsOrIso) return EM_DASH;

  let tMs: number;
  if (typeof tsOrIso === 'number') {
    if (tsOrIso > 1e14) {
      tMs = Math.floor(tsOrIso / 1000);
    } else if (tsOrIso > 1e11) {
      tMs = tsOrIso;
    } else {
      tMs = tsOrIso * 1000;
    }
  } else if (typeof tsOrIso === 'string') {
    const trimmed = tsOrIso.trim();
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      tMs = num > 1e14 ? Math.floor(num / 1000) : num > 1e11 ? num : num * 1000;
    } else {
      tMs = new Date(trimmed).getTime();
    }
  } else {
    tMs = tsOrIso.getTime();
  }

  if (Number.isNaN(tMs)) return EM_DASH;

  const diffSec = Math.max(0, Math.floor((Date.now() - tMs) / 1000));

  if (diffSec < 5) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}
