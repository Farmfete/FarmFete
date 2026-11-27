-- Helpers used by RLS policies. They read Membership/Role/MembershipProperty — the same
-- tables the TypeScript guard reads — so database and app decisions cannot drift.
-- SECURITY DEFINER (owned by the migrating role) so they can read those tables without
-- recursing through RLS. STABLE so Postgres caches them per statement.

-- Supabase convention: identity comes from request.jwt.claims.sub. The app sets this
-- with set_config(..., true) inside each transaction; Supabase PostgREST sets it from the JWT.
CREATE OR REPLACE FUNCTION app.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    current_setting('request.jwt.claims', true)::jsonb ->> 'sub'
  ), '')::uuid
$$;

CREATE OR REPLACE FUNCTION app.is_member(org uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM "Membership" m
                  WHERE m."organizationId" = org AND m."userId" = app.uid() AND m."status" = 'ACTIVE')
$$;

CREATE OR REPLACE FUNCTION app.membership_id(org uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT m."id" FROM "Membership" m
   WHERE m."organizationId" = org AND m."userId" = app.uid() AND m."status" = 'ACTIVE' LIMIT 1
$$;

CREATE OR REPLACE FUNCTION app.my_role_id(org uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT m."roleId" FROM "Membership" m
   WHERE m."organizationId" = org AND m."userId" = app.uid() AND m."status" = 'ACTIVE' LIMIT 1
$$;

-- OWNER_ADMIN holds every permission (mirrors permissionsFor() in catalogue.ts).
CREATE OR REPLACE FUNCTION app.has_any_perm(org uuid, perms text[]) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM "Membership" m JOIN "Role" r ON r."id" = m."roleId"
                  WHERE m."organizationId" = org AND m."userId" = app.uid() AND m."status" = 'ACTIVE'
                    AND (r."baseRole" = 'OWNER_ADMIN' OR r."permissions" && perms))
$$;

CREATE OR REPLACE FUNCTION app.has_perm(org uuid, perm text) RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT app.has_any_perm(org, ARRAY[perm]) $$;

-- NULL propertyId = shared/org-level row: membership is enough.
CREATE OR REPLACE FUNCTION app.can_access_property(org uuid, prop uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM "Membership" m JOIN "Role" r ON r."id" = m."roleId"
     WHERE m."organizationId" = org AND m."userId" = app.uid() AND m."status" = 'ACTIVE'
       AND (prop IS NULL OR r."baseRole" = 'OWNER_ADMIN'
            OR EXISTS (SELECT 1 FROM "MembershipProperty" mp
                        WHERE mp."membershipId" = m."id" AND mp."propertyId" = prop)))
$$;

CREATE OR REPLACE FUNCTION app.shares_org_with_perm(target_user uuid, perm text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM "Membership" t
                  WHERE t."userId" = target_user AND app.has_perm(t."organizationId", perm))
$$;

CREATE OR REPLACE FUNCTION app.has_perm_anywhere(perm text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM "Membership" m JOIN "Role" r ON r."id" = m."roleId"
                  WHERE m."userId" = app.uid() AND m."status" = 'ACTIVE'
                    AND (r."baseRole" = 'OWNER_ADMIN' OR perm = ANY (r."permissions")))
$$;

-- Guests -------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app.guest_contact_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT c."id" FROM "Contact" c WHERE c."authUserId" = app.uid() AND c."deletedAt" IS NULL
$$;

CREATE OR REPLACE FUNCTION app.is_guest_of(org uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM "Contact" c
                  WHERE c."organizationId" = org AND c."authUserId" = app.uid() AND c."deletedAt" IS NULL)
$$;

CREATE OR REPLACE FUNCTION app.guest_booking_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT b."id" FROM "Booking" b WHERE b."contactId" IN (SELECT app.guest_contact_ids())
$$;

CREATE OR REPLACE FUNCTION app.guest_folio_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT f."id" FROM "Folio" f WHERE f."bookingId" IN (SELECT app.guest_booking_ids())
$$;

CREATE OR REPLACE FUNCTION app.guest_invoice_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT i."id" FROM "Invoice" i WHERE i."bookingId" IN (SELECT app.guest_booking_ids())
$$;

CREATE OR REPLACE FUNCTION app.guest_kitchen_order_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT k."id" FROM "KitchenOrder" k WHERE k."bookingId" IN (SELECT app.guest_booking_ids())
$$;

-- Caretakers: contacts of guests arriving within 48h or currently in-house, in their properties.
CREATE OR REPLACE FUNCTION app.arrival_contact_ids(org uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT b."contactId" FROM "Booking" b
   WHERE b."organizationId" = org
     AND app.can_access_property(org, b."propertyId")
     AND (b."status" = 'CHECKED_IN'
          OR (b."status" IN ('CONFIRMED','PRE_ARRIVAL') AND b."startAt" < now() + interval '48 hours'
              AND b."endAt" > now()))
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app
  TO ff_owner, ff_manager, ff_custom, ff_caretaker, ff_kitchen, ff_guest, ff_anon;
