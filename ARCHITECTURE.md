# Architecture

```mermaid
flowchart LR
  C[Client] --> G[nginx gateway]
  G --> CAT[catalog]
  G --> INV[inventory]
  G --> CHK[checkout + mock payment]
  CHK -->|hold, confirm, release| INV
  INV --> PG[(Postgres: inv, ord)]
  CHK --> PG
  INV -->|outbox relay| S[(Redis stream: events)]
  CHK -->|outbox relay| S
  S --> CAT
  S --> N[notify]
  CAT --> R[(Redis read model)]
```

## Data model
- `inv.stock(store_id, product_id, available, version)`, `available >= 0` enforced
- `inv.reservations(id, user_id, store_id, product_id, qty, status, expires_at)`
- `ord.orders(id, user_id, idem_key, reservation_id, status, done, updated_at)`, unique on `reservation_id` and `(user_id, idem_key)`
- `inv.outbox`, `ord.outbox` (`id, event, sent`)

Services share one Postgres server with separate schemas.

## Trade-offs
- Stock uses a conditional UPDATE: no oversell, but one hot row serialises writers.
- The product list is eventually consistent. Reserve always checks Postgres.
- Outbox delivery is at-least-once, so consumers must be idempotent.
- Redis Streams: little to operate and replayable, but less durable than Kafka.
- The waiting room is per-second admission, not a real queue.
- Under load, excess requests get 429 with Retry-After.
