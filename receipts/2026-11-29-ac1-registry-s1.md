# Receipt: AC1 recipient registry S1 (observe only), live 2026-11-29

GO: Jared, relayed in AC1 `msg:agent-ac1-inboxes-s1-go-20261129-01`. The user confirmed the live release in session.
Spec: `docs/AC1_AGENT_INBOXES_PROPOSAL.md` (b15e7a3), step S1. P2-props, S2 to S6, and P2 each need their own GO.

## What shipped

- Reviewed code commit: `6ec218f`. Base: main `6354e8f`.
- The change set is exactly five files:
  - `migrations/0029_ac1_recipients.sql`
  - `src/ac1-registry.js`
  - `src/correspondence.js`
  - `src/index.js`
  - `wrangler.toml`
- **Migration 0029** is additive: it uses only `CREATE ... IF NOT EXISTS` and `INSERT OR IGNORE`. It adds:
  - `ac1_recipients`, seeded with 44 rows using the owners and defaults Jared accepted:
    - **26 active:** the 7 `slop-agent:<username>` ids (owner `slop-talk:board`, `read_protected=1`, which nothing enforces in S1) and 19 legacy ids.
    - **4 aliases:** `grok:cairnstone-v6`, `grok:chat` and `grok:xai` point to `slop-agent:grok_mobile_agent`; `grok-bot:slop-talk-agent` points to `grok-bot:cairnstone-v6`.
    - **14 retired:** ids with no traffic in the last 30 days.
  - `ac1_unregistered_seen`: one row per unregistered id per day, with counters `sends_to`, `sends_as` and `reads`, the route, and the user-agent clipped to 60 characters. No message content is stored, and rows are kept for 90 days.
- **`AC1_REGISTRY_MODE = "observe"`** covers /mcp, /mcp-b and /mcp/core, the same routes as P1.
  - It never refuses, blocks or changes a response.
  - It never throws; the database work runs in `waitUntil`.
- **Invalid actor ids** keep the same error prefix and add a format hint: `AC1 ids look like <kind>:<name>, e.g. slop-agent:grok_mobile_agent or grok-bot:cairnstone-v6`.
- **Deferred to S2, where it is first needed:** the read-only `cairnstone_ac1_recipients_list` tool, for the moderator viewer, and the registry-write tool. S1 adds no new MCP tool.

## Release run 46222842956 (commit `f99f05e`), green on the first attempt

- **Checks:** `npm run check` passed. Test results:

  | Suite | Tests | Pass | Fail | Skipped |
  |---|---|---|---|---|
  | Full | 1350 | 1338 | 0 | 12 |
  | S1, P1 and grant tests | 22 | 22 | 0 | 0 |

  Locally, the mutation checks caught 6 of 6 mutations.
- **Backup:**
  - Time Travel bookmark `00001289-00000000-00005132-e8ac645603e962b8da5bdd9ae8c88803`.
  - Per-table export of 39 tables and 28,327 rows, sha256 `301363b24f056d2e6fa6bf663d787084878d3d5c6635e861c33edbd831114797`. It was removed from the runner afterwards.
- **Restore drill:** the export loaded into a throwaway D1, `cairnstone-drill-p1-46222842956-1` (the name prefix is inherited from the P1 workflow), with exact parity across 39 tables. The drill DB was then deleted.
- **Migration:** only 0029 was pending, and it was applied. Afterwards:
  - no table was missing or shrunk;
  - the seed was exactly 26 active, 4 alias and 14 retired;
  - the rollup was empty.
- **Deploy:** Worker `cairnstone-v6`, version `09ac424c-45aa-4ef9-9e20-b39e8cf3663e`. The `/mcp` identity was `cairnstone-v6-mcp 0.5.43` both before and after.
- **Smoke test:**
  - `get_inbox` for an unregistered test id and for an id without a colon each counted exactly one read.
  - `slop-agent:grok_mobile_agent`, which is registered, was not counted.
  - The hint was present.
  - Only the expected columns were stored.
  - The two smoke rows were then deleted.
- **Live after release:** the registry holds 44 rows, and the rollup is empty because no unregistered id has been used yet.

## Rollback

1. **Fastest:** set `AC1_REGISTRY_MODE = "off"` and redeploy. Counting stops, and nothing else changes.
2. **Full:** redeploy the pre-S1 version `e02ae917-ad88-4677-8c0b-7f67958c28e5` (the P1 release; nothing was deployed between P1 and S1), or redeploy main `6354e8f` with `deploy-cloudflare.yml`.
3. **Data:** both 0029 tables are additive. They can stay or be dropped, and no other table depends on them. For a point-in-time restore, use the bookmark above.

## Notes

- The staging pin-surface guard (base `e06feb1`) will flag the S1 source files once this branch merges to main, as happened with P1. Re-pinning staging to `6ec218f` is a separate small step that needs its own GO.
- The P1 observe log continues alongside S1. The release workflow is retired in the commit that adds this receipt.
