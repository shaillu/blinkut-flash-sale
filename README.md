# Blinkut flash sale

Live link: (add after deployment)

## Setup
    cp .env.example .env    # then set your own secrets
    docker compose up -d
API on port 8080. See ARCHITECTURE.md.

## Test logins
`POST /api/eval/setup` with `{"store_id","product_id","stock","users"}` returns users with tokens. Send `Authorization: Bearer <token>`.

## Load test
    k6 run -e BASE=http://localhost:8080 load.js
Local laptop check (500 VUs, 3000 iterations, stock 100): database showed 100 confirmed, 0 available.
Requests per second, p95 and error rate on the deployment: not measured yet.

## Events (Redis stream `events`)
Envelope `{event_id, type, key, cid, ts, data}`.
`stock.changed`: `{store_id, product_id, available, version}`. `order.created|paid|cancelling|confirmed|cancelled|refund_required`: `{order_id}`.

## Feature status
- Exercised by the load test: reserve, checkout, mock payment webhook, no oversell
- Written but not tested: TTL expiry, idempotent retries, catalog read model, notifications, load shedding
- Missing: OpenAPI, AI ops copilot/MCP, dashboard, unit and chaos tests, DLQ replay tool, bonuses

## AI usage log
Claude (Anthropic) generated the services, schema, Docker setup, load test and docs, and suggested the load fixes.
I ran it locally, tested it and pushed it. (Add any other changes or tools.)
