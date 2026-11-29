# FlagLens Architecture Blueprint

This document explains the internal design decisions behind **FlagLens (`@flaglens/devtools`)**, its self-hosted Flagsmith v2.291.0+ Postgres-only topology, the five automated Experiment Doctor diagnostics, and the security boundaries of the local dev proxy.

---

## 1. Local Postgres-Only Flagsmith Topology (16GB RAM Budget)

Flagsmith v2.291.0+ supports running full Experimentation analytics directly on PostgreSQL (`USE_POSTGRES_FOR_ANALYTICS=true` + `EXPERIMENTATION_ENABLED=true`), eliminating the memory footprint of Kafka, ClickHouse, and Redis (~6-8GB RAM saved).

Our `docker-compose.yml` provisions four lightweight services:
1. **`postgres:15.5-alpine`** — Single source of truth for flags, environments, identities, exposure/conversion events, and experiment aggregates (`pgdata` named volume + `pg_isready` healthcheck).
2. **`migrate-db`** — One-shot migration runner (`command: migrate`) blocking Flagsmith boot until schema migrations complete cleanly.
3. **`flagsmith`** (`:8000`) — Core Django API & Dashboard (`command: serve`) with `CACHE_ENVIRONMENT_DOCUMENT_SECONDS=15` so newly created experiments evaluate almost immediately during local development.
4. **`flagsmith-task-processor`** (`:8001`) — Background worker (`command: run-task-processor`, `TASK_RUN_METHOD=TASK_PROCESSOR`) executing experiment refreshes and event aggregation jobs.

---

## 2. `@flaglens/devtools` Package Architecture

```text
packages/flaglens-devtools/src/
├── types.ts              # Public TypeScript interfaces (zero runtime overhead)
├── diagnostics.ts        # Pure functions: 5 Experiment Doctor checks + Bayesian CI verdict
├── diagnostics.test.ts   # Deterministic node:test unit tests for all rules & edge cases
├── store.ts              # External-store state manager (sessionStorage overrides + event ring buffer)
├── withFlagLens.ts       # Non-invasive Proxy/Wrapper around @flagsmith/flagsmith >=12.4.0
├── vitePlugin.ts         # Strict allowlisted dev proxy (/api/flagsmith-proxy)
├── FlagLensOverlay.tsx   # Floating 4-tab DevTools drawer (Ctrl+Shift+F)
└── index.ts              # Clean package exports
```

### Key Invariant: Zero-Pollution QA Overrides

Whenever any key exists in `sessionStorage['flaglens_overrides_v1']`:
- `hasFeature()`, `getValue()`, `getAllFlags()`, and `getExperimentFlag()` return the local override seamlessly so UI layouts update instantly.
- `getExperimentFlag()`, `trackExposureEvent()`, `trackEvent()`, and `flushEvents()` **suppress outbound network calls** to Flagsmith and record a `muted_override` entry in the Event Inspector.
- The overlay displays a persistent amber guard banner: **`Override Active — Experiment Events Muted`**.

---

## 3. Experiment Doctor Ruleset (`diagnostics.ts`)

| Rule ID | Failure Mode Caught | Trigger Condition |
| :--- | :--- | :--- |
| `visitor-id-stability` | Bucket flickering & inflated exposure denominators | Observed `identifier` set contains `> 1` distinct ID across calls/reloads, or identifier is missing |
| `variant-key-presence` | Silent `0 exposures` in Flagsmith Experimentation | Evaluated experiment/multivariate flag lacks a non-empty `variant` key |
| `self-hosted-events-url` | Events leaking to Flagsmith Cloud instead of `:8000` | `api` points to `localhost`/`127.0.0.1` while `eventProcessorConfig.eventsApiUrl` is unset, mismatched, or `enableEvents !== true` |
| `identifier-alignment` | Orphaned conversions failing attribution join | `trackEvent()` conversion `identifier` does not appear in prior `getExperimentFlag()` exposure `identifier`s |
| `offline-fallback-handler` | Blank/crashing UI during container restarts | Neither `defaultFlagHandler` (`default_flag_handler`) nor `defaultFlags` fallback is configured |

---

## 4. Bayesian Credible-Interval Decision Gate

Rather than showing raw p-values or tempting engineers to peek early at point estimates, the Bayesian Results drawer inspects Flagsmith's 95% credible interval `[lower, upper]` for relative lift:

- **`lower <= 0 && upper >= 0` (Crosses Zero):** Marked **`Inconclusive — Keep Running`** in amber, visually highlighting the 0% vertical threshold crossing inside the interval bar.
- **`lower > 0` (Clears Zero Positively):** Marked **`Shippable Winner`** in green.
- **`upper < 0` (Clears Zero Negatively):** Marked **`Regression — Do Not Ship`** in crimson.

---

## 5. Dev-Proxy Security Boundaries (`vitePlugin.ts`)

Flagsmith's Experiment Results endpoint requires an Organisation `Authorization: Api-Key` header, which must never ship in client bundles:
- `FLAGSMITH_MANAGEMENT_API_KEY` is read strictly on the Node.js Vite dev server (`process.env`).
- Incoming requests to `/api/flagsmith-proxy/*` are validated against a strict regex allowlist permitting only `GET`/`POST` to `/api/v1/environments/{env_key}/experiments/{id}/results(/refresh)/`.
- Any path containing `..` or targeting outside the allowlist is rejected with HTTP `400`, preventing SSRF or unintended Management API mutations.
