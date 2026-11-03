import React from 'react';
import {
  Info,
  BookOpen,
  Cpu,
  Layers,
  ShieldAlert,
  GraduationCap,
  FileText,
  CheckCircle2,
  AlertTriangle,
  GitBranch,
} from 'lucide-react';

export const AboutMethodologyPage: React.FC = () => {
  return (
    <div className="space-y-8 max-w-5xl mx-auto">
      {/* Hero Header */}
      <div className="p-8 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-mono font-medium bg-cyan-500/10 text-cyan-400 border border-cyan-500/30">
          <GraduationCap size={14} />
          <span>RV College of Engineering • Stream Processing & Analytics</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-100 tracking-tight">
          System Architecture, Mathematical Foundations &amp; Literature
        </h1>
        <p className="text-sm text-slate-300 leading-relaxed max-w-3xl">
          An end-to-end distributed stream processing engine and anomaly detector designed to detect
          unusual volatility spikes on high-frequency cryptocurrency pairs (BTCUSDT, ETHUSDT, SOLUSDT)
          with zero look-ahead bias and bounded latency.
        </p>
      </div>

      {/* 1. Mathematical Formulas & Pipeline Formalism */}
      <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-6">
        <div className="flex items-center gap-2 text-cyan-400">
          <FileText size={18} />
          <h2 className="text-base font-bold text-slate-100">Mathematical Formulation &amp; Feature Engineering</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-mono">
          {/* Log Return */}
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
            <span className="text-cyan-400 font-bold">1. 1-Minute Log Return (r_t)</span>
            <div className="p-3 rounded bg-slate-900 border border-slate-800/80 text-sm text-slate-100">
              r_t = ln(Close_t / Close_t-1)
            </div>
            <p className="text-[11px] text-slate-400 font-sans">
              Gap-aware: Missing minutes from exchange outages produce NaN returns, preventing fictitious returns across gaps.
            </p>
          </div>

          {/* Realized Volatility */}
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
            <span className="text-cyan-400 font-bold">2. Realized Volatility (Window W)</span>
            <div className="p-3 rounded bg-slate-900 border border-slate-800/80 text-sm text-slate-100">
              σ_W = std(r_t-W+1 .. r_t)
            </div>
            <p className="text-[11px] text-slate-400 font-sans">
              Computed over 5m, 15m, 1h, and 24h rolling windows requiring at least 80% valid candles (min_valid_fraction = 0.8).
            </p>
          </div>

          {/* Annualization Factor */}
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
            <span className="text-cyan-400 font-bold">3. Annualization Factor</span>
            <div className="p-3 rounded bg-slate-900 border border-slate-800/80 text-sm text-slate-100">
              σ_ann = σ_1m × √(1440 × 365) ≈ σ_1m × 724.98
            </div>
            <p className="text-[11px] text-slate-400 font-sans">
              Scales 1-minute standard deviation to an annualised percentage representing continuous 24/7/365 crypto trading.
            </p>
          </div>

          {/* Parkinson High-Low Volatility */}
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
            <span className="text-cyan-400 font-bold">4. Parkinson Extreme-Value Volatility</span>
            <div className="p-3 rounded bg-slate-900 border border-slate-800/80 text-sm text-slate-100">
              σ_P = √[ (1 / 4 ln 2) × (1/N) ∑ ln(H_i / L_i)² ]
            </div>
            <p className="text-[11px] text-slate-400 font-sans">
              Garman &amp; Klass (1980) formulation utilizing extreme intrabar price swings for 5× higher statistical efficiency than close-to-close.
            </p>
          </div>
        </div>

        {/* Dynamic Baseline & Detector Algorithm */}
        <div className="p-5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3">
          <h3 className="text-sm font-bold text-slate-200">
            Stateful Anomaly Detection: Z-Score, Floors &amp; Hysteresis
          </h3>
          <p className="text-xs text-slate-300 leading-relaxed font-sans">
            Standard static deviation filters fail in crypto due to non-stationarity and volatility clustering.
            Our system implements an online stateful detector:
          </p>
          <div className="space-y-2 text-xs font-mono">
            <div className="p-2.5 rounded bg-slate-900 border border-slate-800 text-slate-200">
              <strong>Z-Score:</strong> z = (vol_15m - μ_24h) / σ_24h
            </div>
            <div className="p-2.5 rounded bg-slate-900 border border-slate-800 text-slate-200">
              <strong>Baseline Queue:</strong> 1440 points (previous 24 hours of 15m vol values, minimum 120 baseline points). Value appended only AFTER evaluation to strictly eliminate look-ahead bias.
            </div>
            <div className="p-2.5 rounded bg-slate-900 border border-slate-800 text-slate-200">
              <strong>Standard Deviation Floor:</strong> σ_baseline = max(σ_calc, 0.10 × μ_baseline). Prevents division-by-zero during artificially flat consolidation periods.
            </div>
            <div className="p-2.5 rounded bg-slate-900 border border-slate-800 text-slate-200">
              <strong>Absolute 15m Floor:</strong> BTC: 0.0010 (10 bp/min), ETH: 0.0012 (12 bp/min), SOL: 0.0015 (15 bp/min). Suppresses false alerts in dead-calm regimes.
            </div>
            <div className="p-2.5 rounded bg-slate-900 border border-slate-800 text-slate-200">
              <strong>Hysteresis &amp; Cooldown:</strong> When in an active episode, exit requires 5 consecutive minutes (exit_confirm_minutes) of z &lt; 1.5 or vol &lt; floor, followed by a mandatory 30-minute cooldown period.
            </div>
          </div>
        </div>

        {/* Tier Classification */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3.5 rounded-lg bg-emerald-950/20 border border-emerald-500/30 space-y-1">
            <span className="font-mono font-bold text-emerald-400">NORMAL TIER</span>
            <p className="text-slate-300 text-[11px]">z &lt; 3.0σ</p>
            <p className="text-slate-400 text-[11px]">Standard regime within ordinary intraday price fluctuations.</p>
          </div>
          <div className="p-3.5 rounded-lg bg-amber-950/20 border border-amber-500/30 space-y-1">
            <span className="font-mono font-bold text-amber-400">ELEVATED TIER</span>
            <p className="text-slate-300 text-[11px]">z &ge; 3.0σ (and vol &ge; floor)</p>
            <p className="text-slate-400 text-[11px]">Statistically anomalous acceleration in realized price dispersion.</p>
          </div>
          <div className="p-3.5 rounded-lg bg-rose-950/20 border border-rose-500/30 space-y-1">
            <span className="font-mono font-bold text-rose-400">HIGH SPIKE TIER</span>
            <p className="text-slate-300 text-[11px]">z &ge; 5.0σ (and vol &ge; floor)</p>
            <p className="text-slate-400 text-[11px]">Extreme market dislocation, severe liquidity stress, or sudden cascade.</p>
          </div>
        </div>
      </div>

      {/* 2. Limitations and Ethical Boundary */}
      <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
        <div className="flex items-center gap-2 text-amber-400">
          <ShieldAlert size={18} />
          <h2 className="text-base font-bold text-slate-100">Scope, Limitations &amp; Ethical Safeguards</h2>
        </div>

        <div className="space-y-3 text-xs text-slate-300 leading-relaxed font-sans">
          <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
            <strong className="text-slate-100 font-semibold">1. Descriptive Anomaly Detection, Not Causality:</strong>
            <p className="text-slate-400 text-[11px]">
              Events are labelled strictly by timestamps. The system does not assert external geopolitical, macro, or protocol causes.
            </p>
          </div>

          <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
            <strong className="text-slate-100 font-semibold">2. Window-Level Evidence Without Ground Truth Labels:</strong>
            <p className="text-slate-400 text-[11px]">
              Financial markets lack unambiguous objective ground-truth labels for &quot;anomalies&quot;. Our thresholds are benchmarked to empirical stylized facts rather than supervised labels.
            </p>
          </div>

          <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
            <strong className="text-slate-100 font-semibold">3. Strict Trading Disclaimer:</strong>
            <p className="text-slate-400 text-[11px]">
              This application is built for research, pipeline diagnostics, and academic demonstration. It does not predict future prices, generate buy/sell signals, or provide investment advice.
            </p>
          </div>
        </div>
      </div>

      {/* 3. Academic References */}
      <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
        <div className="flex items-center gap-2 text-cyan-400">
          <BookOpen size={18} />
          <h2 className="text-base font-bold text-slate-100">Academic &amp; Systems Literature</h2>
        </div>

        <ul className="space-y-3 text-xs font-mono text-slate-300">
          <li className="p-3 rounded-lg bg-slate-950 border border-slate-800">
            <strong className="text-cyan-300">Bollerslev, T. (1986).</strong> Generalized autoregressive conditional heteroskedasticity. <em>Journal of Econometrics</em>, 31(3), 307-327.
          </li>
          <li className="p-3 rounded-lg bg-slate-950 border border-slate-800">
            <strong className="text-cyan-300">Garman, M. B., &amp; Klass, M. J. (1980).</strong> On the estimation of security price volatilities from historical data. <em>Journal of Business</em>, 67-78.
          </li>
          <li className="p-3 rounded-lg bg-slate-950 border border-slate-800">
            <strong className="text-cyan-300">Cont, R. (2001).</strong> Empirical properties of asset returns: stylized facts and statistical issues. <em>Quantitative Finance</em>, 1(2), 223-236.
          </li>
          <li className="p-3 rounded-lg bg-slate-950 border border-slate-800">
            <strong className="text-cyan-300">Kreps, J., Narkhede, N., &amp; Rao, J. (2011).</strong> Kafka: A distributed messaging system for log processing. <em>NetDB</em>, 1-7.
          </li>
          <li className="p-3 rounded-lg bg-slate-950 border border-slate-800">
            <strong className="text-cyan-300">Akidau, T., et al. (2015).</strong> The Dataflow Model: A practical approach to balancing correctness, latency, and cost in massive-scale, unbounded, out-of-order data processing. <em>VLDB Endowment</em>, 8(12), 1792-1803.
          </li>
        </ul>
      </div>

      {/* 4. Project Team & Mentors */}
      <div className="p-6 rounded-xl bg-slate-900/80 border border-slate-800 shadow-xl space-y-4">
        <div className="flex items-center gap-2 text-cyan-400">
          <GraduationCap size={18} />
          <h2 className="text-base font-bold text-slate-100">Project Team &amp; Institutional Affiliation</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
            <span className="text-cyan-400 font-bold uppercase tracking-wider">Team 13 Students</span>
            <ul className="space-y-1 font-mono text-slate-200">
              <li>• Sumith S Shet</li>
              <li>• Yug Shivhare</li>
              <li>• Vaibhav S P</li>
            </ul>
          </div>

          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
            <span className="text-cyan-400 font-bold uppercase tracking-wider">Project Mentors</span>
            <ul className="space-y-1 font-mono text-slate-200">
              <li>• Dr. Vijayalakshmi M.N.</li>
              <li>• Dr. S. Anupama Kumar</li>
            </ul>
            <div className="text-[11px] text-slate-400 pt-1 font-sans">
              Department of Stream Processing and Analytics, RV College of Engineering, Bengaluru.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
