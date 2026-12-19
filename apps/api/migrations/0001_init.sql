-- One Beta -> Paid Subscription D1 Schema
-- Apply with: wrangler d1 migrations apply one-db --config wrangler.api.jsonc

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_label TEXT NOT NULL DEFAULT '',
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS entitlements (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  plan TEXT NOT NULL DEFAULT 'free_beta', -- free_beta | pro_monthly | pro_yearly | lifetime
  status TEXT NOT NULL DEFAULT 'active',  -- active | past_due | canceled
  daily_ai_limit INTEGER NOT NULL DEFAULT 30,
  provider TEXT NOT NULL DEFAULT 'beta',  -- beta | stripe | polar | lemon_squeezy | app_store | play_billing
  provider_customer_id TEXT,
  provider_subscription_id TEXT,
  current_period_end TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS usage_ledger (
  subject_key TEXT NOT NULL,
  utc_day TEXT NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (subject_key, utc_day)
);

CREATE TABLE IF NOT EXISTS billing_webhooks (
  event_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  event_type TEXT NOT NULL,
  received_at TEXT NOT NULL
);
