# Receipt: P2-props (service-binding identity, observe only) and s1-3 staging re-pin, 2026-11-29

GO: Jared, relayed in AC1 `msg:agent-ac1-inboxes-p2props-repin-go-20261129-01`. The user confirmed the live release in session.
Spec: `docs/AC1_AGENT_INBOXES_PROPOSAL.md` §4.1 and `docs/MCP_AUTH_PROPOSAL.md` §3.2. S2 to S6 and the rest of P2 each need their own GO.

## P2-props: CairnStone

- **Reviewed code:** commit `4bc19c9`, on top of S1 `6ec218f`. The change set is exactly `src/mcp-auth-observe.js` and `wrangler.toml`. There is no migration: `credential_result` already allows `would_pass`.
- **`MCP_TRUSTED_BINDINGS = "slop-talk:board"`:**
  - A service-binding caller's `ctx.props.caller` is recorded as `service_binding_props`.
  - It is marked `would_pass` when the caller is listed, and `would_fail` otherwise.
  - Nothing is granted or refused. `MCP_AUTH_MODE` and `AC1_REGISTRY_MODE` stay `observe`.
  - `trustedBindingCaller()` is exported for later phases.
- **Why no secret is needed:** Cloudflare guarantees that `ctx.props` can only be set by someone who can deploy the calling Worker (Workers docs, "Context: props").
- **Tests and mutation checks:**
  - Full suite: 1354 tests, 1342 pass. The one failure was the expected staging guard, fixed by the re-pin below.
  - P2-props, S1, P1 and grant tests: 26/26.
  - Mutation checks: 5/5 caught (trust any caller, ignore the allowlist, no trim, accept malformed names, widen the config).
- **Release run 46230823912** (commit `6519922`), green on the first attempt:
  - **Deployed:** Worker version `96367695-b1a1-4463-995b-2204156eaa2f`. The `/mcp` identity is `cairnstone-v6-mcp 0.5.43`.
  - **Probe smoke:** a throwaway Worker, `cairnstone-p2props-probe`, was bound to cairnstone-v6 with `props.caller = p2props-probe:run-46230823912`, a name that is not trusted.
    - CairnStone recorded it as `service_binding_props`, with that `props_caller` and `would_fail`.
    - This proves `ctx.props` reaches the default `fetch` export, so no `WorkerEntrypoint` is needed.
    - The probe was then deleted.
- **Rollback:**
  1. Set `MCP_TRUSTED_BINDINGS = ""` and redeploy: every caller is recorded as `would_fail`, and nothing else changes.
  2. Or redeploy the pre-P2-props version `09ac424c-45aa-4ef9-9e20-b39e8cf3663e` (S1).

## P2-props: Slop Talk (nothinginfinity/conversational-memory)

- **Change:** the live auth Worker `slop-talk-v05-restored-auth-preview` keeps the same code (`78f265a`), the same bindings and the same secrets. Its `CAIRNSTONE` service binding gains `[services.props] caller = "slop-talk:board"`. The board Worker was not redeployed.
- **Pre-release backup and D1 drill:** conversational-memory run 46230926222 (PASS). The stored backup was `slop-backup-active-v05-20261129T055316Z-manual`.
- **Release run 46231086567** (commit `a6f2d34`), green:
  - **Checks before deploy:** tests passed (v0.4, 274 v0.5 tests, backup tools); no backup alert was open; the backup was 0.0 h old.
  - **Drift guard:** auth `6870cce1` and board `1fcfb0a4` matched, and the live page matched the `78f265a` build.
  - **Deploy:** new auth version `35c73530-60aa-482c-a580-3f4653ea62e6`.
  - **After deploy:** the binding set is unchanged, the secrets are present, and CAIRNSTONE still points to `cairnstone-v6`. The settings API does not echo `props`. The non-mutating smoke test passed.
- **Rollback:** redeploy auth `6870cce1-a940-4bf4-afea-8688d267dbf9`. The board is untouched.

## The real `slop-talk:board` check

- Slop Talk calls CairnStone only when a stone is attached or created, or when a moderator opens the AC1 page. It has no cron or anonymous path that does.
- The first real board call after the deploy should appear in `mcp_auth_observations` as `service_binding_props`, with `props_caller = slop-talk:board` and `would_pass`.
- The result is reported on the AC1 thread when that call happens.

## s1-3 staging re-pin

- **Pin change:** `e06feb1` to `4bc19c98bcc0a85d3ef55a15863671fbdf0e69ac` (P2-props, which includes S1), in commit `24e8027`.
- **Files updated:** the same 6 places as before:
  - 3 workflows: deploy-v2, stagec-e2e, activation-plan;
  - 3 tests: pin-surface, stagec, activation-workflow-invariants.
- **Review:**
  - On the deployed surface, `e06feb1..4bc19c9` is exactly the two reviewed commits, `6ec218f` and `4bc19c9`. The files are 0029, `src/ac1-registry.js`, `src/correspondence.js`, `src/index.js` and `src/mcp-auth-observe.js`.
  - Staging is unaffected: `wrangler.private-staging.toml` sets none of the new switches, and it applies only `migrations/private-staging`.
- **Verify run 46231276716** (read-only, no secrets, full history):
  - Surface check: passed.
  - Guard CLI: `ok: true`.
  - Full suite: 1354 tests, 1343 pass, 0 fail, 11 skipped. The guard CLI test ran and passed (test 872).
- The guard is green at the branch head, and stays green when the branch merges to main.

The three one-purpose workflows are retired in the commits that add these receipts:
- cairnstone-v6 `p2-props-release.yml` and `staging-repin-verify.yml`;
- conversational-memory `slop-talk-p2-props.yml`.
