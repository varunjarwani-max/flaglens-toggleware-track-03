import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

export interface FlagLensVitePluginOptions {
  /** Base URL of your self-hosted Flagsmith instance (server-side only). Defaults to http://localhost:8000 */
  target?: string;
  /** Flagsmith Organisation Management API Key (server-side only — NEVER prefix with VITE_). */
  managementApiKey?: string;
  /** Route prefix handled by this dev middleware. Defaults to /api/flagsmith-proxy */
  basePath?: string;
}

/**
 * Strict allowlist matching only Flagsmith Experimentation Management API paths.
 * Prevents SSRF and path traversal by rejecting arbitrary paths or host overrides.
 */
const ALLOWED_EXPERIMENT_PATH =
  /^\/api\/v1\/environments\/[A-Za-z0-9_-]{1,128}\/experiments(?:\/\d{1,12}(?:\/results(?:\/refresh)?)?)?\/?$/;

function sendJson(res: ServerResponse, statusCode: number, body: Record<string, unknown>): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

export function flagLensVitePlugin(options: FlagLensVitePluginOptions = {}): Plugin {
  const basePath = (options.basePath ?? '/api/flagsmith-proxy').replace(/\/$/, '');

  return {
    name: 'flaglens-flagsmith-dev-proxy',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        const reqUrl = req.url ?? '';
        if (!reqUrl.startsWith(basePath + '/')) {
          next();
          return;
        }

        const method = (req.method ?? 'GET').toUpperCase();
        if (method !== 'GET' && method !== 'POST') {
          sendJson(res, 405, { error: 'Only GET and POST requests are allowed by FlagLens proxy.' });
          return;
        }

        const rawSubPath = reqUrl.slice(basePath.length);
        const pathWithoutQuery = rawSubPath.split('?')[0];

        if (pathWithoutQuery.includes('..') || !ALLOWED_EXPERIMENT_PATH.test(pathWithoutQuery)) {
          sendJson(res, 400, {
            error: 'Disallowed proxy path. FlagLens proxy only allows Flagsmith experiment result routes.',
          });
          return;
        }

        const targetBase = (options.target ?? process.env.FLAGSMITH_API_URL ?? 'http://localhost:8000').replace(
          /\/$/,
          ''
        );
        const managementApiKey = options.managementApiKey ?? process.env.FLAGSMITH_MANAGEMENT_API_KEY ?? '';

        if (!managementApiKey) {
          sendJson(res, 200, {
            _flaglensDemoFallback: true,
            note: 'FLAGSMITH_MANAGEMENT_API_KEY is not set in .env yet — displaying deterministic demo Bayesian snapshot.',
          });
          return;
        }

        let upstreamUrl: URL;
        try {
          upstreamUrl = new URL(pathWithoutQuery, targetBase);
          if (upstreamUrl.protocol !== 'http:' && upstreamUrl.protocol !== 'https:') {
            sendJson(res, 400, { error: 'Invalid upstream Flagsmith URL protocol.' });
            return;
          }
        } catch {
          sendJson(res, 500, { error: 'Invalid FLAGSMITH_API_URL configuration.' });
          return;
        }

        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 5000);
          const upstream = await fetch(upstreamUrl.toString(), {
            method,
            headers: {
              Authorization: `Api-Key ${managementApiKey}`,
              Accept: 'application/json',
              'Content-Type': 'application/json',
            },
            signal: controller.signal,
          });
          clearTimeout(timer);

          const text = await upstream.text();
          res.statusCode = upstream.status;
          res.setHeader('Content-Type', upstream.headers.get('content-type') ?? 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(text);
        } catch {
          sendJson(res, 200, {
            _flaglensDemoFallback: true,
            note: `Local Flagsmith not reachable at ${targetBase} — displaying deterministic demo Bayesian snapshot.`,
          });
        }
      });
    },
  };
}
