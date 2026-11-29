# FlagLens (`@flaglens/devtools`)

**FlagLens is an open-source drop-in Browser DevTools Overlay and real-time "Experiment Doctor" that makes self-hosted Flagsmith Experimentation effortless to wire, QA safely, and interpret with Bayesian rigor.**

Built for **Toggle Wars (WeMakeDevs x Flagsmith) — Track 03 ("Build on Open Source Flagsmith")**, FlagLens runs completely locally on a 16GB RAM laptop using Flagsmith v2.291.0+ Postgres-only Experimentation (zero Kafka, zero ClickHouse, zero Redis).

---

## Architecture

```text
+-----------------------------------------------------------------------------+
|  Browser (http://localhost:3000)                                            |
|  +-----------------------------------+   +-------------------------------+  |
|  | Demo Storefront (Kestrel Audio)   |   | <FlagLensOverlay />           |  |
|  |  - checkout_cta_layout A/B test   |<->| 1. Live Flags & Overrides     |  |
|  |  - "Simulate Wiring Bug" toggle   |   |    (sessionStorage + Mute)    |  |
|  +-----------------+-----------------+   | 2. Real-Time Event Inspector  |  |
|                    |                     | 3. Experiment Doctor (5 rules)|  |
|                    v                     | 4. Bayesian Results Drawer    |  |
|  +-----------------------------------+   +---------------+---------------+  |
|  | withFlagLens(flagsmithClient)     |                   |                  |
|  |  - @flagsmith/flagsmith >=12.4.0  |                   | GET/POST         |
|  +-----------------+-----------------+                   v                  |
+--------------------|-------------------------------------|------------------+
                     | Flags: /api/v1/                     | /api/flagsmith-proxy
                     | Events: /api/                       v (Vite dev-proxy adds
                     |                       Authorization: Api-Key server-side)
                     v                                     |
+----------------------------------------------------------+------------------+
|  Docker Compose (Postgres-Only Flagsmith v2.291.0+)                         |
|  +------------------+   +---------------------+   +----------------------+  |
|  | flagsmith :8000  |<->| postgres:15.5-alpine|<->| task-processor :8001 |  |
|  +------------------+   +---------------------+   +----------------------+  |
+-----------------------------------------------------------------------------+
```

```mermaid
flowchart LR
  App[React App + Demo Storefront] --> Wrapper["withFlagLens(flagsmith)"]
  Wrapper --> Overlay["<FlagLensOverlay /> (Ctrl+Shift+F)"]
  Wrapper -->|"Flags: localhost:8000/api/v1/"| Flagsmith["Flagsmith v2.291.0+ (:8000)"]
  Wrapper -->|"Events: localhost:8000/api/"| Flagsmith
  Overlay -->|"/api/flagsmith-proxy"| Proxy["Vite Dev-Proxy (Injects Api-Key)"]
  Proxy -->|"Management API"| Flagsmith
  Flagsmith --> PG[("Postgres 15.5 (Flags + Analytics + Experiments)")]
  TP["Flagsmith Task Processor (:8001)"] --> PG
```

---

## 2-Command Quickstart

> Prerequisites: Docker Compose v2, Node.js 20+, Python 3.10+ (`pip install -r scripts/requirements.txt`).

```bash
# 1. Configure local environment & boot Postgres-only Flagsmith v2.291.0+
cp .env.example .env && docker compose up -d

# 2. Seed experiment + 400 user sessions & start the demo storefront
make demo
```

Open:
- **Demo Storefront + FlagLens Overlay:** `http://localhost:3000` (press **`Ctrl+Shift+F`** or click **FlagLens** in the bottom-right corner)
- **Self-Hosted Flagsmith Dashboard:** `http://localhost:8000`

*(First run note: after signing up on `http://localhost:8000`, copy your Organisation Management API Key, Environment Client Key, and Server SDK Key into `.env`, then run `make demo` to seed live Postgres data. Even before Docker is configured, the storefront runs cleanly with offline defaults and full Experiment Doctor / Event Inspector / Override Muting support.)*

---

## Environment Variables (`.env.example`)

All secrets remain in `.env` (gitignored). Never expose `FLAGSMITH_MANAGEMENT_API_KEY` or `FLAGSMITH_SERVER_SDK_KEY` with a `VITE_` prefix.

| Variable | Scope | Purpose |
| :--- | :--- | :--- |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Docker Compose | Local Postgres 15.5 credentials for Flagsmith + Postgres Experimentation |
| `DJANGO_SECRET_KEY` | Docker Compose | Django cryptographic signing key for Flagsmith container |
| `WAREHOUSE_CREDENTIALS_SECRET` | Docker Compose | Fernet key required by Flagsmith v2.291.0+ Experimentation engine |
| `FLAGSMITH_DOMAIN` | Docker Compose | Set to `localhost:8000` for local self-hosted instance |
| `CACHE_ENVIRONMENT_DOCUMENT_SECONDS` | Docker Compose | Set to `15` so flag/experiment changes propagate rapidly locally |
| `FLAGSMITH_API_URL` | Server / Script | Base Flagsmith URL (`http://localhost:8000`) used by proxy & seeder |
| `FLAGSMITH_MANAGEMENT_API_KEY` | Server / Script | Organisation API key injected server-side by `/api/flagsmith-proxy` |
| `FLAGSMITH_PROJECT_ID` | Script | Target Flagsmith Project ID (default `1`) |
| `FLAGSMITH_ENVIRONMENT_KEY` | Script | Environment API key for Management API experiment routes |
| `FLAGSMITH_SERVER_SDK_KEY` | Script | Server-side SDK key (`ser.*`) used by `scripts/seed_demo.py` |
| `VITE_FLAGSMITH_ENV_KEY` | Browser | Public client-side environment key for `@flagsmith/flagsmith` |
| `VITE_FLAGSMITH_API_URL` | Browser | Explicit local flag evaluation API (`http://localhost:8000/api/v1/`) |
| `VITE_FLAGSMITH_EVENTS_URL` | Browser | **Critical:** explicit local events endpoint (`http://localhost:8000/api/`) |
| `VITE_FLAGSMITH_EXPERIMENT_ID` | Browser | Active experiment ID displayed in the Bayesian Results drawer |

---

## How Flagsmith Is Core

FlagLens is built specifically around Flagsmith v2.291.0+ Experimentation primitives—not as a generic flag wrapper:

1. **Real `@flagsmith/flagsmith` v12.4.0+ Events Pipeline:** Instruments `getExperimentFlag()`, `trackEvent()`, `trackExposureEvent()`, and `flushEvents()` directly, catching the #1 self-hosted gotcha (forgetting `eventProcessorConfig.eventsApiUrl: "http://localhost:8000/api/"` while `api` points to localhost).
2. **Variant Key Enforcement:** Flagsmith Experimentation silently logs 0 exposures for keyless multivariate options. Experiment Doctor inspects live evaluated flags and flags missing `variant` keys immediately with exact creation snippets.
3. **Zero-Pollution QA Overrides:** Developers QAing checkout layouts locally often corrupt live experiment counts. `@flaglens/devtools` stores overrides strictly in `sessionStorage` and automatically mutes outbound `$flag_exposure` and `trackEvent` calls with a visible **"Override Active — Experiment Events Muted"** guard.
4. **Native Postgres Bayesian Readouts:** Queries `GET /api/v1/environments/{env_key}/experiments/{id}/results/` and `POST .../results/refresh/` through a strict allowlisted Vite dev-proxy, highlighting whether the **95% credible interval crosses zero**.

---

## How to Reuse `@flaglens/devtools` in Any React App (5 Lines)

```tsx
import flagsmith from '@flagsmith/flagsmith';
import { withFlagLens, FlagLensOverlay } from '@flaglens/devtools';

const client = withFlagLens(flagsmith, { defaultFlagHandler: (k) => ({ enabled: false, value: null }) });
// Render anywhere inside your React tree (toggle with Ctrl+Shift+F):
<FlagLensOverlay client={client} />;
```

To enable the **Bayesian Results** tab locally without CORS issues or exposing your Management API key to the browser, register the optional Vite plugin in `vite.config.ts`:

```ts
import { flagLensVitePlugin } from '@flaglens/devtools/vite';
export default defineConfig({ plugins: [react(), flagLensVitePlugin()] });
```

---

## Track 01 Experiment Hypothesis & Bayesian Readout

- **Surface:** Kestrel Audio Studio Hardware Checkout (`apps/demo-storefront`)
- **Multivariate Flag:** `checkout_cta_layout`
  - `control` (50%): **Standard Single-Column Checkout**
  - `variant_trust_bar` (50%): **Compact Checkout with Instant Trust Summary** (places 2-year calibration warranty, 30-day audition return, and insured 48h dispatch directly beside the payment CTA)
- **Primary Occurrence Metric:** `checkout_completed`
- **Hypothesis:** Surfacing hardware warranty and return assurances immediately adjacent to the primary payment button reduces last-mile checkout hesitation and increases `checkout_completed` conversion rate.
- **Seeded 400-Session Bayesian Readout (`scripts/seed_demo.py`):**
  - `control`: 204 exposures, 24 conversions (`11.8%` CR)
  - `variant_trust_bar`: 196 exposures, 41 conversions (`20.9%` CR), `+77.8%` relative lift, `98.6%` win probability, 95% credible interval `[+14.2%, +148.5%]` — **Clears 0% → Shippable Winner**.
  - Early-sample contrast (`N=96`, toggleable in the Bayesian Results drawer): 95% credible interval `[-34.0%, +91.0%]` — **Crosses 0% → Inconclusive — Keep Running**.

---

## Verification & Unit Tests

```bash
# Run all 5 Experiment Doctor + Bayesian verdict unit tests
make test

# Verify zero secrets or ser.* keys are committed
make check-secrets
```

---

## Known Limitations

- **Dev-Only Proxy Plugin:** `flagLensVitePlugin` is intended exclusively for local Vite development (`configureServer`). Production deployments should never ship `<FlagLensOverlay />` or proxy Flagsmith Management API keys without proper RBAC authentication.
- **First-Time Flagsmith Admin Bootstrap:** Self-hosted Flagsmith requires creating your initial admin account and Organisation API Key in `http://localhost:8000` once before `scripts/seed_demo.py` can authenticate via `FLAGSMITH_MANAGEMENT_API_KEY`.
- **Single-Experiment Focus in Drawer:** The Bayesian Results drawer currently tracks one configured `experimentId` at a time rather than paginating across multiple concurrent experiments.
- **Session-Scoped Overrides:** Local overrides persist in `sessionStorage` intentionally so closing the tab automatically restores clean Flagsmith evaluations; they are not synced across browser tabs.
