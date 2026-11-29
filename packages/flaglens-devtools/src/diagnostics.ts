import type {
  BayesianVerdict,
  DiagnosticCheck,
  DiagnosticReport,
  DiagnosticStatus,
  DiagnosticsInput,
  ExperimentResultsData,
  VariantResult,
} from './types';

function isLocalhostUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '0.0.0.0' ||
      parsed.hostname.endsWith('.local')
    );
  } catch {
    return /localhost|127\.0\.0\.1/.test(url);
  }
}

function getOriginSafe(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

function checkVisitorIdStability(input: DiagnosticsInput): DiagnosticCheck {
  const uniqueIds = Array.from(new Set(input.observedIdentifiers.filter(Boolean)));

  if (!input.currentIdentifier && uniqueIds.length === 0) {
    return {
      id: 'visitor-id-stability',
      title: 'Stable Visitor Identity',
      status: 'fail',
      summary: 'No visitor identifier detected.',
      detail:
        'Flagsmith Experimentation requires a persistent identity (via identify() or evaluationContext) to assign deterministic variants and join exposures to conversions.',
      fixSnippet: `const VISITOR_KEY = 'flaglens_visitor_id';
const visitorId = localStorage.getItem(VISITOR_KEY) ?? crypto.randomUUID();
localStorage.setItem(VISITOR_KEY, visitorId);
await flagsmith.identify(visitorId);`,
    };
  }

  if (uniqueIds.length > 1) {
    return {
      id: 'visitor-id-stability',
      title: 'Stable Visitor Identity',
      status: 'fail',
      summary: `Unstable visitor ID rotated ${uniqueIds.length} times (${uniqueIds.slice(-2).join(' -> ')}).`,
      detail:
        'Your visitor identifier changed across page reloads or SDK calls. Rotating IDs inflates unique exposure counts, causes variant flickering, and breaks Bayesian attribution.',
      fixSnippet: `// Persist visitor_id once in localStorage — never regenerate on render/reload
export function getStableVisitorId(): string {
  const existing = localStorage.getItem('flaglens_visitor_id');
  if (existing) return existing;
  const next = \`vis_\${crypto.randomUUID().slice(0, 12)}\`;
  localStorage.setItem('flaglens_visitor_id', next);
  return next;
}`,
    };
  }

  const activeId = input.currentIdentifier ?? uniqueIds[0];
  if (activeId && /^(temp|anon|random|ephemeral|bug_)/i.test(activeId)) {
    return {
      id: 'visitor-id-stability',
      title: 'Stable Visitor Identity',
      status: 'warn',
      summary: `Identifier "${activeId}" looks ephemeral.`,
      detail:
        'Ensure this identifier is persisted in localStorage or a first-party cookie so returning sessions stay in the same experiment bucket.',
      fixSnippet: `localStorage.setItem('flaglens_visitor_id', '${activeId}');`,
    };
  }

  return {
    id: 'visitor-id-stability',
    title: 'Stable Visitor Identity',
    status: 'pass',
    summary: `Persistent identifier "${activeId}" stable across evaluations.`,
    detail: 'Visitor identity remained identical across evaluations and reloads, ensuring consistent bucketing.',
    fixSnippet: `// Verified healthy:\nawait flagsmith.identify('${activeId}');`,
  };
}

function checkVariantKeyPresence(input: DiagnosticsInput): DiagnosticCheck {
  const multivariateNames = new Set(input.expectedMultivariateFlags ?? []);
  const missingKeyFlags: string[] = [];
  const validExperimentFlags: string[] = [];

  for (const [key, flag] of Object.entries(input.flags)) {
    const isExperimentCandidate =
      Boolean(flag.experiment) ||
      multivariateNames.has(key) ||
      (typeof flag.value === 'string' && (flag.value === 'control' || flag.value.startsWith('variant')));

    if (isExperimentCandidate) {
      if (!flag.variant || String(flag.variant).trim() === '') {
        missingKeyFlags.push(key);
      } else {
        validExperimentFlags.push(`${key}:${flag.variant}`);
      }
    }
  }

  if (missingKeyFlags.length > 0) {
    return {
      id: 'variant-key-presence',
      title: 'Explicit Variant Keys',
      status: 'fail',
      summary: `Missing variant key on: ${missingKeyFlags.join(', ')}.`,
      detail:
        'Keyless multivariate variations silently record 0 exposures in Flagsmith Experimentation. Every multivariate option must define an explicit `key` (e.g., "control", "variant_trust_bar").',
      fixSnippet: `# Set explicit variant keys when creating multivariate options in Flagsmith:
multivariate_options = [
  {"type": "unicode", "string_value": "control", "key": "control", "default_percentage_allocation": 50},
  {"type": "unicode", "string_value": "variant_trust_bar", "key": "variant_trust_bar", "default_percentage_allocation": 50},
]`,
    };
  }

  if (validExperimentFlags.length === 0) {
    return {
      id: 'variant-key-presence',
      title: 'Explicit Variant Keys',
      status: 'warn',
      summary: 'No multivariate experiment flags evaluated yet.',
      detail:
        'Evaluate at least one experiment flag via getExperimentFlag() so FlagLens can verify explicit variant keys are present.',
      fixSnippet: `const flag = flagsmith.getExperimentFlag('checkout_cta_layout');\n// Ensure flag.variant is non-empty (e.g. "variant_trust_bar")`,
    };
  }

  return {
    id: 'variant-key-presence',
    title: 'Explicit Variant Keys',
    status: 'pass',
    summary: `Explicit variant keys verified (${validExperimentFlags.join(', ')}).`,
    detail: 'All evaluated experiment flags carry non-empty variant keys required for Flagsmith exposure attribution.',
    fixSnippet: `// Verified healthy:\n// ${validExperimentFlags.join(', ')}`,
  };
}

function checkSelfHostedEventsUrl(input: DiagnosticsInput): DiagnosticCheck {
  const apiIsLocal = isLocalhostUrl(input.apiUrl);
  const eventsUrl = input.eventsApiUrl?.trim() ?? '';
  const apiOrigin = getOriginSafe(input.apiUrl);
  const eventsOrigin = getOriginSafe(eventsUrl);

  if (!input.enableEvents) {
    return {
      id: 'self-hosted-events-url',
      title: 'Self-Hosted Events Pipeline URL',
      status: 'fail',
      summary: 'Flagsmith event pipeline is disabled (enableEvents !== true).',
      detail:
        'With enableEvents disabled, getExperimentFlag() and trackEvent() become no-ops and zero exposures or conversions reach Flagsmith.',
      fixSnippet: `await flagsmith.init({
  environmentID: import.meta.env.VITE_FLAGSMITH_ENV_KEY,
  api: 'http://localhost:8000/api/v1/',
  enableEvents: true,
  eventProcessorConfig: {
    eventsApiUrl: 'http://localhost:8000/api/',
  },
});`,
    };
  }

  if (apiIsLocal && !eventsUrl) {
    return {
      id: 'self-hosted-events-url',
      title: 'Self-Hosted Events Pipeline URL',
      status: 'fail',
      summary: 'API points to localhost:8000, but eventsApiUrl was not overridden.',
      detail:
        'By default, Flagsmith SDK sends experimentation events to Flagsmith Cloud instead of your local Docker stack. You must explicitly set eventProcessorConfig.eventsApiUrl to "http://localhost:8000/api/".',
      fixSnippet: `await flagsmith.init({
  environmentID: import.meta.env.VITE_FLAGSMITH_ENV_KEY,
  api: 'http://localhost:8000/api/v1/',
  enableEvents: true,
  eventProcessorConfig: {
    eventsApiUrl: 'http://localhost:8000/api/',
    maxBuffer: 1,
  },
});`,
    };
  }

  if (apiIsLocal && apiOrigin && eventsOrigin && apiOrigin !== eventsOrigin) {
    return {
      id: 'self-hosted-events-url',
      title: 'Self-Hosted Events Pipeline URL',
      status: 'fail',
      summary: `Origin mismatch: API is ${apiOrigin}, events URL is ${eventsOrigin}.`,
      detail:
        'Flag evaluations are hitting your self-hosted Flagsmith instance, but experimentation events are routed to a different host.',
      fixSnippet: `eventProcessorConfig: {\n  eventsApiUrl: '${apiOrigin}/api/',\n}`,
    };
  }

  if (apiIsLocal && eventsUrl && /\/api\/v1\/?$/.test(eventsUrl)) {
    return {
      id: 'self-hosted-events-url',
      title: 'Self-Hosted Events Pipeline URL',
      status: 'warn',
      summary: 'eventsApiUrl includes "/v1/" — expected root "/api/".',
      detail:
        'Self-hosted Flagsmith event ingestion expects the base "/api/" path (e.g., http://localhost:8000/api/), whereas flag evaluation uses "/api/v1/".',
      fixSnippet: `eventProcessorConfig: {\n  eventsApiUrl: 'http://localhost:8000/api/',\n}`,
    };
  }

  return {
    id: 'self-hosted-events-url',
    title: 'Self-Hosted Events Pipeline URL',
    status: 'pass',
    summary: `Events pipeline configured at ${eventsUrl || 'default endpoint'}.`,
    detail: 'API endpoint and experimentation event processor URL align cleanly for local self-hosted ingestion.',
    fixSnippet: `// Verified healthy:\n// api: '${input.apiUrl}'\n// eventsApiUrl: '${eventsUrl || 'default'}'`,
  };
}

function checkIdentifierAlignment(input: DiagnosticsInput): DiagnosticCheck {
  const exposures = input.events.filter((e) => e.kind === 'exposure');
  const conversions = input.events.filter((e) => e.kind === 'conversion');

  const exposureIds = new Set(exposures.map((e) => e.identifier).filter(Boolean) as string[]);
  const conversionIds = new Set(conversions.map((e) => e.identifier).filter(Boolean) as string[]);

  if (exposures.length > 0 && conversions.length > 0) {
    const mismatched = Array.from(conversionIds).filter((id) => !exposureIds.has(id));
    if (mismatched.length > 0) {
      return {
        id: 'identifier-alignment',
        title: 'Exposure / Conversion ID Alignment',
        status: 'fail',
        summary: `Identifier mismatch: conversion sent "${mismatched[0]}" vs exposure "${Array.from(exposureIds)[0]}".`,
        detail:
          'trackEvent() used a different identifier than getExperimentFlag(). Flagsmith Postgres experimentation joins exposures and conversions strictly by identity key, so mismatched events are discarded.',
        fixSnippet: `// Pass the exact same identified visitor ID (or omit identifier to inherit active identity)
const visitorId = flagsmith.identity;
flagsmith.getExperimentFlag('checkout_cta_layout');
flagsmith.trackEvent('checkout_completed', { identifier: visitorId });`,
      };
    }

    return {
      id: 'identifier-alignment',
      title: 'Exposure / Conversion ID Alignment',
      status: 'pass',
      summary: `${exposures.length} exposure(s) & ${conversions.length} conversion(s) aligned on "${Array.from(exposureIds)[0]}".`,
      detail: 'Exposure and conversion events share the exact same visitor identifier for clean experiment attribution.',
      fixSnippet: `// Verified healthy: exposure and conversion identifiers match.`,
    };
  }

  if (conversions.length > 0 && exposures.length === 0) {
    return {
      id: 'identifier-alignment',
      title: 'Exposure / Conversion ID Alignment',
      status: 'warn',
      summary: 'Conversion recorded before any exposure event.',
      detail:
        'A trackEvent() conversion fired without a preceding getExperimentFlag() exposure. Ensure the experiment flag is evaluated before the user can trigger the conversion CTA.',
      fixSnippet: `// Always evaluate via getExperimentFlag() when rendering the experiment surface:\nconst checkoutFlag = flagsmith.getExperimentFlag('checkout_cta_layout');`,
    };
  }

  if (exposures.length > 0) {
    return {
      id: 'identifier-alignment',
      title: 'Exposure / Conversion ID Alignment',
      status: 'pass',
      summary: `Exposure logged for "${Array.from(exposureIds)[0]}". Ready for conversion event.`,
      detail: 'No identifier mismatch detected. Complete a checkout action to verify end-to-end conversion alignment.',
      fixSnippet: `// Trigger conversion using the same identity:\nflagsmith.trackEvent('checkout_completed');`,
    };
  }

  return {
    id: 'identifier-alignment',
    title: 'Exposure / Conversion ID Alignment',
    status: 'pass',
    summary: 'Waiting for first experiment exposure or conversion event.',
    detail: 'No identifier conflicts observed.',
    fixSnippet: `flagsmith.getExperimentFlag('checkout_cta_layout');`,
  };
}

function checkOfflineFallbackHandler(input: DiagnosticsInput): DiagnosticCheck {
  if (!input.hasDefaultFlagHandler && input.defaultFlagsCount === 0) {
    return {
      id: 'offline-fallback-handler',
      title: 'Offline Fallback & Default Flag Handler',
      status: 'fail',
      summary: 'No default_flag_handler or defaultFlags fallback configured.',
      detail:
        'If your self-hosted Flagsmith container restarts or is unreachable, flag lookups will resolve to null/false and break checkout rendering.',
      fixSnippet: `await flagsmith.init({
  environmentID: import.meta.env.VITE_FLAGSMITH_ENV_KEY,
  api: 'http://localhost:8000/api/v1/',
  defaultFlags: {
    checkout_cta_layout: { enabled: true, value: 'control', variant: 'control' },
  },
});
// Or pass defaultFlagHandler into withFlagLens(flagsmith, { defaultFlagHandler })`,
    };
  }

  if (!input.hasDefaultFlagHandler && input.defaultFlagsCount > 0) {
    return {
      id: 'offline-fallback-handler',
      title: 'Offline Fallback & Default Flag Handler',
      status: 'warn',
      summary: `${input.defaultFlagsCount} static defaultFlags found, but no dynamic default_flag_handler.`,
      detail:
        'Static defaultFlags protect listed keys, while a default_flag_handler also safely guards newly introduced flags during offline periods.',
      fixSnippet: `withFlagLens(flagsmith, {
  defaultFlagHandler: (featureName) => ({
    enabled: featureName === 'checkout_cta_layout',
    value: featureName === 'checkout_cta_layout' ? 'control' : null,
    variant: featureName === 'checkout_cta_layout' ? 'control' : undefined,
  }),
});`,
    };
  }

  return {
    id: 'offline-fallback-handler',
    title: 'Offline Fallback & Default Flag Handler',
    status: 'pass',
    summary: `Safe offline fallback active (${input.defaultFlagsCount} default flag${input.defaultFlagsCount === 1 ? '' : 's'} + handler).`,
    detail: 'Your application will degrade cleanly to control defaults if local Flagsmith is offline or restarting.',
    fixSnippet: `// Verified healthy: default_flag_handler & defaultFlags configured.`,
  };
}

export function evaluateExperimentDiagnostics(input: DiagnosticsInput): DiagnosticReport {
  const checks: DiagnosticCheck[] = [
    checkVisitorIdStability(input),
    checkVariantKeyPresence(input),
    checkSelfHostedEventsUrl(input),
    checkIdentifierAlignment(input),
    checkOfflineFallbackHandler(input),
  ];

  const failedCount = checks.filter((c) => c.status === 'fail').length;
  const warningCount = checks.filter((c) => c.status === 'warn').length;
  const passedCount = checks.filter((c) => c.status === 'pass').length;

  const overallStatus: DiagnosticStatus =
    failedCount > 0 ? 'fail' : warningCount > 0 ? 'warn' : 'pass';

  return {
    overallStatus,
    passedCount,
    warningCount,
    failedCount,
    checks,
    evaluatedAt: new Date().toISOString(),
  };
}

export function evaluateBayesianVerdict(params: {
  isControl: boolean;
  credibleIntervalLower: number | null;
  credibleIntervalUpper: number | null;
}): { crossesZero: boolean; verdict: BayesianVerdict } {
  if (params.isControl) {
    return { crossesZero: false, verdict: 'Baseline Control' };
  }

  const lower = params.credibleIntervalLower;
  const upper = params.credibleIntervalUpper;

  if (lower === null || upper === null || Number.isNaN(lower) || Number.isNaN(upper)) {
    return { crossesZero: true, verdict: 'Inconclusive — Keep Running' };
  }

  const crossesZero = lower <= 0 && upper >= 0;
  if (crossesZero) {
    return { crossesZero: true, verdict: 'Inconclusive — Keep Running' };
  }
  if (lower > 0) {
    return { crossesZero: false, verdict: 'Shippable Winner' };
  }
  return { crossesZero: false, verdict: 'Regression — Do Not Ship' };
}

export function normalizeExperimentResults(
  raw: Record<string, unknown>,
  experimentId: number,
  source: 'live_proxy' | 'demo_snapshot' = 'live_proxy',
  sourceNote?: string
): ExperimentResultsData {
  const rawVariants = (Array.isArray(raw.variants)
    ? raw.variants
    : Array.isArray(raw.results)
      ? raw.results
      : []) as Record<string, unknown>[];

  const variants: VariantResult[] = rawVariants.map((item, idx) => {
    const key = String(item.variant_key ?? item.key ?? item.variant ?? `variant_${idx}`);
    const name = String(item.name ?? item.label ?? key);
    const isControl = Boolean(item.is_control ?? item.isControl ?? key === 'control');
    const exposures = Number(item.exposures ?? item.sample_size ?? item.total_exposures ?? 0);
    const conversions = Number(item.conversions ?? item.occurrences ?? 0);
    const conversionRate =
      typeof item.conversion_rate === 'number'
        ? item.conversion_rate
        : typeof item.conversionRate === 'number'
          ? item.conversionRate
          : exposures > 0
            ? conversions / exposures
            : 0;

    const relativeLift =
      isControl
        ? null
        : typeof item.relative_lift === 'number'
          ? item.relative_lift
          : typeof item.lift === 'number'
            ? item.lift
            : typeof item.relativeLift === 'number'
              ? item.relativeLift
              : null;

    const winProbability =
      typeof item.win_probability === 'number'
        ? item.win_probability
        : typeof item.chance_to_beat_control === 'number'
          ? item.chance_to_beat_control
          : typeof item.winProbability === 'number'
            ? item.winProbability
            : null;

    const ciArray = Array.isArray(item.credible_interval_95)
      ? item.credible_interval_95
      : Array.isArray(item.credible_interval)
        ? item.credible_interval
        : null;

    const credibleIntervalLower = isControl
      ? null
      : typeof item.credible_interval_lower === 'number'
        ? item.credible_interval_lower
        : typeof item.credibleIntervalLower === 'number'
          ? item.credibleIntervalLower
          : ciArray && typeof ciArray[0] === 'number'
            ? ciArray[0]
            : null;

    const credibleIntervalUpper = isControl
      ? null
      : typeof item.credible_interval_upper === 'number'
        ? item.credible_interval_upper
        : typeof item.credibleIntervalUpper === 'number'
          ? item.credibleIntervalUpper
          : ciArray && typeof ciArray[1] === 'number'
            ? ciArray[1]
            : null;

    const { crossesZero, verdict } = evaluateBayesianVerdict({
      isControl,
      credibleIntervalLower,
      credibleIntervalUpper,
    });

    return {
      key,
      name,
      isControl,
      exposures,
      conversions,
      conversionRate,
      relativeLift,
      winProbability,
      credibleIntervalLower,
      credibleIntervalUpper,
      crossesZero,
      verdict,
    };
  });

  const treatmentVariants = variants.filter((v) => !v.isControl);
  let overallVerdict: BayesianVerdict = 'Inconclusive — Keep Running';
  if (treatmentVariants.some((v) => v.verdict === 'Shippable Winner')) {
    overallVerdict = 'Shippable Winner';
  } else if (treatmentVariants.length > 0 && treatmentVariants.every((v) => v.verdict === 'Regression — Do Not Ship')) {
    overallVerdict = 'Regression — Do Not Ship';
  }

  return {
    experimentId: Number(raw.experiment_id ?? raw.id ?? experimentId),
    experimentName: String(raw.experiment_name ?? raw.name ?? 'Checkout CTA Layout Experiment'),
    flagKey: String(raw.flag_key ?? raw.feature_name ?? 'checkout_cta_layout'),
    metricName: String(raw.metric_name ?? raw.metric ?? 'checkout_completed'),
    status: (raw.status as ExperimentResultsData['status']) ?? 'running',
    source,
    sourceNote,
    refreshedAt: String(raw.refreshed_at ?? raw.updated_at ?? new Date().toISOString()),
    totalExposures: variants.reduce((sum, v) => sum + v.exposures, 0),
    variants,
    overallVerdict,
  };
}
