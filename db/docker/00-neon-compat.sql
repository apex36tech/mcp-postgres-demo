-- Local and CI only: make the database look like Neon's, where the project owner is
-- NOT a superuser. The setup SQL then runs as that owner (01-setup.sh), so a step that
-- only works for a superuser fails here too, not first on Neon.
create role neon_superuser nologin createrole createdb;
create role neondb_owner login password 'local-owner' createrole createdb in role neon_superuser;
alter database neondb owner to neondb_owner;
-- Neon lets its owner create pgvector; plain Postgres needs a superuser, so it is created here.
\c neondb
create extension if not exists vector;
