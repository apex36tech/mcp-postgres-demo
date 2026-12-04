-- Source: spec/LABS-TIER1-PART2-AND-TIER2.md, section "Shared Neon project", copied 2026-12-04,
-- plus step 2b below (needed when the owner is not a superuser, as on Neon).
-- Run in the Neon SQL Editor, production branch, as the project owner.
-- Replace each <...> with a generated password (e.g. openssl rand -base64 30). Never paste them in chat.
-- If the database is not named neondb, replace neondb below.

-- 1. Extension (needs the owner role); installs into schema public
create extension if not exists vector;

-- 2. Roles (SQL-created, so none of them gets neon_superuser)
create role labs_migrator login password '<migrator-password>';
create role demo_readonly login password '<readonly-password>';
create role support_app   login password '<support-password>';
create role labs_ledger   login password '<ledger-password>';

-- 2b. Let the owner act as labs_migrator (added 4 Dec 2026, not yet in the spec). On Postgres 16+
--     the role that creates another role does not get to act as it by default, so as a
--     non-superuser owner (as on Neon) steps 4 to 7 failed with "must be able to SET ROLE
--     labs_migrator" and then "permission denied for schema pagila". Rehearsed in Docker.
grant labs_migrator to current_user;

-- 3. Lock down the database and the public schema
revoke all on database neondb from public;
grant connect on database neondb to labs_migrator, demo_readonly, support_app, labs_ledger;
revoke all on schema public from public;
grant usage on schema public to labs_migrator, support_app;   -- for the vector type only

-- 4. Schemas, owned by the migrator
create schema pagila      authorization labs_migrator;
create schema support     authorization labs_migrator;
create schema labs_shared authorization labs_migrator;
revoke all on schema pagila, support, labs_shared from public;

-- 5. demo_readonly: pagila only
grant usage on schema pagila to demo_readonly;
alter default privileges for role labs_migrator in schema pagila
  grant select on tables to demo_readonly;
alter default privileges for role labs_migrator in schema pagila
  revoke execute on functions from public;
alter role demo_readonly set search_path = pagila;
alter role demo_readonly set default_transaction_read_only = on;
alter role demo_readonly set statement_timeout = '5s';
alter role demo_readonly set idle_in_transaction_session_timeout = '10s';
alter role demo_readonly connection limit 10;

-- 6. support_app: support and labs_shared
grant usage on schema support, labs_shared to support_app;
alter default privileges for role labs_migrator in schema support
  grant select, insert, update, delete on tables to support_app;
alter default privileges for role labs_migrator in schema support
  grant usage, select on sequences to support_app;
alter role support_app set search_path = support, public;
alter role support_app set statement_timeout = '10s';
alter role support_app connection limit 10;

-- 7. labs_ledger: labs_shared only
grant usage on schema labs_shared to labs_ledger;
alter default privileges for role labs_migrator in schema labs_shared
  grant select, insert, update, delete on tables to support_app, labs_ledger;
alter role labs_ledger set search_path = labs_shared;
alter role labs_ledger set statement_timeout = '5s';
alter role labs_ledger connection limit 10;
