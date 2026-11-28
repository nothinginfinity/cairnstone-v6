# Receipt: /mcp auth Phase 1 (observe only), live 2026-11-28

GO: Jared, relayed in AC1 `msg:cairnstone-mcp-auth-p1-go-20261128-01`, thread `thread:cairnstone-mcp-auth-20261128`.
Spec: `docs/MCP_AUTH_PROPOSAL.md` (f55f037). P2 and later phases each need their own GO.

## What shipped

- Reviewed code commit: `e06feb1`. Base: main `74aad1d`.
- The change set is exactly four files:
  - `migrations/0028_mcp_auth_observations.sql`
  - `src/index.js`
  - `src/mcp-auth-observe.js`
  - `wrangler.toml`
- `MCP_AUTH_MODE = "observe"` applies to /mcp, /mcp-b and /mcp/core. /mcp/core-auth is not observed; it already uses OAuth.
- Nothing is blocked. Responses are identical with the mode on or off, which a test covers.
- One row is written per JSON-RPC call:
  - route, method, tool and whether it writes;
  - the credential *kind* and would_pass/would_fail;
  - the identity claims (from, actor_id and similar);
  - the client name/version and user agent;
  - a session hash.
- No bodies, tokens or secrets are stored. Rows older than 30 days are purged.

## Release run

- Successful run: 46190089710 (commit `ac739d5`).
- Earlier attempts touched nothing live. Each failure is fixed in the workflow history:
  - 46187145084: whole-DB export is refused with FTS5. Now exports per table, skipping `refs_fts` and its 5 shadow tables.
  - 46187919135: triggers named tables that load later. The load is now ordered in phases.
  - 46188392533: a foreign-key failure. Rows now load parents first, and a local FK orphan check runs first (it found none).
  - 46188974046, 46189232944, 46189518144: the drill count query. D1 rejects a 38-way UNION, and `--file` prints upload progress on stdout. Now one row of scalar subqueries via `--command`.
  - 46189789015, 46189866086, 46190014425: checkout depth. The base and reviewed commits are now fetched by full SHA at depth 1, and the checkout depth stays 10.
- Checks: `npm run check` passed. Test results:

  | Suite | Tests | Pass | Fail | Skipped |
  |---|---|---|---|---|
  | Full | 1343 | 1331 | 0 | 12 |
  | P1 | 15 | 15 | 0 | 0 |

- Backup:
  - Time Travel bookmark `0000125f-00000000-00005131-00af7e605a9350f9a39314ae26f484c4`.
  - Per-table export covering 38 tables and 28,152 rows, sha256 `5cf12d63c6e574c415cc2aae7363c0041419334cf30b3d7d8cf7301f00de9cc7`. The export was removed from the runner afterwards.
- Restore drill: the export loaded into the throwaway D1 `cairnstone-drill-p1-46190089710-1` with exact per-table parity across 38 tables. The drill DB was then deleted.
- Migration: only 0028 was pending, and it was applied. Afterwards no table was missing or shrunk, and `mcp_auth_observations` exists.
- Deploy: Worker `cairnstone-v6`, version `e02ae917-ad88-4677-8c0b-7f67958c28e5`. The `/mcp` identity before and after is `cairnstone-v6-mcp 0.5.43`.
- Smoke: tools/list was sent with a fake bearer to all four routes.
  - /mcp, /mcp-b and /mcp/core were each observed as `bearer_other` / `would_fail`.
  - /mcp/core-auth was not observed.
  - The token string was not stored.
  - The live table held exactly these 3 smoke rows at 21:12Z.

## Rollback

1. **Fastest:** set `MCP_AUTH_MODE = "off"` and redeploy. Observation stops, and nothing else changes.
2. **Full:** roll back to the pre-P1 version. Its ID is under "Rollback point (before P1)" in the step summary of run 46190089710. Alternatively, redeploy main `74aad1d` with `deploy-cloudflare.yml`.
3. **Data:** the 0028 table is additive. It can stay or be dropped (`DROP TABLE mcp_auth_observations`), and no other table depends on it. For a point-in-time restore, use the Time Travel bookmark above.

## Notes

- The staging pin-surface guard (`scripts/staging/s1-3-pin-surface.mjs`, base ce565ef) has been red on main since #111. `src/access-grant.js` and `src/core-auth.js` differ from the reviewed staging pin.
  - It is unrelated to P1 and was not changed or weakened here.
  - It is one of the 12 skipped tests in this release, because ce565ef is not in the depth-10 checkout. It needs an owner review and a re-pin.
- The P1 release workflow is retired (deleted) in the commit that adds this receipt.
