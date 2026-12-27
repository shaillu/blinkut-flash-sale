# Blinkut flash sale core
Run: `docker compose up`, then `k6 run load.js`. API on :8080. Change the secrets before deploying.
The k6 `reserved` count above 100 means oversell.

## Events (Redis stream `events`, field `e`)
Envelope: `{event_id, type, key, cid, ts, data}`
- `stock.changed`: data `{store_id, product_id, available, version}`; key `store:product`
- `order.created|paid|cancelling|confirmed|cancelled|refund_required`: data `{order_id}`

## Consistency
- Inventory is strongly consistent (conditional UPDATE in Postgres). The read model is eventual.
- Outbox gives at-least-once delivery. Consumers are idempotent.
- Per-product order: the stock row lock is held while the outbox row is written; one relay, one consumer per group.
- Saga: PENDING -> PAID -> CONFIRMED, or CANCELLING -> CANCELLED. Late success -> REFUND_REQUIRED.

## Replay
`docker compose stop catalog`, then in redis-cli: `DEL store:<id>` and `XGROUP SETID events catalog 0`, then start catalog.

## Why Redis Streams
Already needed for cache and limits; consumer groups and replay with little operating cost.
Trade-off: weaker durability than Kafka (AOF can lose about 1s of writes, after the outbox marked them sent).

## At 10x, likely to break first (not measured)
The single hot stock row, then the single relay and consumer.

## Not done yet
OpenAPI, AI ops copilot/MCP, dashboard, log correlation through the saga driver, unit and chaos tests,
DLQ replay tool, a true queued waiting room (current one is per-second admission), bonuses.
