import type { IFlags, IFlagsmith, IFlagsmithFeature, IFlagsmithValue, IInitConfig } from '@flagsmith/flagsmith/types';

export type FlagLensTabId = 'flags' | 'events' | 'doctor' | 'results';

export type DiagnosticStatus = 'pass' | 'warn' | 'fail';

export type EventKind = 'exposure' | 'conversion' | 'flush' | 'override_muted';

export type DeliveryStatus = 'queued' | 'delivered_2xx' | 'error' | 'muted_override' | 'offline_buffered';

export interface FlagOverride {
  enabled: boolean;
  value: IFlagsmithValue;
  variant?: string;
  updatedAt: string;
}

export interface EvaluatedFlagRecord {
  key: string;
  enabled: boolean;
  value: IFlagsmithValue;
  variant?: string;
  reason?: string;
  experiment?: {
    id: number;
    name: string;
    inExperiment: boolean;
  };
  availableVariants?: string[];
  isOverridden: boolean;
  originalValue?: IFlagsmithValue;
  originalEnabled?: boolean;
  originalVariant?: string;
}

export interface FlagLensEventRecord {
  id: string;
  timestamp: string;
  kind: EventKind;
  eventName: string;
  featureName?: string;
  identifier: string | null;
  payload: Record<string, unknown>;
  deliveryStatus: DeliveryStatus;
  httpStatus?: number;
  errorMessage?: string;
  mutedReason?: string;
}

export interface DiagnosticCheck {
  id:
    | 'visitor-id-stability'
    | 'variant-key-presence'
    | 'self-hosted-events-url'
    | 'identifier-alignment'
    | 'offline-fallback-handler';
  title: string;
  status: DiagnosticStatus;
  summary: string;
  detail: string;
  fixSnippet: string;
}

export interface DiagnosticReport {
  overallStatus: DiagnosticStatus;
  passedCount: number;
  warningCount: number;
  failedCount: number;
  checks: DiagnosticCheck[];
  evaluatedAt: string;
}

export interface DiagnosticsInput {
  apiUrl: string;
  eventsApiUrl?: string | null;
  enableEvents: boolean;
  currentIdentifier: string | null;
  observedIdentifiers: string[];
  hasDefaultFlagHandler: boolean;
  defaultFlagsCount: number;
  flags: Record<string, Pick<IFlagsmithFeature, 'enabled' | 'value' | 'variant' | 'experiment'>>;
  events: Pick<FlagLensEventRecord, 'kind' | 'identifier' | 'eventName' | 'featureName'>[];
  /** Optional explicit variant key metadata reported by the flag definition. */
  expectedMultivariateFlags?: string[];
}

export type BayesianVerdict =
  | 'Shippable Winner'
  | 'Inconclusive — Keep Running'
  | 'Regression — Do Not Ship'
  | 'Baseline Control';

export interface VariantResult {
  key: string;
  name: string;
  isControl: boolean;
  exposures: number;
  conversions: number;
  conversionRate: number;
  /** Relative lift vs control as a decimal (e.g. 0.42 = +42.0%) */
  relativeLift: number | null;
  /** Win probability in [0, 1] */
  winProbability: number | null;
  /** 95% credible interval bounds for relative lift (decimal, e.g. -0.04 to +0.28) */
  credibleIntervalLower: number | null;
  credibleIntervalUpper: number | null;
  crossesZero: boolean;
  verdict: BayesianVerdict;
}

export interface ExperimentResultsData {
  experimentId: number;
  experimentName: string;
  flagKey: string;
  metricName: string;
  status: 'running' | 'completed' | 'draft';
  source: 'live_proxy' | 'demo_snapshot';
  sourceNote?: string;
  refreshedAt: string;
  totalExposures: number;
  variants: VariantResult[];
  overallVerdict: BayesianVerdict;
}

export interface FlagLensConfigSnapshot {
  environmentKey: string;
  apiUrl: string;
  eventsApiUrl: string | null;
  enableEvents: boolean;
  hasDefaultFlagHandler: boolean;
  defaultFlagsCount: number;
  proxyBasePath: string;
  experimentId: number;
}

export interface WithFlagLensOptions {
  /** Optional default_flag_handler for offline resilience */
  defaultFlagHandler?: (featureName: string) => IFlagsmithFeature;
  /** Known variant options per multivariate flag to populate local override selectors */
  variantCatalog?: Record<string, string[]>;
  /** Proxy path exposed by flagLensVitePlugin (defaults to /api/flagsmith-proxy) */
  proxyBasePath?: string;
  /** Flagsmith Environment Key (used when querying results via proxy) */
  environmentKey?: string;
  /** Active experiment ID for the Bayesian Results drawer */
  experimentId?: number;
  /** Custom storage key for sessionStorage overrides */
  storageKey?: string;
}

export type FlagsmithInitWithHandler = IInitConfig & {
  defaultFlagHandler?: (featureName: string) => IFlagsmithFeature;
};

export interface FlagLensClient extends Omit<IFlagsmith, 'init'> {
  init: (config: FlagsmithInitWithHandler) => Promise<void>;
  __flagLensStore: import('./store').FlagLensStore;
}
