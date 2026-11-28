# Receipt: s1-3 staging pin re-pinned to the P1 commit, 2026-11-28

GO: the user, in session ("Proceed with the separate small re-pin"). This follows `receipts/2026-11-28-staging-pin-repin.md`. Housekeeping only: no deploy, and no change to `MCP_AUTH_MODE`.

## Review

- Old pin: `74aad1d80bf7b17546a94d43a666b3e78578e2ee` (main after #111). New pin: `e06feb1bae11eceafb1359c1f93b1d1b58af2a2c`, the reviewed P1 code commit live in production since run 46190089710.
- On the deployed surface, `74aad1d..e06feb1` is exactly the three P1 files:
  - `migrations/0028_mcp_auth_observations.sql`
  - `src/index.js`
  - `src/mcp-auth-observe.js`
- 74aad1d is an ancestor of e06feb1, and the branch head equals e06feb1 on the surface.
- Staging runtime is unaffected:
  - `wrangler.private-staging.toml` sets no `MCP_AUTH_MODE`, so observe is off and the module never writes.
  - Staging applies `migrations/private-staging` only, so 0028 is not applied there.

## Change

- Commit `6563e81` swaps the pin in the same 6 places as the previous re-pin:
  - 3 workflows: deploy-v2, stagec-e2e, activation-plan.
  - 3 tests: pin-surface, stagec, activation-workflow-invariants.
- The guard logic is unchanged.

## Verification

Run 46199176120 (read-only, no secrets, full history):

- Surface diff check: exactly the P1 files, and staging sets no `MCP_AUTH_MODE`.
- Guard CLI at `6563e81`: `ok: true`.
- `npm run check` passed.
- Full suite: 1343 tests, 1332 pass, 0 fail, 11 skipped. The guard CLI test ran and passed (test 861).

The guard is now green at the branch head, and stays green when this branch merges to main. The verify workflow is retired in the commit that adds this receipt.

The deploy-v2 header asks for a separately reviewed PR to change `ALLOWED_SOURCE_SHA`. These re-pins are on branch `claude/stones-plan-review-plos9r`, and reach main through that PR when it is opened and merged.
