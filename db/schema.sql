-- FarmFete database. Safe to run again: it only creates what is missing.
create table if not exists settings (key text primary key, value jsonb not null, updated_at timestamptz not null default now());

create table if not exists users (
  id bigint generated always as identity primary key,
  name text not null, email text not null unique, role text not null check (role in ('owner','manager')),
  password_hash text not null, active boolean not null default true, created_at timestamptz not null default now());
create table if not exists sessions (token_hash text primary key, user_id bigint not null references users on delete cascade, expires_at timestamptz not null);
create table if not exists attempts (key text not null, at timestamptz not null default now());
create index if not exists attempts_key on attempts (key, at);

-- Date-based pricing. The newest rule of each kind wins on a night.
create table if not exists price_rules (
  id bigint generated always as identity primary key,
  name text not null, date_from date not null, date_to date not null check (date_to >= date_from),
  home text not null check (home in ('both','papa','nest')),
  kind text not null check (kind in ('level','price','percent','amount')),
  level text check (level in ('regular','high','peak')),
  value numeric, created_at timestamptz not null default now(),
  check ((kind = 'level') = (level is not null)), check (kind = 'level' or value is not null));

create table if not exists bookings (
  id bigint generated always as identity primary key,
  code text not null unique, token text not null unique,
  home text not null check (home in ('papa','nest','farm')),
  check_in date not null, check_out date not null check (check_out > check_in),
  adults int not null check (adults >= 1), children int not null default 0 check (children >= 0), infants int not null default 0 check (infants >= 0),
  name text not null, phone text not null, email text, notes text, source text not null default 'website',
  status text not null check (status in ('hold','confirmed','checked_out','cancelled','expired','review')),
  quote jsonb not null, total_paise bigint not null check (total_paise >= 0), gst_pct numeric not null,
  advance_paise bigint not null check (advance_paise >= 0),
  hold_expires_at timestamptz, order_id text unique, visitor text,
  checked_out_on date, cancelled_on date, cancel_charge_paise bigint, invoice_no text unique,
  created_at timestamptz not null default now(),
  check (status <> 'hold' or hold_expires_at is not null));
create index if not exists bookings_dates on bookings (check_in, check_out);

create table if not exists blocks (id bigint generated always as identity primary key, home text not null check (home in ('papa','nest','farm')),
  date_from date not null, date_to date not null check (date_to >= date_from), reason text not null, created_at timestamptz not null default now());

-- One row per villa per night. The primary key is what makes double booking impossible.
create table if not exists nights (
  unit text not null check (unit in ('papa','nest')), night date not null,
  booking_id bigint references bookings on delete cascade, block_id bigint references blocks on delete cascade,
  primary key (unit, night), check ((booking_id is null) <> (block_id is null)));
create index if not exists nights_booking on nights (booking_id);

create table if not exists payments (
  id bigint generated always as identity primary key, booking_id bigint not null references bookings,
  kind text not null check (kind in ('payment','refund')), account text not null check (account in ('cash','bank','razorpay')),
  amount_paise bigint not null check (amount_paise > 0), fee_paise bigint not null default 0,
  paid_on date not null, note text, razorpay_id text unique, created_by text, created_at timestamptz not null default now());
create index if not exists payments_booking on payments (booking_id);
create table if not exists charges (id bigint generated always as identity primary key, booking_id bigint not null references bookings,
  description text not null, amount_paise bigint not null check (amount_paise > 0), created_by text, created_at timestamptz not null default now());
create table if not exists meal_orders (
  id bigint generated always as identity primary key, booking_id bigint not null references bookings on delete cascade,
  day date not null, meal text not null check (meal in ('lunch','tea','dinner')), people int not null check (people > 0),
  price_paise bigint check (price_paise > 0), charge_id bigint references charges on delete set null, created_at timestamptz not null default now(), unique (booking_id, day, meal));
alter table bookings add column if not exists meal_notes text;
alter table bookings add column if not exists meal_dishes jsonb;
create table if not exists expenses (id bigint generated always as identity primary key, spent_on date not null, category text not null, description text not null,
  paid_to text, amount_paise bigint not null check (amount_paise > 0), account text not null check (account in ('cash','bank')), created_by text, created_at timestamptz not null default now());
create table if not exists transfers (id bigint generated always as identity primary key, moved_on date not null,
  from_account text not null check (from_account in ('cash','bank','razorpay','owner')), to_account text not null check (to_account in ('cash','bank','owner')),
  amount_paise bigint not null check (amount_paise > 0), note text, created_by text, created_at timestamptz not null default now(), check (from_account <> to_account));
create table if not exists media (id text primary key, alt text not null default '', mime text not null, full_data bytea not null, small_data bytea not null, created_at timestamptz not null default now());
create table if not exists video_parts (id text not null, n int not null check (n >= 0), data bytea not null, created_at timestamptz not null default now(), primary key (id, n));
create table if not exists audit (id bigint generated always as identity primary key, at timestamptz not null default now(), who text not null, what text not null);

-- Supabase also exposes tables over its public API. With row security on and no
-- policies, that door is shut; only this website's own server connection can read them.
do $$ declare t text; begin
  foreach t in array array['settings','users','sessions','attempts','price_rules','bookings','blocks','nights','payments','charges','meal_orders','expenses','transfers','media','video_parts','audit']
  loop execute format('alter table %I enable row level security', t); end loop; end $$;

insert into price_rules (name, date_from, date_to, home, kind, value)
select * from (values
  ('Christmas', date '2026-12-24', date '2026-12-25', 'both', 'percent', 50::numeric),
  ('New Year',  date '2026-12-30', date '2026-12-30', 'both', 'percent', 50),
  ('New Year''s Eve', date '2026-12-31', date '2026-12-31', 'both', 'percent', 100),
  ('New Year''s Day', date '2027-01-01', date '2027-01-01', 'both', 'percent', 50)) v
where not exists (select 1 from price_rules) and not exists (select 1 from settings where key = 'seeded');
insert into settings (key, value) values ('seeded', 'true') on conflict do nothing;
