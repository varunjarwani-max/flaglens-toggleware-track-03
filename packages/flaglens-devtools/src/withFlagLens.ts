import type {
  IFlags,
  IFlagsmith,
  IFlagsmithFeature,
  IFlagsmithValue,
  IInitConfig,
  ITraits,
} from '@flagsmith/flagsmith/types';
import { FlagLensStore } from './store';
import type { FlagLensClient, FlagsmithInitWithHandler, WithFlagLensOptions } from './types';

function extractHttpStatus(err: unknown): number | undefined {
  if (err && typeof err === 'object' && 'status' in err && typeof (err as { status: unknown }).status === 'number') {
    return (err as { status: number }).status;
  }
  return undefined;
}

/**
 * Wraps any `@flagsmith/flagsmith` (v12.4.0+) client instance with FlagLens instrumentation:
 * - Intercepts flag evaluations, `getExperimentFlag`, `trackEvent`, and `flushEvents`
 * - Enforces safe `sessionStorage` local overrides with automatic experiment event muting
 * - Feeds live configuration & telemetry into Experiment Doctor diagnostics
 */
export function withFlagLens(
  client: IFlagsmith,
  options: WithFlagLensOptions = {}
): FlagLensClient {
  const store = new FlagLensStore({
    storageKey: options.storageKey,
    variantCatalog: options.variantCatalog,
    config: {
      environmentKey: options.environmentKey ?? '',
      proxyBasePath: options.proxyBasePath ?? '/api/flagsmith-proxy',
      experimentId: options.experimentId ?? 1,
      hasDefaultFlagHandler: typeof options.defaultFlagHandler === 'function',
    },
  });

  let activeDefaultHandler = options.defaultFlagHandler;
  let lastEventDelivery: { status: number; ok: boolean; error?: string } | null = null;
  let lastInitConfig: FlagsmithInitWithHandler | null = null;

  const syncFlagsFromClient = () => {
    try {
      const currentFlags = client.getAllFlags() ?? {};
      if (Object.keys(currentFlags).length > 0) {
        store.setRawFlags(currentFlags);
      } else if (lastInitConfig?.defaultFlags) {
        store.setRawFlags(lastInitConfig.defaultFlags);
      }
    } catch {
      if (lastInitConfig?.defaultFlags) {
        store.setRawFlags(lastInitConfig.defaultFlags);
      }
    }
  };

  const resolveFlagWithFallback = (featureName: string): IFlagsmithFeature | null => {
    const rawFlags = client.getAllFlags() ?? {};
    const rawFlag =
      rawFlags[featureName] ??
      lastInitConfig?.defaultFlags?.[featureName] ??
      (activeDefaultHandler ? activeDefaultHandler(featureName) : null);

    return store.getEffectiveFlag(featureName, rawFlag);
  };

  const wrapped: FlagLensClient = {
    ...client,
    __flagLensStore: store,

    get api() {
      return client.api;
    },
    set api(val: string) {
      client.api = val;
    },
    get identity() {
      return client.identity;
    },
    get initialised() {
      return client.initialised;
    },
    get eventsEnabled() {
      return client.eventsEnabled;
    },
    get loadingState() {
      return client.loadingState;
    },
    get cacheOptions() {
      return client.cacheOptions;
    },

    async init(config: FlagsmithInitWithHandler): Promise<void> {
      lastInitConfig = config;
      if (typeof config.defaultFlagHandler === 'function') {
        activeDefaultHandler = config.defaultFlagHandler;
      }

      const apiUrl = config.api ?? 'https://edge.api.flagsmith.com/api/v1/';
      const eventsApiUrl = config.eventProcessorConfig?.eventsApiUrl ?? null;
      const defaultFlagsCount = config.defaultFlags ? Object.keys(config.defaultFlags).length : 0;

      store.updateConfig({
        environmentKey: config.environmentID ?? options.environmentKey ?? '',
        apiUrl,
        eventsApiUrl,
        enableEvents: Boolean(config.enableEvents),
        hasDefaultFlagHandler: typeof activeDefaultHandler === 'function',
        defaultFlagsCount,
      });

      if (config.identity) {
        store.recordIdentifier(config.identity);
      } else if (config.evaluationContext?.identity?.identifier) {
        store.recordIdentifier(config.evaluationContext.identity.identifier);
      }

      if (config.defaultFlags) {
        store.setRawFlags(config.defaultFlags);
      }

      const baseFetch = config.fetch ?? (typeof window !== 'undefined' ? window.fetch.bind(window) : fetch);
      const instrumentedFetch: typeof fetch = async (input, init) => {
        const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const isEventsPost = /\/events\/?(\?|$)/.test(urlStr);

        try {
          const response = await baseFetch(input, init);
          if (isEventsPost) {
            lastEventDelivery = {
              status: response.status,
              ok: response.ok,
              error: response.ok ? undefined : `HTTP ${response.status} ${response.statusText}`,
            };
            store.updateQueuedEventsDelivery(
              response.ok ? 'delivered_2xx' : 'error',
              response.status,
              lastEventDelivery.error
            );
          }
          return response;
        } catch (err) {
          if (isEventsPost) {
            const msg = err instanceof Error ? err.message : 'Network error';
            lastEventDelivery = { status: 0, ok: false, error: msg };
            store.updateQueuedEventsDelivery('offline_buffered', undefined, msg);
          }
          throw err;
        }
      };

      const originalOnChange = config.onChange;
      const sdkConfig: IInitConfig = {
        ...config,
        fetch: instrumentedFetch,
        onChange: (prevFlags, params, loadingState) => {
          syncFlagsFromClient();
          originalOnChange?.(prevFlags, params, loadingState);
        },
        onError: (err) => {
          syncFlagsFromClient();
          config.onError?.(err);
        },
      };

      try {
        await client.init(sdkConfig);
      } catch {
        // Offline / local Flagsmith not started yet: keep defaultFlags/defaultFlagHandler intact
      } finally {
        syncFlagsFromClient();
      }
    },

    async identify(userId: string, traits?: Record<string, any>): Promise<void> {
      store.recordIdentifier(userId);
      try {
        await client.identify(userId, traits);
      } catch {
        // Keep store synced even when Flagsmith container is offline
      } finally {
        syncFlagsFromClient();
      }
    },

    async getFlags(): Promise<void> {
      try {
        await client.getFlags();
      } catch {
        // Ignore network errors when local Docker isn't running
      } finally {
        syncFlagsFromClient();
      }
    },

    getAllFlags(): IFlags {
      syncFlagsFromClient();
      return store.getEffectiveFlags();
    },

    hasFeature(key: string, optionsOrSkipAnalytics?: any): boolean {
      const effective = resolveFlagWithFallback(key);
      if (effective) return Boolean(effective.enabled);
      return client.hasFeature(key, optionsOrSkipAnalytics);
    },

    getValue(key: string, opts?: any, skipAnalytics?: boolean): IFlagsmithValue<any> {
      const effective = resolveFlagWithFallback(key);
      if (effective) {
        if (opts?.json && typeof effective.value === 'string') {
          try {
            return JSON.parse(effective.value);
          } catch {
            return opts.fallback ?? null;
          }
        }
        return effective.value ?? opts?.fallback ?? null;
      }
      return client.getValue(key, opts, skipAnalytics);
    },

    getExperimentFlag(featureName: string): IFlagsmithFeature | null {
      const identifier = client.identity ?? store.getSnapshot().currentIdentifier;
      const effective = resolveFlagWithFallback(featureName);

      if (store.hasActiveOverrides()) {
        store.recordEvent({
          kind: 'override_muted',
          eventName: '$flag_exposure',
          featureName,
          identifier,
          payload: {
            feature: featureName,
            variant: effective?.variant ?? null,
            value: effective?.value ?? null,
            experimentId: effective?.experiment?.id ?? null,
          },
          deliveryStatus: 'muted_override',
          mutedReason: 'Local sessionStorage override active — exposure event suppressed to protect metrics.',
        });
        return effective;
      }

      let sdkResult: IFlagsmithFeature | null = null;
      try {
        sdkResult = client.getExperimentFlag(featureName);
      } catch {
        sdkResult = null;
      }

      const finalFlag = sdkResult ?? effective;
      store.recordEvent({
        kind: 'exposure',
        eventName: '$flag_exposure',
        featureName,
        identifier,
        payload: {
          feature: featureName,
          variant: finalFlag?.variant ?? null,
          value: finalFlag?.value ?? null,
          inExperiment: finalFlag?.experiment?.inExperiment ?? true,
        },
        deliveryStatus: store.getSnapshot().config.enableEvents ? 'queued' : 'error',
        errorMessage: store.getSnapshot().config.enableEvents
          ? undefined
          : 'enableEvents is false; Flagsmith SDK dropped exposure.',
      });

      return finalFlag;
    },

    trackEvent(
      event: string,
      opts?: {
        identifier?: string | null;
        value?: IFlagsmithValue;
        traits?: ITraits;
        metadata?: Record<string, unknown>;
      }
    ): void {
      const resolvedIdentifier =
        opts && 'identifier' in opts
          ? (opts.identifier ?? null)
          : (client.identity ?? store.getSnapshot().currentIdentifier);

      if (store.hasActiveOverrides()) {
        store.recordEvent({
          kind: 'override_muted',
          eventName: event,
          identifier: resolvedIdentifier,
          payload: {
            value: opts?.value ?? null,
            metadata: opts?.metadata ?? {},
          },
          deliveryStatus: 'muted_override',
          mutedReason: 'Local sessionStorage override active — conversion event suppressed to protect metrics.',
        });
        return;
      }

      try {
        client.trackEvent(event, opts);
      } catch {
        // Recorded below
      }

      store.recordEvent({
        kind: 'conversion',
        eventName: event,
        identifier: resolvedIdentifier,
        payload: {
          value: opts?.value ?? null,
          metadata: opts?.metadata ?? {},
        },
        deliveryStatus: store.getSnapshot().config.enableEvents ? 'queued' : 'error',
        errorMessage: store.getSnapshot().config.enableEvents
          ? undefined
          : 'enableEvents is false; Flagsmith SDK dropped conversion.',
      });
    },

    trackExposureEvent(
      featureName: string,
      opts?: {
        identifier?: string | null;
        value?: IFlagsmithValue;
        traits?: ITraits;
        metadata?: Record<string, unknown>;
      }
    ): void {
      const resolvedIdentifier =
        opts && 'identifier' in opts
          ? (opts.identifier ?? null)
          : (client.identity ?? store.getSnapshot().currentIdentifier);

      if (store.hasActiveOverrides()) {
        store.recordEvent({
          kind: 'override_muted',
          eventName: '$flag_exposure',
          featureName,
          identifier: resolvedIdentifier,
          payload: { feature: featureName, value: opts?.value ?? null, metadata: opts?.metadata ?? {} },
          deliveryStatus: 'muted_override',
          mutedReason: 'Local override active — manual exposure suppressed.',
        });
        return;
      }

      try {
        client.trackExposureEvent(featureName, opts);
      } catch {
        // Ignore
      }

      store.recordEvent({
        kind: 'exposure',
        eventName: '$flag_exposure',
        featureName,
        identifier: resolvedIdentifier,
        payload: { feature: featureName, value: opts?.value ?? null, metadata: opts?.metadata ?? {} },
        deliveryStatus: store.getSnapshot().config.enableEvents ? 'queued' : 'error',
      });
    },

    async flushEvents(): Promise<void> {
      const identifier = client.identity ?? store.getSnapshot().currentIdentifier;
      if (store.hasActiveOverrides()) {
        store.recordEvent({
          kind: 'flush',
          eventName: 'flushEvents()',
          identifier,
          payload: { skipped: true, reason: 'Local override active' },
          deliveryStatus: 'muted_override',
          mutedReason: 'Flush skipped while local override guard is active.',
        });
        return;
      }

      const cfg = store.getSnapshot().config;
      lastEventDelivery = null;

      try {
        await client.flushEvents();
        if (lastEventDelivery) {
          const delivery = lastEventDelivery as { status: number; ok: boolean; error?: string };
          store.updateQueuedEventsDelivery(
            delivery.ok ? 'delivered_2xx' : delivery.status === 0 ? 'offline_buffered' : 'error',
            delivery.status || undefined,
            delivery.error
          );
          store.recordEvent({
            kind: 'flush',
            eventName: 'flushEvents()',
            identifier,
            payload: { eventsApiUrl: cfg.eventsApiUrl ?? 'cloud-default' },
            deliveryStatus: delivery.ok
              ? 'delivered_2xx'
              : delivery.status === 0
                ? 'offline_buffered'
                : 'error',
            httpStatus: delivery.status || undefined,
            errorMessage: delivery.error,
          });
        } else {
          // If SDK buffer had no live HTTP call (e.g. offline/uninitialized or no queued items)
          const hasEventsUrl = Boolean(cfg.eventsApiUrl);
          store.updateQueuedEventsDelivery(
            cfg.enableEvents && hasEventsUrl ? 'offline_buffered' : 'error',
            undefined,
            cfg.enableEvents && hasEventsUrl
              ? 'Buffered locally — Flagsmith Docker not reachable on :8000'
              : 'Events pipeline not configured for local self-hosted endpoint'
          );
          store.recordEvent({
            kind: 'flush',
            eventName: 'flushEvents()',
            identifier,
            payload: { eventsApiUrl: cfg.eventsApiUrl ?? 'unconfigured' },
            deliveryStatus: cfg.enableEvents && hasEventsUrl ? 'offline_buffered' : 'error',
            errorMessage:
              cfg.enableEvents && hasEventsUrl
                ? 'Local Flagsmith not detected on :8000 (events remain buffered)'
                : 'Missing enableEvents or eventsApiUrl configuration',
          });
        }
      } catch (err) {
        const status = extractHttpStatus(err);
        const msg = err instanceof Error ? err.message : 'Flush failed';
        store.updateQueuedEventsDelivery('error', status, msg);
        store.recordEvent({
          kind: 'flush',
          eventName: 'flushEvents()',
          identifier,
          payload: { eventsApiUrl: cfg.eventsApiUrl },
          deliveryStatus: 'error',
          httpStatus: status,
          errorMessage: msg,
        });
      }
    },
  };

  return wrapped;
}
