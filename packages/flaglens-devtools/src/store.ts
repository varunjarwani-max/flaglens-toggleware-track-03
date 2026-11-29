import type { IFlags, IFlagsmithFeature, IFlagsmithValue } from '@flagsmith/flagsmith/types';
import { evaluateExperimentDiagnostics, normalizeExperimentResults } from './diagnostics';
import type {
  DeliveryStatus,
  DiagnosticReport,
  EvaluatedFlagRecord,
  EventKind,
  ExperimentResultsData,
  FlagLensConfigSnapshot,
  FlagLensEventRecord,
  FlagOverride,
} from './types';

const DEFAULT_OVERRIDES_KEY = 'flaglens_overrides_v1';
const OBSERVED_IDS_KEY = 'flaglens_observed_visitor_ids_v1';

type Listener = () => void;

export interface FlagLensStoreSnapshot {
  config: FlagLensConfigSnapshot;
  currentIdentifier: string | null;
  observedIdentifiers: string[];
  flags: EvaluatedFlagRecord[];
  overrides: Record<string, FlagOverride>;
  hasActiveOverrides: boolean;
  events: FlagLensEventRecord[];
  diagnostics: DiagnosticReport;
  results: ExperimentResultsData | null;
  resultsLoading: boolean;
  resultsError: string | null;
  demoScenario: 'winner' | 'inconclusive';
}

function safeSessionGet(key: string): string | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSessionSet(key: string, value: string): void {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    window.sessionStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function buildDemoBayesianSnapshot(
  experimentId: number,
  scenario: 'winner' | 'inconclusive',
  sourceNote?: string
): ExperimentResultsData {
  if (scenario === 'inconclusive') {
    return normalizeExperimentResults(
      {
        id: experimentId,
        name: 'Checkout CTA Layout (Early Sample — N=96)',
        feature_name: 'checkout_cta_layout',
        metric_name: 'checkout_completed',
        status: 'running',
        refreshed_at: new Date().toISOString(),
        variants: [
          {
            variant_key: 'control',
            name: 'Standard Single-Column Checkout',
            is_control: true,
            exposures: 49,
            conversions: 6,
            conversion_rate: 6 / 49,
          },
          {
            variant_key: 'variant_trust_bar',
            name: 'Compact Checkout with Instant Trust Summary',
            is_control: false,
            exposures: 47,
            conversions: 7,
            conversion_rate: 7 / 47,
            relative_lift: 0.216,
            win_probability: 0.642,
            credible_interval_95: [-0.34, 0.91],
          },
        ],
      },
      experimentId,
      'demo_snapshot',
      sourceNote ??
        'Preview snapshot (local Flagsmith Management API not detected on :8000). Run `make demo` to stream live Postgres results.'
    );
  }

  return normalizeExperimentResults(
    {
      id: experimentId,
      name: 'Checkout CTA Layout (400 Seeded Sessions)',
      feature_name: 'checkout_cta_layout',
      metric_name: 'checkout_completed',
      status: 'running',
      refreshed_at: new Date().toISOString(),
      variants: [
        {
          variant_key: 'control',
          name: 'Standard Single-Column Checkout',
          is_control: true,
          exposures: 204,
          conversions: 24,
          conversion_rate: 24 / 204,
        },
        {
          variant_key: 'variant_trust_bar',
          name: 'Compact Checkout with Instant Trust Summary',
          is_control: false,
          exposures: 196,
          conversions: 41,
          conversion_rate: 41 / 196,
          relative_lift: 0.778,
          win_probability: 0.986,
          credible_interval_95: [0.142, 1.485],
        },
      ],
    },
    experimentId,
    'demo_snapshot',
    sourceNote ??
      'Preview snapshot matching `scripts/seed_demo.py` (N=400). Start local Flagsmith Docker + set `FLAGSMITH_MANAGEMENT_API_KEY` for live Postgres readouts.'
  );
}

export class FlagLensStore {
  private listeners = new Set<Listener>();
  private storageKey: string;
  private variantCatalog: Record<string, string[]>;
  private rawFlags: IFlags = {};
  private overrides: Record<string, FlagOverride> = {};
  private events: FlagLensEventRecord[] = [];
  private currentIdentifier: string | null = null;
  private observedIdentifiers: string[] = [];
  private config: FlagLensConfigSnapshot;
  private results: ExperimentResultsData | null = null;
  private resultsLoading = false;
  private resultsError: string | null = null;
  private demoScenario: 'winner' | 'inconclusive' = 'winner';
  private snapshotCache: FlagLensStoreSnapshot | null = null;

  constructor(params: {
    storageKey?: string;
    variantCatalog?: Record<string, string[]>;
    config?: Partial<FlagLensConfigSnapshot>;
  }) {
    this.storageKey = params.storageKey ?? DEFAULT_OVERRIDES_KEY;
    this.variantCatalog = params.variantCatalog ?? {};
    this.config = {
      environmentKey: params.config?.environmentKey ?? '',
      apiUrl: params.config?.apiUrl ?? 'http://localhost:8000/api/v1/',
      eventsApiUrl: params.config?.eventsApiUrl ?? null,
      enableEvents: params.config?.enableEvents ?? false,
      hasDefaultFlagHandler: params.config?.hasDefaultFlagHandler ?? false,
      defaultFlagsCount: params.config?.defaultFlagsCount ?? 0,
      proxyBasePath: params.config?.proxyBasePath ?? '/api/flagsmith-proxy',
      experimentId: params.config?.experimentId ?? 1,
    };

    this.loadPersistedState();
    this.results = buildDemoBayesianSnapshot(this.config.experimentId, this.demoScenario);
  }

  private loadPersistedState(): void {
    const rawOverrides = safeSessionGet(this.storageKey);
    if (rawOverrides) {
      try {
        const parsed = JSON.parse(rawOverrides) as Record<string, FlagOverride>;
        if (parsed && typeof parsed === 'object') {
          this.overrides = parsed;
        }
      } catch {
        this.overrides = {};
      }
    }

    const rawIds = safeSessionGet(OBSERVED_IDS_KEY);
    if (rawIds) {
      try {
        const parsed = JSON.parse(rawIds) as string[];
        if (Array.isArray(parsed)) {
          this.observedIdentifiers = parsed.filter((x) => typeof x === 'string' && x.length > 0);
        }
      } catch {
        this.observedIdentifiers = [];
      }
    }
  }

  private persistOverrides(): void {
    safeSessionSet(this.storageKey, JSON.stringify(this.overrides));
  }

  private persistObservedIds(): void {
    safeSessionSet(OBSERVED_IDS_KEY, JSON.stringify(this.observedIdentifiers));
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private emit(): void {
    this.snapshotCache = null;
    for (const listener of this.listeners) {
      listener();
    }
  }

  updateConfig(partial: Partial<FlagLensConfigSnapshot>): void {
    this.config = { ...this.config, ...partial };
    this.emit();
  }

  setVariantCatalog(catalog: Record<string, string[]>): void {
    this.variantCatalog = { ...this.variantCatalog, ...catalog };
    this.emit();
  }

  recordIdentifier(identifier: string | null | undefined): void {
    if (!identifier) {
      this.currentIdentifier = null;
      this.emit();
      return;
    }
    this.currentIdentifier = identifier;
    if (!this.observedIdentifiers.includes(identifier)) {
      this.observedIdentifiers = [...this.observedIdentifiers, identifier];
      this.persistObservedIds();
    }
    this.emit();
  }

  resetObservedIdentifiers(stableIdentifier: string): void {
    this.currentIdentifier = stableIdentifier;
    this.observedIdentifiers = [stableIdentifier];
    this.persistObservedIds();
    this.emit();
  }

  setRawFlags(flags: IFlags): void {
    this.rawFlags = { ...flags };
    this.emit();
  }

  getOverrides(): Record<string, FlagOverride> {
    return this.overrides;
  }

  hasActiveOverrides(): boolean {
    return Object.keys(this.overrides).length > 0;
  }

  setOverride(
    key: string,
    override: { enabled: boolean; value: IFlagsmithValue; variant?: string }
  ): void {
    this.overrides = {
      ...this.overrides,
      [key]: {
        enabled: override.enabled,
        value: override.value,
        variant: override.variant,
        updatedAt: new Date().toISOString(),
      },
    };
    this.persistOverrides();
    this.emit();
  }

  clearOverride(key: string): void {
    if (!(key in this.overrides)) return;
    const next = { ...this.overrides };
    delete next[key];
    this.overrides = next;
    this.persistOverrides();
    this.emit();
  }

  clearAllOverrides(): void {
    if (Object.keys(this.overrides).length === 0) return;
    this.overrides = {};
    this.persistOverrides();
    this.emit();
  }

  getEffectiveFlag(key: string, rawFlag?: IFlagsmithFeature | null): IFlagsmithFeature | null {
    const base = rawFlag ?? this.rawFlags[key] ?? null;
    const override = this.overrides[key];
    if (!override) return base;

    return {
      ...(base ?? {}),
      enabled: override.enabled,
      value: override.value,
      variant: override.variant ?? (typeof override.value === 'string' ? override.value : base?.variant),
      reason: 'FLAGLENS_LOCAL_OVERRIDE',
    };
  }

  getEffectiveFlags(): IFlags {
    const merged: IFlags = { ...this.rawFlags };
    for (const [key, override] of Object.entries(this.overrides)) {
      const base = merged[key];
      merged[key] = {
        ...(base ?? {}),
        enabled: override.enabled,
        value: override.value,
        variant: override.variant ?? (typeof override.value === 'string' ? override.value : base?.variant),
        reason: 'FLAGLENS_LOCAL_OVERRIDE',
      };
    }
    return merged;
  }

  recordEvent(entry: {
    kind: EventKind;
    eventName: string;
    featureName?: string;
    identifier: string | null;
    payload: Record<string, unknown>;
    deliveryStatus: DeliveryStatus;
    httpStatus?: number;
    errorMessage?: string;
    mutedReason?: string;
  }): FlagLensEventRecord {
    const record: FlagLensEventRecord = {
      id: `evt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      ...entry,
    };
    this.events = [record, ...this.events].slice(0, 120);
    this.emit();
    return record;
  }

  updateQueuedEventsDelivery(status: DeliveryStatus, httpStatus?: number, errorMessage?: string): void {
    let changed = false;
    this.events = this.events.map((evt) => {
      if (evt.deliveryStatus === 'queued') {
        changed = true;
        return { ...evt, deliveryStatus: status, httpStatus, errorMessage };
      }
      return evt;
    });
    if (changed) {
      this.emit();
    }
  }

  clearEvents(): void {
    this.events = [];
    this.emit();
  }

  setDemoScenario(scenario: 'winner' | 'inconclusive'): void {
    this.demoScenario = scenario;
    if (!this.results || this.results.source === 'demo_snapshot') {
      this.results = buildDemoBayesianSnapshot(this.config.experimentId, scenario);
    }
    this.emit();
  }

  async fetchBayesianResults(options?: { refresh?: boolean; experimentId?: number }): Promise<void> {
    const experimentId = options?.experimentId ?? this.config.experimentId ?? 1;
    const envKey = this.config.environmentKey || 'demo';
    const proxyBase = this.config.proxyBasePath.replace(/\/$/, '');

    this.resultsLoading = true;
    this.resultsError = null;
    this.emit();

    try {
      if (options?.refresh) {
        await fetch(
          `${proxyBase}/api/v1/environments/${encodeURIComponent(envKey)}/experiments/${experimentId}/results/refresh/`,
          { method: 'POST' }
        ).catch(() => null);
      }

      const response = await fetch(
        `${proxyBase}/api/v1/environments/${encodeURIComponent(envKey)}/experiments/${experimentId}/results/`
      );

      if (response.ok) {
        const body = (await response.json()) as Record<string, unknown>;
        if (body && body._flaglensDemoFallback) {
          this.results = buildDemoBayesianSnapshot(
            experimentId,
            this.demoScenario,
            typeof body.note === 'string' ? body.note : undefined
          );
        } else {
          this.results = normalizeExperimentResults(body, experimentId, 'live_proxy');
        }
      } else {
        let note = `Proxy returned HTTP ${response.status}; showing local snapshot.`;
        try {
          const errJson = (await response.json()) as { note?: string; error?: string };
          if (errJson.note || errJson.error) {
            note = errJson.note ?? errJson.error ?? note;
          }
        } catch {
          // ignore JSON parse failure
        }
        this.results = buildDemoBayesianSnapshot(experimentId, this.demoScenario, note);
      }
    } catch {
      this.results = buildDemoBayesianSnapshot(
        experimentId,
        this.demoScenario,
        'Flagsmith Management API proxy unreachable; showing local Bayesian snapshot.'
      );
    } finally {
      this.resultsLoading = false;
      this.emit();
    }
  }

  getSnapshot = (): FlagLensStoreSnapshot => {
    if (this.snapshotCache) return this.snapshotCache;

    const allKeys = Array.from(
      new Set([...Object.keys(this.rawFlags), ...Object.keys(this.overrides)])
    ).sort();

    const evaluatedFlags: EvaluatedFlagRecord[] = allKeys.map((key) => {
      const raw = this.rawFlags[key];
      const override = this.overrides[key];
      const effective = this.getEffectiveFlag(key, raw);

      return {
        key,
        enabled: Boolean(effective?.enabled),
        value: effective?.value ?? null,
        variant: effective?.variant,
        reason: effective?.reason,
        experiment: raw?.experiment,
        availableVariants: this.variantCatalog[key],
        isOverridden: Boolean(override),
        originalEnabled: raw?.enabled,
        originalValue: raw?.value,
        originalVariant: raw?.variant,
      };
    });

    const diagnostics = evaluateExperimentDiagnostics({
      apiUrl: this.config.apiUrl,
      eventsApiUrl: this.config.eventsApiUrl,
      enableEvents: this.config.enableEvents,
      currentIdentifier: this.currentIdentifier,
      observedIdentifiers: this.observedIdentifiers,
      hasDefaultFlagHandler: this.config.hasDefaultFlagHandler,
      defaultFlagsCount: this.config.defaultFlagsCount,
      flags: this.rawFlags,
      events: this.events.filter((e) => e.kind === 'exposure' || e.kind === 'conversion'),
      expectedMultivariateFlags: Object.keys(this.variantCatalog),
    });

    this.snapshotCache = {
      config: this.config,
      currentIdentifier: this.currentIdentifier,
      observedIdentifiers: this.observedIdentifiers,
      flags: evaluatedFlags,
      overrides: this.overrides,
      hasActiveOverrides: this.hasActiveOverrides(),
      events: this.events,
      diagnostics,
      results: this.results,
      resultsLoading: this.resultsLoading,
      resultsError: this.resultsError,
      demoScenario: this.demoScenario,
    };

    return this.snapshotCache;
  };
}
