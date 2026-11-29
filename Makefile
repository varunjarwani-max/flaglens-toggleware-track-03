.PHONY: help up down logs demo seed dev test lint check-secrets

SHELL := /usr/bin/env bash

help:
	@echo "FlagLens (@flaglens/devtools) — Local Stack & Demo Targets"
	@echo ""
	@echo "  make up            Start Flagsmith v2.291.0+ Postgres-only stack"
	@echo "  make demo          Wait for Flagsmith, seed experiment + 400 sessions, start demo storefront"
	@echo "  make seed          Run scripts/seed_demo.py against local Flagsmith"
	@echo "  make dev           Start demo storefront dev server on http://localhost:3000"
	@echo "  make test          Run @flaglens/devtools Experiment Doctor unit tests"
	@echo "  make check-secrets Verify no real API keys or server SDK keys are tracked in git"
	@echo "  make down          Stop Docker Compose stack"

up:
	@if [ ! -f .env ]; then \
		cp .env.example .env; \
		echo "Created .env from .env.example — fill in FLAGSMITH_* keys after first login."; \
	fi
	docker compose up -d

down:
	docker compose down

logs:
	docker compose logs -f flagsmith flagsmith-task-processor

seed:
	@set -a; [ -f .env ] && source .env; set +a; \
	python3 scripts/seed_demo.py

demo:
	@echo "Checking local Flagsmith health at http://localhost:8000/health/ ..."
	@for i in $$(seq 1 30); do \
		if curl -sf http://localhost:8000/health/ >/dev/null 2>&1; then \
			echo "Flagsmith is healthy."; \
			break; \
		fi; \
		if [ $$i -eq 30 ]; then \
			echo "Flagsmith not detected on http://localhost:8000 (starting storefront in sandbox preview mode)."; \
		else \
			sleep 2; \
		fi; \
	done
	@set -a; [ -f .env ] && source .env; set +a; \
	if [ -n "$$FLAGSMITH_MANAGEMENT_API_KEY" ] && [ -n "$$FLAGSMITH_ENVIRONMENT_KEY" ] && [ -n "$$FLAGSMITH_SERVER_SDK_KEY" ]; then \
		echo "Seeding Flagsmith experiment and 400 simulated user sessions..."; \
		python3 scripts/seed_demo.py; \
	else \
		echo "Note: Set FLAGSMITH_MANAGEMENT_API_KEY, FLAGSMITH_ENVIRONMENT_KEY, and FLAGSMITH_SERVER_SDK_KEY in .env to run scripts/seed_demo.py."; \
	fi
	@echo ""
	@echo "  Flagsmith Dashboard : http://localhost:8000"
	@echo "  FlagLens Demo App   : http://localhost:3000"
	@echo "  Toggle DevTools     : Ctrl+Shift+F"
	@echo ""
	npm run dev

dev:
	npm run dev

test:
	npx --yes tsx --test packages/flaglens-devtools/src/diagnostics.test.ts

lint:
	npm run lint

check-secrets:
	@echo "Scanning tracked files for leaked keys..."
	@if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then \
		! git grep -nE "ser\.[A-Za-z0-9]{16,}|Api-Key [A-Za-z0-9._-]{16,}" -- ':!.env.example' ':!Makefile' ':!README.md' ':!docs/*'; \
	else \
		echo "Not a git repo; running workspace grep check."; \
		! grep -rnE "ser\.[A-Za-z0-9]{16,}" packages apps scripts src --exclude-dir=node_modules; \
	fi
	@echo "Secret scan clean."
