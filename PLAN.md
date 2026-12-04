# PLAN: Demo 1, custom MCP server

Source: the Labs handoff of 4 Dec 2026 (`spec/LABS-TIER1-PART2-AND-TIER2.md`, sections 1.1 to 1.12; `02-BUILD-PLAN-AND-CHECKLIST.md`, step 1). The spec wins on any detail.

**Status (4 Dec 2026):** built and tested locally against Docker, and the Neon `apex36-labs` database is set up and loaded. Nothing pushed, deployed or created on GitHub or GCP yet.

## Build-day checks

| Check | Result (4 Dec 2026) |
|---|---|
| `@modelcontextprotocol/sdk` | 1.32.2 (same as the spec), pinned exactly |
| `libpg-query` | 18.3.0 (same), pinned |
| `pgsql-deparser` | **18.5.9** (spec said 18.5.8; a patch release since), pinned |
| `@pgsql/types` | 18.0.0 (same), pinned |
| Pagila tag `pagila-v4.1.2`, commit `6ea53f8...` | reachable; sha256 recorded in `db/seed/fetch-pagila.sh` |
| Pagila size | 36 MB on local Postgres 18, **35 MB on Neon** (budget 100 MB) |
| Node | 22.23.5 via nvm (`engines: >=22.13 <23`) |
| Neon storage | the project's branch limit is 5 GB (from the Neon API); Pagila uses 35 MB |
| MCP clients that accept an authless remote URL | not verified (needs the hosted URL) |

## Tasks

- [x] Repo layout, `.env.example`, `docker-compose.yml` (`pgvector/pgvector:pg18`) (1.2)
- [x] `fetch-pagila.sh`: pinned commit, sha256, transform into `pagila` schema (1.3). Uses perl instead of GNU sed, same rules, so it runs on macOS and Linux
- [x] `load-pagila.sh`: loads as `labs_migrator`, drops `film_embedding`, refreshes `rental_by_category`, revokes functions, runs the checks (1.3)
- [x] Local load: all checks pass (1,000 films, 0 tables in `public`, rentals 2022-02-14 to 2026-07-28, roles clean, `demo_readonly` cannot run Pagila functions)
- [x] Neon `apex36-labs` (project `summer-king-49402024`, branch `production`, Postgres 18.7, AWS us-east-2), 4 Dec 2026: setup SQL (with step 2b) run as `neondb_owner`, `verify-roles.sql` all false, Pagila loaded as `labs_migrator`, every load check passes, size **35 MB**. Guard, integration and rate-limit tests pass against Neon as `demo_readonly` (87 tests). `db-role.test.ts` was not run on Neon because it creates dummy tables; its checks were run by hand as `demo_readonly` instead (writes, `support`, `labs_shared`, `rewards_report` and `lo_import` all refused)
- [x] Tools `list_tables`, `describe_table`, `run_query`, `explain_query`; resource `schema://overview`; prompt `analyse-table` (1.4)
- [x] `sql-guard.ts` (1.5), plus two holes beyond the spec's list: unqualified system tables (`select * from pg_roles`) and CTE names that shadow them out of scope; also schema-qualified deny-list names. Also added to the deny list after checking each on Postgres 18: `ts_rewrite` (its text form runs a SELECT and gets around the parser), `pg_stat_*` (`pg_stat_get_activity` would show other visitors' SQL, since every visitor shares one role), `pg_show_all_settings` and three backend-inspection functions
- [x] Results with two columns of the same name are refused with a "give each column an alias" message, instead of silently losing a value
- [x] `clientIp` and `hashIp` match the website's `lib/rate-limit.ts` (moved there from `readiness/store.ts` by PR #65): right-most `x-forwarded-for` entry, `TRUSTED_PROXY_HOPS`, `x-real-ip` fallback, same hash format and default salt
- [x] The local Docker database now runs the setup SQL as a **non-superuser owner**, like Neon, so superuser-only steps fail in tests and not first on Neon
- [x] `fetch-pagila.sh` also strips the dump's `REVOKE/GRANT ... ON SCHEMA public`, which would undo the setup SQL's lock on `public` if the file were ever loaded as the owner
- [x] Transports: stdio, and Streamable HTTP (stateless) on `/mcp` plus `/healthz` (1.6)
- [x] Rate limits: 30 a minute per hashed IP, 5,000 a day per instance, in memory (1.7)
- [x] Tests: guard, DB role, integration on Docker Pagila, rate limit (1.8): **108 passing**
- [x] README in the 1.9 outline
- [x] `docs/claude-desktop.md`, `docs/demo-script.md`, `docs/recording.md`, `docs/table-notes.json`
- [x] `Dockerfile` (node:22-alpine): builds, serves `/healthz` and `/mcp`, uses about 40 MB with a 256 MB cap
- [x] `cloudbuild.yaml` follows the website's file (remember revision, deploy, route traffic, smoke test, roll back). The YAML parses and its `seed` step was run locally on a fresh database and passes. **Not run on Cloud Build yet**
- [ ] GitHub repo `apex36tech/mcp-postgres-demo` (public, MIT). **Waiting for repo-name approval and confirmation of who creates it**
- [ ] Artifact Registry `apex36-labs`, service account `labs-mcp-postgres-sa`, Cloud Build triggers. **Blocked on setup and GCP access**
- [ ] Cloud Run `labs-mcp-postgres` (min 0), audit lines checked in Cloud Logging. **Blocked**
- [ ] Recording (1.10). Needs a working Claude Desktop or Claude Code session
- [ ] 3 Upwork gallery images and the listing draft

## Acceptance (1.12)

- [ ] Works in Claude Desktop and Claude Code via stdio, following `docs/claude-desktop.md` exactly, in a clean environment. *stdio checked with the MCP SDK client only; the apps themselves are not verified*
- [x] The 5 demo questions are correct; expected results were written from direct SQL first (`docs/demo-script.md`), and `test/integration.test.ts` compares them
- [x] Every refused write is refused by the guard **and** fails at the role; `demo_readonly` cannot read `support` or `labs_shared`. *One documented exception: `COPY film TO STDOUT` is a read the role allows (see Questions)*
- [ ] Hosted `/mcp` works from a remote client; `/healthz` wakes it. *Works on localhost with the SDK client; hosted not verified.* The 31st request in a minute gets the friendly message: tested over HTTP in `test/ratelimit.test.ts`
- [ ] Audit lines carry no result data and no raw IP. *Checked in local stdout; Cloud Logging not verified*
- [ ] Cloud Build PR trigger green. *Blocked*
- [x] README and docs pass the copy scan (no em or en dashes, no banned words; run 4 Dec 2026)
- [ ] Recording, Upwork assets, website page

## Questions for Yash

0. **Setup SQL: done on Neon, with one added line.** Step 2 of your checklist has been run on `apex36-labs` (4 Dec 2026), so please do not run it again. It needed one extra line. Run as a non-superuser owner, which is what Neon's project owner is, the setup SQL stops at step 4 with `must be able to SET ROLE "labs_migrator"`. Since Postgres 16, creating a role no longer lets you act as it. One added line fixes it: `grant labs_migrator to current_user;` right after the 4 `create role` lines. Rehearsed in Docker with a Neon-like owner (CREATEROLE, CREATEDB, not superuser): with the line, the setup and `verify-roles.sql` pass and Pagila loads; without it, it fails. It was then run on Neon itself and passed. The corrected file is `db/apex36-labs-setup.sql` in this repo.
1. **COPY ... TO STDOUT and the role test.** Spec 1.8 lists `COPY film TO STDOUT` among the statements that must also fail at the role. It can't: Postgres allows it for any role that can SELECT the table. It returns only what a SELECT would, and the guard refuses it. I recorded it as a documented exception in `test/db-role.test.ts`. OK?
2. **Repos.** Who creates `apex36tech/mcp-postgres-demo`: you, or me with `gh repo create`? My account (`tanmayapex`) can't see the org's membership settings, so I don't know if it can create repos there.
3. **pgsql-deparser 18.5.9** instead of 18.5.8 (a patch release since the spec). OK to pin 18.5.9?
4. **Load script tool.** Homebrew's `psql` didn't install on my Mac, so `load-pagila.sh` falls back to the `psql` inside the `pgvector/pgvector:pg18` image. That's also how it will reach Neon. Any objection?

## Hosting change: Vercel, not Cloud Run (4 Dec 2026)

**Decided by Tanmay in chat, 4 Dec 2026. Yash should know:** the spec said "GCP Cloud Run, no Vercel".

- Vercel project `mcp-postgres-demo` on Yash's Pro team (`yash-sonis-projects-840dfeb7`, signed in as `yashsoni2737`). Region `cle1` (Cleveland), closest to Neon in AWS us-east-2.
- **Only Yash's account deploys.** No Git integration: merges to `main` do not deploy. Deploys run from the CLI signed in as Yash.
- Env vars (Preview only so far): `DATABASE_URL` (demo_readonly, direct host), `POOL_MAX=2`, `LABS_IP_SALT` (new random value, not the website's).
- Code changes: one Web-standard handler (`src/web.ts`) used by both `api/*.js` (Vercel) and `src/transports/http.ts` (local and Docker); the parser's `.wasm` is copied into `dist/` and loaded explicitly; table notes moved into code; pool size configurable; Postgres "too many connections" returns the friendly limit message. `cloudbuild.yaml` removed.
- Verified on a preview deploy (behind Vercel login): `/healthz` ok (cold start about 3 s), `tools/list`, an allowed `run_query`, and refusals for `DELETE` and `pg_roles`. All 108 local tests pass.
- **Rate limit: Vercel Firewall rule "MCP rate limit"** (published 4 Dec 2026): 30 requests per 60 s per IP on `/mcp` and `/api/mcp`, fixed window, returns HTTP 429. Checked: requests 31 and 32 got 429. $0.50 per 1M allowed requests. The firewall reply is a plain 429, not the friendly "book a call" message; the in-memory limiter stays as a second net.
- **Accidental production deploy.** The first `vercel deploy` became production (a new project's first deploy does). `https://mcp-postgres-demo.vercel.app` is public but has no env vars, so it only returns a generic error and never reaches the database.
- PR CI does not run the database tests (no Cloud Build, GitHub Actions off on the org): run them locally and paste the output in the PR.
