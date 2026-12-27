# Blinkut flash sale

Live link: https://suppliers-ultram-dont-dolls.trycloudflare.com

## Setup
    cp .env.example .env    # then set your own secrets
    docker compose up -d
API on port 8080. See ARCHITECTURE.md.

## Test logins
`POST /api/eval/setup` with `{"store_id","product_id","stock","users"}` returns users with tokens. Send `Authorization: Bearer <token>`.

## Load test
    k6 run -e BASE=http://localhost:8080 load.js
Local laptop check (500 VUs, 3000 iterations, stock 100): database showed 100 confirmed, 0 available.
Laptop run: 3902 requests, p95 2.62 s, 0.02% errors, 64.6 req/s average. One reserve request hung for 60 s (cause not yet known). Live link run (Cloudflare quick tunnel to the same laptop that ran k6, 150 VUs, 1000 iterations, stock 100): 150.6 req/s, p95 323 ms, 0% errors, 100 confirmed, 0 unresolved.

## Events (Redis stream `events`)
Envelope `{event_id, type, key, cid, ts, data}`.
`stock.changed`: `{store_id, product_id, available, version}`. `order.created|paid|cancelling|confirmed|cancelled|refund_required`: `{order_id}`.

## Feature status
- Exercised by the load test: reserve, checkout, mock payment webhook, no oversell
- Written but not tested: TTL expiry, idempotent retries, catalog read model, notifications, load shedding
- Missing: OpenAPI, AI ops copilot/MCP, dashboard, unit and chaos tests, DLQ replay tool, bonuses

## AI usage log
I took help from Claude (Anthropic), which generated the services, database schema, Docker setup, load test and docs, and guided debugging and deployment.
I put in substantial hands-on work: setting up Docker, running the system, load testing, reporting errors, applying fixes, verifying zero oversell, using Git and GitHub, and deploying a public link.
This project improved my understanding of inventory concurrency, the checkout saga, the outbox pattern and load testing.
