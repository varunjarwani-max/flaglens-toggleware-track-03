import flagsmith from '@flagsmith/flagsmith';
import type { IFlags, IFlagsmithFeature } from '@flagsmith/flagsmith/types';
import { withFlagLens } from '@flaglens/devtools';

const VISITOR_STORAGE_KEY = 'flaglens_visitor_id';

export const CHECKOUT_EXPERIMENT_FLAG = 'checkout_cta_layout';
export const CHECKOUT_METRIC_NAME = 'checkout_completed';

export type CheckoutVariant = 'control' | 'variant_trust_bar';

/**
 * Deterministic hash so offline fallback assigns a stable 50/50 bucket per visitor_id
 * when self-hosted Flagsmith Docker is not yet running on localhost:8000.
 */
function deterministicBucket(visitorId: string): CheckoutVariant {
  let hash = 0;
  for (let i = 0; i < visitorId.length; i += 1) {
    hash = (hash * 31 + visitorId.charCodeAt(i)) >>> 0;
  }
  return hash % 2 === 0 ? 'control' : 'variant_trust_bar';
}

export function getOrCreateStableVisitorId(): string {
  try {
    const existing = window.localStorage.getItem(VISITOR_STORAGE_KEY);
    if (existing && existing.trim().length > 0) {
      return existing;
    }
    const randomPart =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
        : Math.random().toString(36).slice(2, 14);
    const created = `vis_${randomPart}`;
    window.localStorage.setItem(VISITOR_STORAGE_KEY, created);
    return created;
  } catch {
    return 'vis_kestrel_demo_01';
  }
}

export function createDefaultFlags(visitorId: string): IFlags {
  const assignedVariant = deterministicBucket(visitorId);
  return {
    [CHECKOUT_EXPERIMENT_FLAG]: {
      id: 101,
      enabled: true,
      value: assignedVariant,
      variant: assignedVariant,
      experiment: {
        id: Number(import.meta.env.VITE_FLAGSMITH_EXPERIMENT_ID || 1),
        name: 'Checkout CTA Layout Experiment',
        inExperiment: true,
      },
    },
    free_express_threshold: {
      id: 102,
      enabled: true,
      value: 250,
    },
    studio_bundle_discount: {
      id: 103,
      enabled: false,
      value: '10%',
    },
    instant_express_pay: {
      id: 104,
      enabled: true,
      value: 'enabled',
    },
  };
}

export function defaultFlagHandler(featureName: string): IFlagsmithFeature {
  if (featureName === CHECKOUT_EXPERIMENT_FLAG) {
    return {
      enabled: true,
      value: 'control',
      variant: 'control',
      reason: 'DEFAULT_FLAG_HANDLER',
    };
  }
  return {
    enabled: false,
    value: null,
    reason: 'DEFAULT_FLAG_HANDLER',
  };
}

const API_URL = import.meta.env.VITE_FLAGSMITH_API_URL || 'http://localhost:8000/api/v1/';
const EVENTS_URL = import.meta.env.VITE_FLAGSMITH_EVENTS_URL || 'http://localhost:8000/api/';
const ENV_KEY = import.meta.env.VITE_FLAGSMITH_ENV_KEY || 'local-demo-env';
const EXPERIMENT_ID = Number(import.meta.env.VITE_FLAGSMITH_EXPERIMENT_ID || 1);

export const flagsmithClient = withFlagLens(flagsmith, {
  defaultFlagHandler,
  environmentKey: ENV_KEY,
  experimentId: EXPERIMENT_ID,
  proxyBasePath: '/api/flagsmith-proxy',
  variantCatalog: {
    [CHECKOUT_EXPERIMENT_FLAG]: ['control', 'variant_trust_bar'],
  },
});

let initialized = false;
let wiringBugSimulated = false;
let stableVisitorId = 'vis_kestrel_demo_01';

export async function initDemoFlagsmith(): Promise<{ visitorId: string; variant: CheckoutVariant }> {
  stableVisitorId = getOrCreateStableVisitorId();

  if (!initialized) {
    initialized = true;
    const defaults = createDefaultFlags(stableVisitorId);
    await flagsmithClient.init({
      environmentID: ENV_KEY,
      api: API_URL,
      identity: stableVisitorId,
      enableEvents: true,
      eventProcessorConfig: {
        eventsApiUrl: EVENTS_URL,
        maxBuffer: 1,
        flushInterval: 5000,
      },
      defaultFlags: defaults,
      defaultFlagHandler,
      preventFetch: ENV_KEY === 'local-demo-env',
    });
  }

  const evaluated = flagsmithClient.getExperimentFlag(CHECKOUT_EXPERIMENT_FLAG);
  const variant: CheckoutVariant =
    evaluated?.variant === 'variant_trust_bar' || evaluated?.value === 'variant_trust_bar'
      ? 'variant_trust_bar'
      : 'control';

  return { visitorId: stableVisitorId, variant };
}

export function isWiringBugActive(): boolean {
  return wiringBugSimulated;
}

/**
 * Intentionally injects classic self-hosted Flagsmith Experimentation wiring bugs
 * so Experiment Doctor catches them live during a demo:
 * 1. Rotates visitor_id (breaks identity stability)
 * 2. Drops explicit local eventsApiUrl override (defaults to Cloud while API is localhost:8000)
 * 3. Strips variant key on the evaluated flag (simulating keyless multivariate option)
 * 4. Disables default_flag_handler offline guard
 */
export function setWiringBugMode(enabled: boolean): void {
  wiringBugSimulated = enabled;
  const store = flagsmithClient.__flagLensStore;

  if (enabled) {
    const unstableId = `ephemeral_bug_${Math.random().toString(36).slice(2, 8)}`;
    store.recordIdentifier(unstableId);
    store.updateConfig({
      apiUrl: API_URL,
      eventsApiUrl: null,
      enableEvents: true,
      hasDefaultFlagHandler: false,
      defaultFlagsCount: 0,
    });
    const defaults = createDefaultFlags(stableVisitorId);
    defaults[CHECKOUT_EXPERIMENT_FLAG] = {
      ...defaults[CHECKOUT_EXPERIMENT_FLAG],
      variant: '',
    };
    store.setRawFlags(defaults);
  } else {
    store.resetObservedIdentifiers(stableVisitorId);
    store.updateConfig({
      apiUrl: API_URL,
      eventsApiUrl: EVENTS_URL,
      enableEvents: true,
      hasDefaultFlagHandler: true,
      defaultFlagsCount: Object.keys(createDefaultFlags(stableVisitorId)).length,
    });
    store.setRawFlags(createDefaultFlags(stableVisitorId));
    // Re-log a clean exposure so alignment check returns to passing state
    flagsmithClient.clearEventsForHealthyRestore?.();
    flagsmithClient.getExperimentFlag(CHECKOUT_EXPERIMENT_FLAG);
  }
}

export function recordCheckoutConversion(params: {
  orderId: string;
  totalUsd: number;
  variant: CheckoutVariant;
}): void {
  const activeId = wiringBugSimulated
    ? `mismatched_order_${params.orderId.toLowerCase()}`
    : stableVisitorId;

  flagsmithClient.trackEvent(CHECKOUT_METRIC_NAME, {
    identifier: activeId,
    value: params.totalUsd,
    metadata: {
      order_id: params.orderId,
      variant: params.variant,
      currency: 'USD',
    },
  });
  void flagsmithClient.flushEvents();
}

declare module '@flaglens/devtools' {
  interface FlagLensClient {
    clearEventsForHealthyRestore?: () => void;
  }
}

flagsmithClient.clearEventsForHealthyRestore = () => {
  flagsmithClient.__flagLensStore.clearEvents();
};
