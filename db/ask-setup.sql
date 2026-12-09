-- "Ask your database": the spend ledger and its own login. Run once as the project owner (neondb_owner on Neon).
-- Replace <ask-password> with a new random password first; never commit the real one.
-- Local and CI use db/docker with a throwaway password.
create schema if not exists ask;

create table if not exists ask.spend (
  month      date primary key,
  usd_micros bigint not null default 0,
  calls      int    not null default 0
);

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'ask_web') then
    create role ask_web login password '<ask-password>' nosuperuser nocreatedb nocreaterole nobypassrls;
  end if;
end $$;

-- The ledger login can read and update the ledger and nothing else: no sample data, no other schema.
grant connect on database neondb to ask_web;
grant usage on schema ask to ask_web;
grant select, insert, update on ask.spend to ask_web;
alter role ask_web set default_transaction_read_only = on; -- writes need an explicit "begin read write"
