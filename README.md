# Crypto Volatility Monitor

A high-performance, real-time cryptocurrency volatility monitor and spike anomaly detection dashboard built with React, TypeScript, Vite, and Tailwind CSS.

> **Academic Project:** RV College of Engineering, Stream Processing and Analytics (Team 13)  
> **Team Members:** Sumith S Shet, Yug Shivhare, Vaibhav S P  
> **Mentors:** Dr. Vijayalakshmi M.N. and Dr. S. Anupama Kumar  
> **Disclaimer:** *This application provides monitoring and anomaly detection of cryptocurrency volatility; it does not constitute price prediction or trading advice.*

---

## 🌟 Core Features

- **Live Volatility Monitor:**
  - Real-time tick & 1-minute closed candle streaming from Binance.
  - Multi-horizon realized volatility gauges (5m, 15m, 1h in basis points per minute: `val × 10,000`).
  - Parkinson extreme-value volatility estimator and EWMA (RiskMetrics standard $\lambda = 0.94$).
  - Synced 3-pane real-time charting (price, 15m vol vs 24h baseline mean, and Z-score).
  - Historical 60-log-bin hourly volatility distribution with median, p90, p99, and live NOW percentile marker.

- **Spike Detector & Episode Lifecycle:**
  - Stateful online baseline (1440 points = 24 hours of 15m realized volatility values).
  - Standard deviation floor ($10\%$ of baseline mean) and absolute volatility floors per asset.
  - Z-Score threshold breaches: Elevated ($z \ge 3.0$) and High ($z \ge 5.0$).
  - 5-minute exit hysteresis confirmation and 30-minute cooldown periods.
  - Episode consolidation and tier-escalation merging (Elevated $\to$ High).

- **Historical Explorer:**
  - Multi-timeframe OHLCV & realized volatility charts (1h, 1d, 1w, 1M, 1y) on a logarithmic scale.
  - Rolling volatility regimes (Low, Normal, Elevated, High, Extreme).
  - 7×24 Weekday vs Hour UTC volatility clustering heatmap.
  - Historical drawdown curve and maximum drawdown calculation.
  - Empirical return stylized facts (leptokurtic excess kurtosis $>120$, heavy-tail $>3\sigma$ events, and volatility clustering autocorrelation).

- **Intraday Event Study & Detector Simulator:**
  - Benchmark historical dates presets (`2020-03-10 to 2020-03-15`, `2021-05-17 to 2021-05-22`, `2022-05-07 to 2022-05-14`, `2022-11-06 to 2022-11-14`, and calm control `2022-12-19 to 2022-12-23`).
  - Interactive playback scrubber (1x, 10x, 60x, 600x) revealing prices, volatility, and dynamically firing detector alerts.

- **Cross-Asset Comparison:**
  - Normalized rolling volatility comparisons across BTC, ETH, and SOL on a single canvas.
  - 3×3 Pearson return correlation matrix (daily & hourly).
  - Pairwise rolling 30-day time-varying correlation.

- **Alerts Log & Audit Trail:**
  - Episode-grouped anomaly alerts with JSON payload inspection.
  - Filters by coin, tier, and free-text search.
  - Instant CSV export of filtered alert records.

- **Pipeline Diagnostics & Data Quality:**
  - Live visual flow diagram (Binance WS $\to$ Producer $\to$ Kafka $\to$ Processor $\to$ Alerts Sink $\to$ API $\to$ Dashboard).
  - Real-time ingestion latency, message throughput, and staleness detection.
  - Binance exchange outage gap verification.

---

## 🚀 Running Locally

### Prerequisites
- Node.js 20+ / 22+
- npm

### Installation & Launch
```bash
# 1. Install dependencies
npm install

# 2. Start Vite development server
npm run dev

# The app will be available at http://localhost:3000
```

### Pointing to the Live Backend
By default, the app runs in **Demo Mode** with a full synthetic stream reproducing the exact Binance and Kafka pipeline schemas.

To connect to a live FastAPI backend:
1. Start your backend:
   ```bash
   uvicorn backend.api.main:app --port 8000
   ```
2. In the dashboard top bar, click the **Settings** icon (⚙️).
3. Set the **FastAPI Backend Base URL** (e.g. `http://localhost:8000`).
4. Click **Test Backend Connection** to verify with `GET /health`.
5. Toggle from **Demo Mode** to **Live API**.

---

## 📚 Academic References

- **Bollerslev, T. (1986).** Generalized autoregressive conditional heteroskedasticity. *Journal of Econometrics*, 31(3), 307–327.
- **Garman, M. B., & Klass, M. J. (1980).** On the estimation of security price volatilities from historical data. *Journal of Business*, 67–78.
- **Cont, R. (2001).** Empirical properties of asset returns: stylized facts and statistical issues. *Quantitative Finance*, 1(2), 223–236.
- **Kreps, J., Narkhede, N., & Rao, J. (2011).** Kafka: A distributed messaging system for log processing. *NetDB*.
- **Akidau, T., et al. (2015).** The Dataflow Model: A practical approach to balancing correctness, latency, and cost in massive-scale, unbounded, out-of-order data processing. *VLDB Endowment*, 8(12), 1792–1803.
