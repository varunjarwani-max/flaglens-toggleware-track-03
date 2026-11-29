#!/usr/bin/env python3
"""
FlagLens Demo Seeder for Self-Hosted Flagsmith v2.291.0+ Experimentation (Postgres-Only).

End-to-end steps:
1. Creates multivariate flag `checkout_cta_layout` with explicit keyed variations
   (`control`, `variant_trust_bar`) — never keyless!
2. Creates occurrence metric `checkout_completed` via Management API.
3. Creates and starts the Bayesian experiment on `checkout_cta_layout`.
4. Simulates 400 unique persistent visitor sessions using `flagsmith>=6.3.0`
   with `EventProcessorConfig(max_buffer_items=1)`, flushes events, and triggers
   `POST .../results/refresh/`.
5. Prints exact local Flagsmith dashboard URL and demo storefront URL.
"""

from __future__ import annotations

import os
import random
import sys
from typing import Any

import requests
from dotenv import load_dotenv
from flagsmith import Flagsmith
from flagsmith.models import DefaultFlag

try:
    from flagsmith.events import EventProcessorConfig
except ImportError:
    EventProcessorConfig = None  # type: ignore[assignment]


FLAG_NAME = "checkout_cta_layout"
METRIC_NAME = "checkout_completed"
EXPERIMENT_NAME = "Checkout CTA Layout — Instant Trust Summary"
TOTAL_SESSIONS = 400
CONTROL_CONVERSION_RATE = 0.118
VARIANT_CONVERSION_RATE = 0.205


def require_env(name: str) -> str:
    value = os.getenv(name, "").strip()
    if not value:
        print(f"[seed_demo] Missing required environment variable: {name}", file=sys.stderr)
        print("Set it in .env (copied from .env.example) and retry.", file=sys.stderr)
        sys.exit(1)
    return value


class FlagsmithManagementClient:
    def __init__(self, base_url: str, api_key: str) -> None:
        self.base_url = base_url.rstrip("/")
        self.session = requests.Session()
        self.session.headers.update(
            {
                "Authorization": f"Api-Key {api_key}",
                "Content-Type": "application/json",
                "Accept": "application/json",
            }
        )

    def _url(self, path: str) -> str:
        return f"{self.base_url}/{path.lstrip('/')}"

    def request(self, method: str, path: str, **kwargs: Any) -> Any:
        resp = self.session.request(method, self._url(path), timeout=15, **kwargs)
        if not resp.ok:
            raise RuntimeError(
                f"Flagsmith Management API {method} {path} failed ({resp.status_code}): {resp.text}"
            )
        if not resp.text.strip():
            return {}
        return resp.json()

    def _find_variant_option_id(
        self, project_id: str, feature_id: int, inline_options: list[dict[str, Any]] | None = None
    ) -> int:
        options = inline_options or []
        if not options:
            fetched = self.request(
                "GET", f"/api/v1/projects/{project_id}/features/{feature_id}/mv-options/"
            )
            options = fetched.get("results", fetched if isinstance(fetched, list) else [])

        for opt in options:
            if opt.get("key") == "variant_trust_bar" or opt.get("string_value") == "variant_trust_bar":
                return int(opt["id"])

        created_opt = self.request(
            "POST",
            f"/api/v1/projects/{project_id}/features/{feature_id}/mv-options/",
            json={
                "type": "unicode",
                "string_value": "variant_trust_bar",
                "key": "variant_trust_bar",
                "default_percentage_allocation": 0,
            },
        )
        return int(created_opt["id"])

    def ensure_multivariate_flag(self, project_id: str) -> tuple[dict[str, Any], int]:
        existing = self.request("GET", f"/api/v1/projects/{project_id}/features/?search={FLAG_NAME}")
        results = existing.get("results", existing if isinstance(existing, list) else [])
        for feat in results:
            if feat.get("name") == FLAG_NAME:
                variant_option_id = self._find_variant_option_id(
                    project_id=project_id, feature_id=int(feat["id"])
                )
                print(
                    f"[1/5] Found existing multivariate flag `{FLAG_NAME}` (id={feat['id']}, "
                    f"variant_trust_bar option_id={variant_option_id})."
                )
                return feat, variant_option_id

        payload = {
            "name": FLAG_NAME,
            "type": "MULTIVARIATE",
            "initial_value": "control",
            "default_enabled": True,
            "description": "A/B test comparing Standard Single-Column Checkout vs Compact Checkout with Instant Trust Summary.",
            "multivariate_options": [
                {
                    "type": "unicode",
                    "string_value": "variant_trust_bar",
                    "key": "variant_trust_bar",
                    "default_percentage_allocation": 0,
                }
            ],
        }
        created = self.request("POST", f"/api/v1/projects/{project_id}/features/", json=payload)
        variant_option_id = self._find_variant_option_id(
            project_id=project_id,
            feature_id=int(created["id"]),
            inline_options=created.get("multivariate_options"),
        )
        print(
            f"[1/5] Created multivariate flag `{FLAG_NAME}` (id={created['id']}) "
            f"with control initial_value and keyed option `variant_trust_bar` (option_id={variant_option_id})."
        )
        return created, variant_option_id

    def ensure_occurrence_metric(self, env_key: str) -> dict[str, Any]:
        existing = self.request("GET", f"/api/v1/environments/{env_key}/experiment-metrics/")
        results = existing.get("results", existing if isinstance(existing, list) else [])
        for metric in results:
            definition = metric.get("definition") or {}
            if (
                (isinstance(definition, dict) and definition.get("event") == METRIC_NAME)
                or metric.get("event_name") == METRIC_NAME
                or metric.get("name") == METRIC_NAME
            ):
                print(f"[2/5] Found existing occurrence metric `{METRIC_NAME}` (id={metric['id']}).")
                return metric

        payload = {
            "name": "Checkout Completed",
            "aggregation": "occurrence",
            "direction": "up",
            "definition": {"version": 1, "event": METRIC_NAME},
        }
        created = self.request("POST", f"/api/v1/environments/{env_key}/experiment-metrics/", json=payload)
        print(f"[2/5] Created occurrence metric `{METRIC_NAME}` (id={created['id']}).")
        return created

    def ensure_running_experiment(
        self, env_key: str, feature_id: int, metric_id: int, variant_option_id: int
    ) -> dict[str, Any]:
        existing = self.request("GET", f"/api/v1/environments/{env_key}/experiments/")
        results = existing.get("results", existing if isinstance(existing, list) else [])
        for exp in results:
            if exp.get("feature") == feature_id or exp.get("name") == EXPERIMENT_NAME:
                exp_id = exp["id"]
                if exp.get("status") != "running":
                    self.request("POST", f"/api/v1/environments/{env_key}/experiments/{exp_id}/start/")
                print(f"[3/5] Experiment `{EXPERIMENT_NAME}` is running (id={exp_id}).")
                return exp

        payload = {
            "name": EXPERIMENT_NAME,
            "feature": feature_id,
            "hypothesis": "Surfacing instant studio warranty & return trust cues adjacent to the checkout CTA lifts checkout_completed conversion.",
            "metrics": [{"metric": metric_id, "expected_direction": "increase"}],
            "experiment_rollout": {
                "enabled": True,
                "rollout_percentage": 100,
                "feature_state_value": {"type": "string", "value": "control"},
                "multivariate_feature_state_values": [
                    {"multivariate_feature_option": variant_option_id, "percentage_allocation": 50}
                ],
            },
        }
        created = self.request("POST", f"/api/v1/environments/{env_key}/experiments/", json=payload)
        exp_id = created["id"]
        self.request("POST", f"/api/v1/environments/{env_key}/experiments/{exp_id}/start/")
        print(f"[3/5] Created and started experiment `{EXPERIMENT_NAME}` (id={exp_id}).")
        return created

    def refresh_results(self, env_key: str, experiment_id: int) -> dict[str, Any] | None:
        path = f"/api/v1/environments/{env_key}/experiments/{experiment_id}/results/refresh/"
        resp = self.session.request("POST", self._url(path), timeout=15)
        if resp.status_code == 429:
            print(
                f"[5/5] Results refresh rate-limited (HTTP 429) for experiment id={experiment_id}. "
                "Flagsmith allows one manual refresh every 5 minutes — cached results remain available."
            )
            return None
        if not resp.ok:
            raise RuntimeError(
                f"Flagsmith Management API POST {path} failed ({resp.status_code}): {resp.text}"
            )
        print(f"[5/5] Triggered Bayesian results refresh for experiment id={experiment_id}.")
        if not resp.text.strip():
            return {}
        return resp.json()


def simulate_sessions(
    api_url: str,
    events_url: str,
    server_sdk_key: str,
    total_sessions: int = TOTAL_SESSIONS,
) -> dict[str, dict[str, int]]:
    rng = random.Random(42)

    sdk_kwargs: dict[str, Any] = {
        "environment_key": server_sdk_key,
        "api_url": f"{api_url.rstrip('/')}/api/v1/",
        "default_flag_handler": lambda name: DefaultFlag(
            enabled=(name == FLAG_NAME),
            value="control" if name == FLAG_NAME else None,
        ),
    }

    if EventProcessorConfig is not None:
        sdk_kwargs["enable_events"] = True
        sdk_kwargs["event_processor_config"] = EventProcessorConfig(
            events_api_url=f"{events_url.rstrip('/')}/api/",
            max_buffer_items=1,
        )

    client = Flagsmith(**sdk_kwargs)
    tally = {
        "control": {"exposures": 0, "conversions": 0},
        "variant_trust_bar": {"exposures": 0, "conversions": 0},
    }

    for i in range(1, total_sessions + 1):
        visitor_id = f"seed_visitor_{i:04d}"
        flags = client.get_identity_flags(identifier=visitor_id)

        if hasattr(flags, "get_experiment_flag"):
            exp_flag = flags.get_experiment_flag(FLAG_NAME)
            variant_key = str(getattr(exp_flag, "variant", None) or getattr(exp_flag, "value", "control"))
        else:
            variant_key = str(flags.get_feature_value(FLAG_NAME) or "control")

        bucket = "variant_trust_bar" if variant_key == "variant_trust_bar" else "control"
        tally[bucket]["exposures"] += 1

        threshold = VARIANT_CONVERSION_RATE if bucket == "variant_trust_bar" else CONTROL_CONVERSION_RATE
        if rng.random() < threshold:
            tally[bucket]["conversions"] += 1
            if hasattr(client, "track_event"):
                client.track_event(
                    event_name=METRIC_NAME,
                    identifier=visitor_id,
                    metadata={"variant": bucket, "order_value_usd": 340},
                )

    if hasattr(client, "flush_events"):
        client.flush_events()

    return tally


def main() -> None:
    load_dotenv()

    api_url = os.getenv("FLAGSMITH_API_URL", "http://localhost:8000").rstrip("/")
    project_id = os.getenv("FLAGSMITH_PROJECT_ID", "1").strip()
    management_key = require_env("FLAGSMITH_MANAGEMENT_API_KEY")
    env_key = require_env("FLAGSMITH_ENVIRONMENT_KEY")
    server_sdk_key = require_env("FLAGSMITH_SERVER_SDK_KEY")

    mgmt = FlagsmithManagementClient(base_url=api_url, api_key=management_key)
    feature, variant_option_id = mgmt.ensure_multivariate_flag(project_id=project_id)
    metric = mgmt.ensure_occurrence_metric(env_key=env_key)
    experiment = mgmt.ensure_running_experiment(
        env_key=env_key,
        feature_id=int(feature["id"]),
        metric_id=int(metric["id"]),
        variant_option_id=variant_option_id,
    )

    print(f"[4/5] Simulating {TOTAL_SESSIONS} unique persistent user sessions and flushing events...")
    tally = simulate_sessions(
        api_url=api_url,
        events_url=api_url,
        server_sdk_key=server_sdk_key,
        total_sessions=TOTAL_SESSIONS,
    )

    exp_id = int(experiment["id"])
    mgmt.refresh_results(env_key=env_key, experiment_id=exp_id)

    print("\n--- Seed Summary ---")
    for bucket, stats in tally.items():
        rate = (stats["conversions"] / stats["exposures"] * 100) if stats["exposures"] else 0.0
        print(f"  {bucket:<20} exposures={stats['exposures']:>3}  conversions={stats['conversions']:>3}  cr={rate:.1f}%")

    print("\n--- Ready ---")
    print(f"  Flagsmith Dashboard : {api_url}/project/{project_id}/environment/{env_key}/experiments/{exp_id}")
    print("  Demo Storefront URL : http://localhost:3000")
    print("  Toggle FlagLens     : Ctrl+Shift+F")


if __name__ == "__main__":
    main()
