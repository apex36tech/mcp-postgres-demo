-- Source: spec/LABS-TIER1-PART2-AND-TIER2.md, section "Shared Neon project". Copied verbatim 2026-12-04.
-- Run after the setup SQL, again after the Pagila load, and after each migration.
-- Expected values are in the comments. Any mismatch: stop and report.

select rolname, rolsuper, rolbypassrls,
       pg_has_role(rolname, 'neon_superuser', 'member') as is_neon_su,
       pg_has_role(rolname, 'pg_read_all_data', 'member') as reads_all
from pg_roles where rolname in ('labs_migrator','demo_readonly','support_app','labs_ledger');
-- every row: false, false, false, false

select has_schema_privilege('demo_readonly', 'support', 'usage'),       -- false
       has_schema_privilege('demo_readonly', 'labs_shared', 'usage'),   -- false
       has_schema_privilege('demo_readonly', 'public', 'usage'),        -- false
       has_schema_privilege('labs_ledger', 'support', 'usage'),         -- false
       has_schema_privilege('demo_readonly', 'pagila', 'create');       -- false
