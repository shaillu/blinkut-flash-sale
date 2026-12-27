CREATE SCHEMA inv; CREATE SCHEMA ord;
CREATE TABLE inv.stock(store_id text,product_id text,available int NOT NULL CHECK(available>=0),version bigint NOT NULL,PRIMARY KEY(store_id,product_id));
CREATE TABLE inv.reservations(id text PRIMARY KEY,user_id text,store_id text,product_id text,qty int,status text,expires_at timestamptz);
CREATE INDEX ON inv.reservations(expires_at) WHERE status IN('HELD','PAYING');
CREATE TABLE inv.outbox(id bigserial PRIMARY KEY,event jsonb,sent boolean DEFAULT false);
CREATE INDEX ON inv.outbox(id) WHERE NOT sent;
CREATE TABLE ord.orders(id text PRIMARY KEY,user_id text,idem_key text,reservation_id text UNIQUE,status text,done boolean DEFAULT false,updated_at timestamptz DEFAULT now(),UNIQUE(user_id,idem_key));
CREATE TABLE ord.outbox(LIKE inv.outbox INCLUDING ALL);
CREATE SEQUENCE ord.outbox_seq; ALTER TABLE ord.outbox ALTER id SET DEFAULT nextval('ord.outbox_seq');
