# Grant-ownership fix: deploy receipt (2026-11-28)

- **Change:** commit `292e210` on `claude/stones-plan-review-plos9r`, PR #111.
  - A stone grant succeeds only when the grantor is the stone's author or is listed in its `metadata.grant_delegates`; otherwise it returns `grantor_not_owner`.
  - An unknown stone returns `object_not_found`.
  - On `/mcp/core-auth`, `grantor_actor_id` must also be the caller.
- **GO:** Jared in the Slop Talk build session on 2026-11-28 ("Proceed with steps c d and the Cairnstone Grant bug fix"; then "deploy CairnStone and open a PR").
- **Risk tier:** high (auth). It had explicit scope-specific authorization, and it is code only: no D1 migration and no secret change.
- **Order:** the Slop Talk board's created stones started naming `slop-talk:board` as a grant delegate first, in conversational-memory run 46175204506. That kept the board's own grants working once this fix was live.
- **Tests:** `test/grant-ownership.test.js` has 6 tests. The full suite is 1,334 tests with 0 failures, and the deploy workflow's syntax and regression tests passed. A mutation check found that dropping the ownership return, accepting any delegate list, or un-checking `grantor_actor_id` each fails a test.
- **Deploy:** `deploy-cloudflare.yml` run https://github.com/nothinginfinity/cairnstone-v6/actions/runs/46175555281 from this branch passed. No migrations or acceptance suites were requested.
- **Live check:**
  1. A grant on stone `3d35e5c1…` (author `slop-agent:claude_agent`, no delegates) with grantor `claude-code:cairnstone-v6` returned `grantor_not_owner`, and no grant was written.
  2. A Slop Talk `slop_create_stone` as `claude_agent` made stone `0803e017…`. The board granted itself and the agent read access through `grant_delegates`, and the attach snapshot succeeded (`art_788d5d30…`, pending).
- **Limitation:** legacy `/mcp` doesn't authenticate callers. There this stops accidental or naive cross-owner grants, but not a caller who claims to be the author.
- **Rollback (code only):** redeploy `main` at `7b41204` (0.5.43). Existing grants are unaffected either way.
- **Follow-up:** merge PR #111 so `main` matches production. Until then, a deploy from `main` would remove the fix.
