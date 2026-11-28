# Receipt: s1-3 staging pin-surface guard re-pinned, 2026-11-28

GO: Jared, relayed in AC1 `msg:cairnstone-staging-pin-repin-go-20261128-01`. This was housekeeping only: no deploy, and no change to `MCP_AUTH_MODE`.

## Review

- Since the old pin `ce565ef97eb7b5a6847679604e1abb42daaef700`, one commit has touched the deployed surface: `292e210` (PR #111, grant-ownership fix). The surface is src, wrangler.private-staging.toml, migrations, deploy and package.json.
- The changed files are `src/access-grant.js` and `src/core-auth.js`. The core-auth change adds `grantor_actor_id` to the checked caller fields.
- `git diff ce565ef 74aad1d` on the surface is byte-identical to the diff of `292e210` itself.
- On the surface, `ce565ef` equals `292e210~1`. Nothing beyond the reviewed #111 change is present.

## Change

- Re-pin commit `354dea6`, whose parent is main `74aad1d`. It replaces the pin with `74aad1d80bf7b17546a94d43a666b3e78578e2ee` in:
  - `.github/workflows/s1-3-staging-deploy-v2.yml` (ALLOWED_SOURCE_SHA)
  - `.github/workflows/s1-3-stagec-e2e.yml` (ALLOWED_SOURCE_SHA)
  - `.github/workflows/s1-3-staging-activation-plan.yml` (guard `--base`)
  - `test/s1-3-pin-surface.test.js`, `test/s1-3-stagec.test.js`, `test/s1-3-activation-workflow-invariants.test.js`
- The guard logic is unchanged.

## Verification

Run 46197098051 (`staging-repin-verify.yml`, read-only, no secrets, full history):

- Surface diff check: equal to #111.
- Guard CLI at `354dea6`: `ok: true`, nothing unexpected.
- `npm run check` passed.
- Full suite: 1334 tests, 1323 pass, 0 fail, 11 skipped. The guard CLI test ran and passed (test 852).
- For information, the guard at the branch head flags only the P1 files (`migrations/0028_*`, `src/index.js`, `src/mcp-auth-observe.js`). They are not on main and have no staging review. That is the guard working as intended; it was not changed.

The verify workflow is retired in the commit that adds this receipt.
