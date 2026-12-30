# Blinkut flash sale

Live link: https://resolutions-getting-balanced-encourages.trycloudflare.com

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
My work:
- Set up the environment (Docker, Git, Cloudflare tunnel) and ran all services.
- Load tested with k6, locally (500 users) and on the live link (150 users).
- Collected logs and database evidence for failures, applied the fixes and re-tested.
- Verified zero oversell: 100 confirmed orders for 100 units.
- Verified the live reserve, checkout and confirm flow, and published the repo and live link.

AI help: Claude (Anthropic) generated the code, schema, Docker setup, load test and docs, and guided debugging and deployment.

