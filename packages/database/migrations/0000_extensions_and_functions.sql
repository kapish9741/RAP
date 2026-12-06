-- Extensions and shared trigger functions used by every later migration.
CREATE EXTENSION IF NOT EXISTS postgis;
--> statement-breakpoint

-- Keeps updated_at correct for every UPDATE, including raw SQL ones (architecture §3.1).
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- Attached to event, audit and ledger tables: history can be appended, never rewritten.
CREATE OR REPLACE FUNCTION forbid_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'table % is append-only (% not allowed)', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$;
