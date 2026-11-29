import React, { useEffect, useState, useSyncExternalStore } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Flag,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Stethoscope,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type { FlagLensClient, FlagLensTabId, DiagnosticStatus, VariantResult } from './types';

export interface FlagLensOverlayProps {
  client: FlagLensClient;
  /** Start expanded (defaults to false; always toggleable via Ctrl+Shift+F or corner button) */
  defaultOpen?: boolean;
  /** Initial active tab */
  defaultTab?: FlagLensTabId;
  /** Optional external controlled trigger counter or callback when overrides change */
  onOverrideChange?: () => void;
}

function formatPct(value: number | null, digits = 1): string {
  if (value === null || Number.isNaN(value)) return '—';
  return `${(value * 100).toFixed(digits)}%`;
}

function formatSignedPct(value: number | null, digits = 1): string {
  if (value === null || Number.isNaN(value)) return '—';
  const pct = (value * 100).toFixed(digits);
  return value > 0 ? `+${pct}%` : `${pct}%`;
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso;
  }
}

function StatusLabel({ status }: { status: DiagnosticStatus }) {
  if (status === 'pass') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 whitespace-nowrap shrink-0">
        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
        Pass
      </span>
    );
  }
  if (status === 'warn') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400 whitespace-nowrap shrink-0">
        <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
        Warning
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-400 whitespace-nowrap shrink-0">
      <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
      Fail
    </span>
  );
}

function CredibleIntervalBar({ variant }: { variant: VariantResult }) {
  if (variant.isControl || variant.credibleIntervalLower === null || variant.credibleIntervalUpper === null) {
    return (
      <div className="text-xs text-slate-400 font-mono">
        Baseline reference (0.0% lift)
      </div>
    );
  }

  // Clamp scale to [-0.6, +1.6] for crisp visual comparison around zero
  const minBound = -0.6;
  const maxBound = 1.6;
  const span = maxBound - minBound;
  const toPct = (v: number) => Math.max(0, Math.min(100, ((v - minBound) / span) * 100));

  const zeroPos = toPct(0);
  const lowPos = toPct(variant.credibleIntervalLower);
  const highPos = toPct(variant.credibleIntervalUpper);
  const pointPos = variant.relativeLift !== null ? toPct(variant.relativeLift) : (lowPos + highPos) / 2;

  const barColor = variant.crossesZero
    ? 'bg-amber-400/80'
    : variant.credibleIntervalLower > 0
      ? 'bg-emerald-400'
      : 'bg-rose-400';

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
        <span>95% Credible Interval: [{formatSignedPct(variant.credibleIntervalLower)}, {formatSignedPct(variant.credibleIntervalUpper)}]</span>
        <span className={variant.crossesZero ? 'text-amber-300 font-semibold' : 'text-emerald-300 font-semibold'}>
          {variant.crossesZero ? 'Crosses 0%' : 'Clears 0%'}
        </span>
      </div>
      <div className="relative h-5 rounded bg-slate-900 border border-slate-800 overflow-hidden">
        {/* Zero line */}
        <div
          className="absolute top-0 bottom-0 w-px bg-slate-400/70 z-10"
          style={{ left: `${zeroPos}%` }}
          title="0% Lift Threshold"
        />
        {/* Interval range */}
        <div
          className={`absolute top-1.5 h-2 rounded-sm ${barColor}`}
          style={{
            left: `${lowPos}%`,
            width: `${Math.max(2, highPos - lowPos)}%`,
          }}
        />
        {/* Point estimate marker */}
        <div
          className="absolute top-1 w-1.5 h-3 rounded-xs bg-white z-20 -translate-x-1/2"
          style={{ left: `${pointPos}%` }}
        />
      </div>
      <div className="flex justify-between text-[10px] font-mono tabular-nums text-slate-500">
        <span>-60%</span>
        <span>0% (No effect)</span>
        <span>+160%</span>
      </div>
    </div>
  );
}

export function FlagLensOverlay({
  client,
  defaultOpen = false,
  defaultTab = 'flags',
  onOverrideChange,
}: FlagLensOverlayProps) {
  const store = client.__flagLensStore;
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);

  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [dockPosition, setDockPosition] = useState<'bottom' | 'right'>('bottom');
  const [activeTab, setActiveTab] = useState<FlagLensTabId>(defaultTab);
  const [expandedFixId, setExpandedFixId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [eventFilter, setEventFilter] = useState<'all' | 'exposure' | 'conversion' | 'override_muted'>('all');
  const [isFlushing, setIsFlushing] = useState(false);

  // Keyboard shortcut: Ctrl+Shift+F
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setIsOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Keep page bottom scrollable above bottom-docked drawer only while open
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const prevPadding = document.body.style.paddingBottom;
    if (isOpen && dockPosition === 'bottom') {
      document.body.style.paddingBottom = '360px';
    }
    return () => {
      document.body.style.paddingBottom = prevPadding;
    };
  }, [isOpen, dockPosition]);

  const handleCopySnippet = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      setCopiedId(null);
    }
  };

  const handleFlushEvents = async () => {
    setIsFlushing(true);
    try {
      await client.flushEvents();
    } finally {
      setIsFlushing(false);
    }
  };

  const handleOverrideFlag = (
    key: string,
    enabled: boolean,
    value: string | number | boolean | null,
    variant?: string
  ) => {
    store.setOverride(key, { enabled, value, variant });
    onOverrideChange?.();
  };

  const handleClearOverride = (key: string) => {
    store.clearOverride(key);
    onOverrideChange?.();
  };

  const handleClearAllOverrides = () => {
    store.clearAllOverrides();
    onOverrideChange?.();
  };

  const filteredEvents = snapshot.events.filter((evt) => {
    if (eventFilter === 'all') return true;
    return evt.kind === eventFilter;
  });

  const doctorIssues = snapshot.diagnostics.failedCount + snapshot.diagnostics.warningCount;

  return (
    <div
      className={
        isOpen && dockPosition === 'bottom'
          ? 'fixed inset-x-0 bottom-0 z-50 font-sans text-slate-100'
          : 'fixed bottom-4 right-4 z-50 font-sans text-slate-100'
      }
    >
      {/* Collapsed Corner Toggle Button */}
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label="Open FlagLens DevTools Overlay"
          className="flex items-center gap-3 px-4 py-2.5 rounded-lg bg-[#0B0F19] hover:bg-[#131A2A] text-slate-100 border border-slate-700/80 shadow-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
        >
          <span className="font-display font-semibold text-sm tracking-tight text-white">
            FlagLens
          </span>
          <span className="text-slate-600" aria-hidden="true">|</span>
          {snapshot.hasActiveOverrides ? (
            <span className="text-xs font-medium text-amber-300">
              Override Active
            </span>
          ) : doctorIssues > 0 ? (
            <span className="text-xs font-medium text-rose-400 tabular-nums">
              {doctorIssues} Wiring {doctorIssues === 1 ? 'Issue' : 'Issues'}
            </span>
          ) : (
            <span className="text-xs font-medium text-emerald-400 tabular-nums">
              5/5 Healthy
            </span>
          )}
          <kbd className="hidden sm:inline-block text-[11px] font-mono text-slate-400 bg-slate-800/90 px-1.5 py-0.5 rounded border border-slate-700">
            Ctrl+Shift+F
          </kbd>
        </button>
      )}

      {/* Expanded DevTools Drawer */}
      {isOpen && (
        <section
          aria-label="FlagLens DevTools Overlay"
          data-testid="flaglens-drawer"
          className={
            dockPosition === 'bottom'
              ? 'w-full h-[350px] flex flex-col bg-[#0B0F19] border-t border-slate-700/90 shadow-2xl overflow-hidden'
              : 'w-[min(94vw,540px)] h-[min(76vh,580px)] flex flex-col rounded-xl bg-[#0B0F19] border border-slate-800 shadow-2xl overflow-hidden'
          }
        >
          {/* Drawer Header */}
          <div className="flex items-center justify-between gap-4 px-5 py-2.5 bg-[#0F1624] border-b border-slate-800 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <span className="font-display text-sm font-bold tracking-tight text-white whitespace-nowrap shrink-0">
                FlagLens DevTools
              </span>
              <span className="text-slate-600" aria-hidden="true">/</span>
              <span className="text-xs font-mono text-slate-400 truncate">
                visitor: {snapshot.currentIdentifier ?? 'unidentified'}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setDockPosition((p) => (p === 'bottom' ? 'right' : 'bottom'))}
                className="hidden md:inline-flex items-center px-2.5 py-1 rounded text-[11px] font-medium text-slate-300 bg-slate-800/80 hover:bg-slate-700 border border-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {dockPosition === 'bottom' ? 'Dock Right' : 'Dock Bottom'}
              </button>
              <span className="hidden sm:inline text-[11px] font-mono text-slate-400">
                Ctrl+Shift+F
              </span>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close FlagLens DevTools"
                className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Override Active — Experiment Events Muted Guard Banner */}
          {snapshot.hasActiveOverrides && (
            <div
              role="status"
              data-testid="override-mute-banner"
              className="flex items-center justify-between gap-4 px-5 py-2 bg-amber-950/70 border-b border-amber-700/60 text-amber-200 text-xs shrink-0"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                <span className="font-semibold text-amber-100 whitespace-nowrap shrink-0">
                  Override Active — Experiment Events Muted
                </span>
                <span className="hidden lg:inline text-amber-200/80 truncate">
                  QA overrides live in sessionStorage; exposures and conversions are suppressed to protect Flagsmith metrics.
                </span>
              </div>
              <button
                type="button"
                onClick={handleClearAllOverrides}
                className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 font-medium border border-amber-500/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Clear Overrides
              </button>
            </div>
          )}

          {/* 4-Tab Navigation Bar */}
          <div
            role="tablist"
            aria-label="FlagLens DevTools Tabs"
            className="flex items-center gap-1 px-3 py-2 bg-[#0D1320] border-b border-slate-800 overflow-x-auto shrink-0"
          >
            {(
              [
                {
                  id: 'flags' as const,
                  label: 'Live Flags',
                  icon: Flag,
                  count: snapshot.flags.length,
                },
                {
                  id: 'events' as const,
                  label: 'Event Inspector',
                  icon: Activity,
                  count: snapshot.events.length,
                },
                {
                  id: 'doctor' as const,
                  label: 'Experiment Doctor',
                  icon: Stethoscope,
                  count: `${snapshot.diagnostics.passedCount}/5`,
                  alert: snapshot.diagnostics.failedCount > 0,
                },
                {
                  id: 'results' as const,
                  label: 'Bayesian Results',
                  icon: BarChart3,
                },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  type="button"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{tab.label}</span>
                  {'count' in tab && tab.count !== undefined && (
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        'alert' in tab && tab.alert
                          ? 'text-rose-400 font-semibold'
                          : isActive
                            ? 'text-slate-300'
                            : 'text-slate-500'
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Tab Panel Content */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {/* TAB 1: LIVE FLAGS & SAFE LOCAL OVERRIDES */}
            {activeTab === 'flags' && (
              <div className="space-y-3" role="tabpanel" aria-label="Live Flags and Local Overrides">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                  <span>
                    Evaluated from <code className="font-mono text-slate-300">{snapshot.config.apiUrl}</code>
                  </span>
                  <span className="font-mono tabular-nums">
                    {Object.keys(snapshot.overrides).length} override{Object.keys(snapshot.overrides).length === 1 ? '' : 's'}
                  </span>
                </div>

                {snapshot.flags.length === 0 ? (
                  <div className="py-10 text-center border border-slate-800 rounded-lg text-sm text-slate-400">
                    No flags evaluated yet. Initialize Flagsmith to inspect live flags.
                  </div>
                ) : (
                  <div className="border border-slate-800 rounded-lg divide-y divide-slate-800/80 bg-[#0F1624]">
                    {snapshot.flags.map((flag) => (
                      <div
                        key={flag.key}
                        className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-xs font-semibold text-white">
                              {flag.key}
                            </span>
                            {flag.variant && (
                              <span className="text-[11px] font-mono text-blue-300">
                                key: {flag.variant}
                              </span>
                            )}
                            {flag.isOverridden && (
                              <span className="text-[11px] font-medium text-amber-300">
                                · Overridden locally
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 text-xs text-slate-400 font-mono">
                            <span>enabled: {String(flag.enabled)}</span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">
                              value: {flag.value === null ? 'null' : JSON.stringify(flag.value)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {flag.availableVariants && flag.availableVariants.length > 0 ? (
                            <select
                              aria-label={`Override variant for ${flag.key}`}
                              value={String(flag.variant ?? flag.value ?? '')}
                              onChange={(e) => {
                                const nextVariant = e.target.value;
                                if (nextVariant === flag.originalVariant && flag.enabled === flag.originalEnabled) {
                                  handleClearOverride(flag.key);
                                } else {
                                  handleOverrideFlag(flag.key, true, nextVariant, nextVariant);
                                }
                              }}
                              className="bg-slate-900 border border-slate-700 text-slate-100 text-xs font-mono rounded-md px-2.5 py-1.5 focus-visible:outline-2 focus-visible:outline-blue-500 cursor-pointer"
                            >
                              {flag.availableVariants.map((v) => (
                                <option key={v} value={v}>
                                  {v}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <button
                              type="button"
                              aria-label={`Toggle ${flag.key}`}
                              onClick={() =>
                                handleOverrideFlag(flag.key, !flag.enabled, flag.value, flag.variant)
                              }
                              className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                flag.enabled
                                  ? 'bg-emerald-950/60 border-emerald-700/70 text-emerald-300 hover:bg-emerald-900/60'
                                  : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                              }`}
                            >
                              {flag.enabled ? 'Enabled' : 'Disabled'}
                            </button>
                          )}

                          {flag.isOverridden && (
                            <button
                              type="button"
                              aria-label={`Reset override for ${flag.key}`}
                              onClick={() => handleClearOverride(flag.key)}
                              className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                              title="Reset to Flagsmith value"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: REAL-TIME EVENT INSPECTOR */}
            {activeTab === 'events' && (
              <div className="space-y-3" role="tabpanel" aria-label="Real-Time Event Inspector">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0F1624] border border-slate-800">
                    {(
                      [
                        { id: 'all' as const, label: 'All' },
                        { id: 'exposure' as const, label: 'Exposures' },
                        { id: 'conversion' as const, label: 'Conversions' },
                        { id: 'override_muted' as const, label: 'Muted' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setEventFilter(f.id)}
                        className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          eventFilter === f.id
                            ? 'bg-slate-800 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleFlushEvents}
                      disabled={isFlushing}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isFlushing ? 'animate-spin' : ''}`} />
                      Flush Events
                    </button>
                    <button
                      type="button"
                      onClick={() => store.clearEvents()}
                      aria-label="Clear event log"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear
                    </button>
                  </div>
                </div>

                {filteredEvents.length === 0 ? (
                  <div className="py-10 px-4 text-center border border-slate-800 rounded-lg text-xs text-slate-400 space-y-1">
                    <p className="text-slate-200 font-medium">No events captured in this filter yet.</p>
                    <p>Interact with checkout to trigger getExperimentFlag exposures and checkout_completed conversions.</p>
                  </div>
                ) : (
                  <div className="border border-slate-800 rounded-lg divide-y divide-slate-800/80 bg-[#0F1624]">
                    {filteredEvents.map((evt) => {
                      const statusStyle =
                        evt.deliveryStatus === 'delivered_2xx'
                          ? 'text-emerald-400'
                          : evt.deliveryStatus === 'muted_override'
                            ? 'text-amber-300'
                            : evt.deliveryStatus === 'error'
                              ? 'text-rose-400'
                              : 'text-sky-300';

                      const statusText =
                        evt.deliveryStatus === 'delivered_2xx'
                          ? `HTTP ${evt.httpStatus ?? 200} Delivered`
                          : evt.deliveryStatus === 'muted_override'
                            ? 'Muted (Override)'
                            : evt.deliveryStatus === 'offline_buffered'
                              ? 'Buffered (Local Offline)'
                              : evt.deliveryStatus === 'error'
                                ? `Error${evt.httpStatus ? ` (${evt.httpStatus})` : ''}`
                                : 'Queued';

                      return (
                        <div key={evt.id} className="p-3 space-y-1.5">
                          <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                            <div className="flex items-center gap-2 font-mono">
                              <span className="text-slate-500 tabular-nums">{formatTime(evt.timestamp)}</span>
                              <span className="font-semibold text-white">{evt.eventName}</span>
                              {evt.featureName && (
                                <span className="text-blue-300">({evt.featureName})</span>
                              )}
                            </div>
                            <span className={`font-mono text-[11px] font-semibold ${statusStyle}`}>
                              {statusText}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 text-[11px] font-mono text-slate-400 flex-wrap">
                            <span>id: {evt.identifier ?? 'null'}</span>
                            <span aria-hidden="true">·</span>
                            <span className="text-slate-300 break-all">
                              {JSON.stringify(evt.payload)}
                            </span>
                          </div>

                          {(evt.mutedReason || evt.errorMessage) && (
                            <p
                              className={`text-[11px] ${
                                evt.mutedReason ? 'text-amber-300/90' : 'text-rose-300/90'
                              }`}
                            >
                              {evt.mutedReason ?? evt.errorMessage}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: EXPERIMENT DOCTOR (5 AUTOMATED WIRING CHECKS) */}
            {activeTab === 'doctor' && (
              <div className="space-y-3" role="tabpanel" aria-label="Experiment Doctor Diagnostics">
                <div className="flex items-center justify-between gap-4 px-3.5 py-2.5 rounded-lg bg-[#0F1624] border border-slate-800 text-xs">
                  <div className="space-y-0.5">
                    <p className="font-semibold text-white">
                      Automated Experiment Wiring Diagnostics
                    </p>
                    <p className="text-slate-400">
                      Real-time verification of identity stability, variant keys, self-hosted events URL, attribution alignment, and offline resilience.
                    </p>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <span
                      className={
                        snapshot.diagnostics.failedCount > 0
                          ? 'text-rose-400 font-semibold'
                          : snapshot.diagnostics.warningCount > 0
                            ? 'text-amber-400 font-semibold'
                            : 'text-emerald-400 font-semibold'
                      }
                    >
                      {snapshot.diagnostics.passedCount}/5 Passing
                    </span>
                  </div>
                </div>

                <div className="border border-slate-800 rounded-lg divide-y divide-slate-800/80 bg-[#0F1624]">
                  {snapshot.diagnostics.checks.map((check) => {
                    const isExpanded = expandedFixId === check.id || check.status !== 'pass';
                    return (
                      <div key={check.id} className="p-3.5 space-y-2">
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-white">
                                {check.title}
                              </span>
                            </div>
                            <p className="text-xs text-slate-300">{check.summary}</p>
                            <p className="text-[11px] text-slate-400 leading-relaxed">
                              {check.detail}
                            </p>
                          </div>
                          <StatusLabel status={check.status} />
                        </div>

                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedFixId(expandedFixId === check.id ? null : check.id)
                            }
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-400 hover:text-blue-300 cursor-pointer"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5" />
                            )}
                            {check.status === 'pass' ? 'Inspect verified snippet' : 'Exact fix snippet'}
                          </button>

                          {isExpanded && (
                            <div className="mt-2 relative rounded-md bg-[#070B12] border border-slate-800 p-3">
                              <button
                                type="button"
                                onClick={() => handleCopySnippet(check.id, check.fixSnippet)}
                                aria-label={`Copy fix snippet for ${check.title}`}
                                className="absolute top-2 right-2 inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
                              >
                                {copiedId === check.id ? (
                                  <>
                                    <Check className="w-3 h-3 text-emerald-400" />
                                    Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    Copy
                                  </>
                                )}
                              </button>
                              <pre className="text-[11px] font-mono text-slate-200 overflow-x-auto pr-16 leading-relaxed">
                                {check.fixSnippet}
                              </pre>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* TAB 4: LIVE BAYESIAN RESULTS DRAWER */}
            {activeTab === 'results' && (
              <div className="space-y-4" role="tabpanel" aria-label="Live Bayesian Results">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-white truncate">
                      {snapshot.results?.experimentName ?? 'Checkout CTA Layout Experiment'}
                    </h3>
                    <p className="text-xs text-slate-400 font-mono">
                      flag: {snapshot.results?.flagKey ?? 'checkout_cta_layout'} · metric: {snapshot.results?.metricName ?? 'checkout_completed'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {snapshot.results?.source === 'demo_snapshot' && (
                      <div className="flex items-center gap-1 p-0.5 rounded-md bg-[#0F1624] border border-slate-800">
                        <button
                          type="button"
                          onClick={() => store.setDemoScenario('winner')}
                          className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                            snapshot.demoScenario === 'winner'
                              ? 'bg-slate-800 text-emerald-300'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          Winner View
                        </button>
                        <button
                          type="button"
                          onClick={() => store.setDemoScenario('inconclusive')}
                          className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                            snapshot.demoScenario === 'inconclusive'
                              ? 'bg-slate-800 text-amber-300'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          Inconclusive View
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => store.fetchBayesianResults({ refresh: true })}
                      disabled={snapshot.resultsLoading}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${snapshot.resultsLoading ? 'animate-spin' : ''}`}
                      />
                      Refresh Results
                    </button>
                  </div>
                </div>

                {snapshot.results?.sourceNote && (
                  <p className="text-[11px] text-slate-400 bg-[#0F1624] border border-slate-800 rounded-md px-3 py-2">
                    {snapshot.results.sourceNote}
                  </p>
                )}

                {snapshot.results && (
                  <>
                    {/* Verdict Banner */}
                    <div
                      data-testid="bayesian-verdict-banner"
                      className={`flex items-center justify-between gap-3 px-4 py-3 rounded-lg border ${
                        snapshot.results.overallVerdict === 'Shippable Winner'
                          ? 'bg-emerald-950/40 border-emerald-700/60'
                          : snapshot.results.overallVerdict === 'Regression — Do Not Ship'
                            ? 'bg-rose-950/40 border-rose-700/60'
                            : 'bg-amber-950/40 border-amber-700/60'
                      }`}
                    >
                      <div className="space-y-0.5">
                        <div className="text-xs text-slate-300">Bayesian Decision Gate (95% Credible Interval)</div>
                        <div
                          className={`text-sm font-bold ${
                            snapshot.results.overallVerdict === 'Shippable Winner'
                              ? 'text-emerald-300'
                              : snapshot.results.overallVerdict === 'Regression — Do Not Ship'
                                ? 'text-rose-300'
                                : 'text-amber-300'
                          }`}
                        >
                          {snapshot.results.overallVerdict}
                        </div>
                      </div>
                      <div className="text-right font-mono text-xs tabular-nums text-slate-300">
                        <div>{snapshot.results.totalExposures.toLocaleString()} exposures</div>
                        <div className="text-[11px] text-slate-400">
                          {snapshot.results.source === 'live_proxy' ? 'Live Postgres API' : 'Local Preview Snapshot'}
                        </div>
                      </div>
                    </div>

                    {/* Variant Breakdown Rows */}
                    <div className="border border-slate-800 rounded-lg divide-y divide-slate-800/80 bg-[#0F1624]">
                      {snapshot.results.variants.map((variant) => (
                        <div key={variant.key} className="p-4 space-y-3">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <div>
                              <span className="text-xs font-semibold text-white">{variant.name}</span>
                              <span className="ml-2 text-[11px] font-mono text-slate-400">
                                ({variant.key})
                              </span>
                            </div>
                            <span
                              className={`text-xs font-semibold ${
                                variant.verdict === 'Shippable Winner'
                                  ? 'text-emerald-400'
                                  : variant.verdict === 'Inconclusive — Keep Running'
                                    ? 'text-amber-400'
                                    : variant.verdict === 'Regression — Do Not Ship'
                                      ? 'text-rose-400'
                                      : 'text-slate-400'
                              }`}
                            >
                              {variant.verdict}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
                            <div>
                              <div className="text-[11px] text-slate-400 font-sans">Exposures</div>
                              <div className="text-sm font-semibold text-white mt-0.5">
                                {variant.exposures.toLocaleString()}
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px] text-slate-400 font-sans">Conversion Rate</div>
                              <div className="text-sm font-semibold text-white mt-0.5">
                                {formatPct(variant.conversionRate, 1)}{' '}
                                <span className="text-[11px] text-slate-400 font-normal">
                                  ({variant.conversions})
                                </span>
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px] text-slate-400 font-sans">Relative Lift</div>
                              <div
                                className={`text-sm font-semibold mt-0.5 ${
                                  variant.relativeLift === null
                                    ? 'text-slate-400'
                                    : variant.relativeLift > 0
                                      ? 'text-emerald-400'
                                      : 'text-rose-400'
                                }`}
                              >
                                {formatSignedPct(variant.relativeLift, 1)}
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px] text-slate-400 font-sans">Win Probability</div>
                              <div className="text-sm font-semibold text-white mt-0.5">
                                {variant.isControl ? 'Baseline' : formatPct(variant.winProbability, 1)}
                              </div>
                            </div>
                          </div>

                          <CredibleIntervalBar variant={variant} />
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
