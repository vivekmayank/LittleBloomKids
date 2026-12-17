CREATE TABLE IF NOT EXISTS store_orders (
 txnid TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id),
 product_id TEXT NOT NULL,
 amount INTEGER NOT NULL CHECK(amount>0),
 mode TEXT NOT NULL CHECK(mode IN ('test','live','preview')),
 status TEXT NOT NULL CHECK(status IN ('pending','paid','preview')),
 payu_id TEXT UNIQUE,
 created_at INTEGER NOT NULL,
 paid_at INTEGER
);
CREATE INDEX IF NOT EXISTS store_orders_user ON store_orders(user_id,mode,product_id,status);
