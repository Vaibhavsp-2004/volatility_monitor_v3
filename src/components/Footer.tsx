import React from 'react';
import { ShieldCheck, Database, Cpu, Terminal } from 'lucide-react';

export const Footer: React.FC = () => {
  return (
    <footer className="mt-16 border-t border-slate-800/80 bg-slate-950/60 py-8 px-4 sm:px-6">
      <div className="max-w-7xl mx-auto space-y-4">
        {/* Mandatory disclaimer banner */}
        <div className="p-3.5 rounded-lg bg-slate-900/80 border border-slate-800 text-center">
          <p className="text-xs sm:text-sm text-slate-300 font-medium tracking-wide">
            This application provides monitoring and anomaly detection of cryptocurrency volatility;
            it does not constitute price prediction or trading advice.
          </p>
        </div>

        {/* Project Meta, Architecture & Team */}
        <div className="flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-slate-400 pt-2">
          <div className="flex flex-wrap items-center justify-center md:justify-start gap-4">
            <span className="flex items-center gap-1.5 text-slate-300 font-medium">
              <span className="w-2 h-2 rounded-full bg-cyan-400"></span>
              RV College of Engineering
            </span>
            <span className="hidden sm:inline text-slate-700">•</span>
            <span>Stream Processing & Analytics (Team 13)</span>
            <span className="hidden sm:inline text-slate-700">•</span>
            <span>Batch (DuckDB) + Streaming (Kafka) Hybrid Pipeline</span>
          </div>

          <div className="text-slate-400 text-center md:text-right font-mono text-[11px]">
            Team: Sumith S Shet, Yug Shivhare, Vaibhav S P
          </div>
        </div>
      </div>
    </footer>
  );
};
