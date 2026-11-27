-- Postgres roles the app switches into per request (SET LOCAL ROLE inside a transaction).
-- None can log in, none bypass RLS, none own tables. The connecting role (postgres on
-- Supabase / local) is granted membership so it can switch into them.
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['ff_owner','ff_manager','ff_custom','ff_caretaker','ff_kitchen','ff_guest','ff_anon'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN NOINHERIT NOBYPASSRLS', r);
    END IF;
    EXECUTE format('GRANT %I TO %I', r, current_user);
    EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', r);
  END LOOP;
END $$;

CREATE SCHEMA IF NOT EXISTS app;
REVOKE ALL ON SCHEMA app FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;

-- Supabase grants anon/authenticated ALL on public tables by default (Data API).
-- This app reaches the database only through the server guard, so close that door;
-- RLS would return zero rows anyway, this removes the grants as well.
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', r);
    END IF;
  END LOOP;
END $$;
