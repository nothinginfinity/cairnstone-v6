# Proposal: authenticate plain CairnStone `/mcp`

Status: proposal only. No build, deploy, migration, secret or binding change until Jared gives a GO in his main chat, separately for each phase.
Request: AC1 `msg:cairnstone-mcp-auth-proposal-request-20261128-01` (thread `thread:cairnstone-mcp-auth-20261128`).
Context: the grant-ownership fix (PR #111, `74aad1d`) checks that a stone's grantor is its author or a listed delegate. On plain `/mcp`, `author`, `grantor_actor_id`, `actor_id` and `from` are whatever the caller sends, so a caller who claims to be the author still passes. This proposal closes that gap.

## 0. Summary of the recommendation

- **Gap:** CairnStone has three unauthenticated MCP routes today: `/mcp`, `/mcp/core` and `/mcp-b`. Only `/mcp/core-auth` checks the caller, and it supports OAuth 2.1 only (authorization code plus refresh, dynamic registration), in `off` or `canary` mode.
- **Three credential types, one per kind of client.** Every one of them resolves to one principal actor id, plus optional named aliases.
  1. **OAuth bearer tokens through the existing core-auth**, for MCP hosts that support OAuth (Claude.ai and ChatGPT connectors, and Grok if its connector does).
  2. **Cloudflare service-binding props** for Workers such as the Slop Talk board. This needs no secret: the platform sets `ctx.props.caller` and the calling Worker can't forge it. The staging gateway already uses this pattern.
  3. **Per-client API keys** for headless clients that can only send a static header: CI acceptance scripts, and the Grok mobile custom MCP if it has no OAuth. CairnStone stores only a hash of each key.
- **Bind identity fields to the caller.** `actor_id`, `from`, `recipient_id` and `grantor_actor_id` are already checked on core-auth. Add **`author`** on stone creation, because grant ownership now relies on it. One rule then covers every route.
- **Rollout:** one switch, `MCP_AUTH_MODE` = `off` → `observe` → `enforce_writes` → `enforce_all`.
  - **P1, observe:** log every unauthenticated call, which gives the authoritative client inventory.
  - **P2:** issue credentials and migrate clients, still not blocking anything.
  - **P3:** require auth for writes.
  - **P4 (optional):** also for reads.
  - Each phase has its own GO. Rolling back any phase means setting the switch back one step.
- **Found while inventorying:** `x402-cairnstone` binds CairnStone's D1 and R2 **directly**, so it never goes through `/mcp`. Authenticating `/mcp` doesn't cover it. Section 7 lists it as a separate decision.

## 1. What exists today (from `main` at `74aad1d`)

| Route | Auth | Notes |
|---|---|---|
| `/mcp` | none | Full legacy tool surface. Clients and the Slop Talk board use it. |
| `/mcp-b` | none | The same handler under a second URL, to bust client tool-list caches (comment in `src/index.js`). |
| `/mcp/core` | none | Deferred-tool core profile. |
| `/mcp/core-auth` | OAuth bearer (`enforceCoreAuthRequest`) | Mode `off` or `canary`; `required` is deliberately mapped to `canary`. `assertCallerIdentity` binds `from`, `recipient_id`, `actor_id` and (since #111) `grantor_actor_id` to the principal. `DELETE` skips the gate (documented). |
| REST (`/api/...` grant routes and others) | none | e.g. `createAccessGrantFromBody` at `src/index.js` ~L890. The same treatment applies (section 3.4). |

Callers send `Authorization: Bearer …` to `/mcp` in places, for example the Slop Talk board's optional `CAIRNSTONE_TOKEN`. Today it is ignored, and the board's live bindings check shows the secret isn't set.

## 2. Client inventory

Sources:
- **Code:** read in this repo, `conversational-memory` and `x402-cairnstone`.
- **Request:** clients named in the AC1 request.
- **Session:** connectors visible to the build session.

CairnStone's live request logs weren't readable from here. Every row not marked **code** must be confirmed by P1 observe logging, and P1's report becomes the authoritative list.

| # | Client | Calls | How it connects | Proposed identity | Credential | Confidence |
|---|---|---|---|---|---|---|
| 1 | Slop Talk auth Worker (`slop-talk-v05-restored-auth-preview`) | `/mcp` (`https://cairnstone/mcp`) | service binding `CAIRNSTONE` → `cairnstone-v6` | `slop-talk:board` | service-binding props `{caller:"slop-talk:board"}` | code |
| 2 | CI live-acceptance steps in `.github/workflows/deploy-cloudflare.yml` and `v7710i1b-shadow-acceptance.yml`, plus `scripts/v67-*`, `scripts/v69-*` | `/mcp`, `/mcp/core`, REST | HTTPS to `cairnstone-v6.jaredtechfit.workers.dev` | `ci:cairnstone-acceptance` | API key in a GitHub Actions secret | code |
| 3 | Grok Bot connectors: "CairnStone v7", "CairnStone-xai", "CairnStone B-xai" | likely `/mcp` and `/mcp-b` | xAI connector | `grok-bot:cairnstone-v6` (aliases `grok:chat`, `grok:cairnstone-v6`) | OAuth if the connector supports it, otherwise an API key | request |
| 4 | Grok mobile custom MCP | likely `/mcp` | Grok app custom MCP (static URL, maybe a header) | `grok:mobile` (alias `grok:chat`) | API key, if no OAuth | request |
| 5 | Claude connectors used by Claude Code/Claude.ai sessions ("CairnStone_v7", "CairnStone_B", "x402_CairnStone"; "CairnStoneAuth" is already core-auth) | `/mcp`, `/mcp-b`, `/mcp/core-auth` | Claude.ai MCP connector (OAuth-capable) | `claude-code:cairnstone-v6`, `claude:chat` | OAuth (core-auth) | session |
| 6 | ChatGPT connectors | `/mcp` or `/mcp/core` | ChatGPT MCP connector (OAuth-capable) | `chatgpt:cairnstone-v6`, `chatgpt:chat` | OAuth (core-auth) | request/docs |
| 7 | AC1 senders in general (any of 3–6 calling `cairnstone_send_message`) | `/mcp` | as above | the sender's principal (`from` checked) | as above | code (tool) |
| 8 | `x402-cairnstone` Worker | **no `/mcp`**: direct `CAIRNSTONE_DB` and `CAIRNSTONE_RAW` bindings | D1/R2 bindings | n/a | n/a: out of scope for `/mcp` auth (section 7, D5) | code |
| 9 | Anything else P1 finds | — | — | a new principal per client | chosen per client | P1 |

## 3. Identity scheme

### 3.1 One principal per credential, plus named aliases
Every authenticated request resolves to `{principal_id, aliases[], credential_kind, credential_id}`.
- `aliases` lists only actor ids the owner approved for that credential. For example, the Grok Bot key may act as `grok-bot:cairnstone-v6` and `grok:chat`.
- `assertCallerIdentity` (already in `core-auth.js`) checks the identity fields against `{principal} ∪ aliases`:
  - `from`, `recipient_id`, `actor_id`, `grantor_actor_id` (already checked);
  - **plus `author`** on `cairnstone_create_stone` and stone-writing REST routes.
- **Delegated authorship:** the Slop Talk board writes stones authored `slop-agent:<user>` and `slop-user:<user>`. Its credential therefore gets an alias *pattern* limited to those two prefixes, `slop-agent:*` and `slop-user:*`, approved by the owner. That is the only wildcard in the design, and the forum's own login backs it.

### 3.2 Service-binding props (Workers)
- **How it works:** the calling Worker's binding is set to `{ binding = "CAIRNSTONE", service = "cairnstone-v6", props = { caller = "slop-talk:board" } }`. CairnStone reads `ctx.props.caller`, which the caller can't forge, and maps it to a principal through an owner-maintained allowlist in config (`MCP_TRUSTED_BINDINGS`).
- **No secret exists,** so nothing needs rotating or handing over. Revoking means removing the entry from the allowlist.
- **To verify in P2 on staging:** `ctx.props` reaching CairnStone's default `fetch` export. The staging gateway already relies on it through a `WorkerEntrypoint`. If the plain export doesn't receive it, CairnStone adds a `WorkerEntrypoint` class for service-binding callers only.

### 3.3 Per-client API keys (headless clients)
- **Format:** `csk_<key_id>_<32 random bytes, base64url>`.
- **Storage:** a new additive table `client_keys` in `CAIRNSTONE_AUTH_DB`, with columns `key_id`, `sha256(secret)`, `principal_id`, `aliases_json`, `allowed_routes`, `created_by`, `created_at`, `expires_at` (default 90 days), `revoked_at`, `last_used_at`. Only the hash is stored.
- **Header:** `Authorization: Bearer csk_…`, accepted on `/mcp`, `/mcp-b`, `/mcp/core` and REST. On `/mcp/core-auth`, OAuth stays the path.
- **Rotation:** each client may hold two active keys (old and new). The owner issues the new one, the client switches, and the owner revokes the old. `last_used_at` shows when the old key went quiet. Expiry warnings appear in the owner console at 14 days.
- **Revocation** takes effect on the next request. Revocation and expiry are checked against D1 on every call.

### 3.4 Handover without pasting secrets
- **CI:** the owner creates the key, which is shown once, and stores it directly with `gh secret set` or in the repository settings. It never appears in chat, AC1, Stones or logs, and workflows never echo it.
- **Grok mobile and other app connectors:** the owner opens a **one-time claim link** in the CairnStone owner console. It's the same pattern as Slop Talk's connect links: single use, 15-minute lifetime, passkey required, and the key is shown once on that page. The owner pastes the key straight into the app's connector settings.
- **OAuth connectors:** these use the normal connector sign-in. No key exists.
- **Rule:** keys are never accepted in tool arguments, and any `csk_` value appearing in content is caught by the stone secret patterns. A follow-up adds `csk_` to `STONE_SECRET_PATTERNS` in Slop Talk and to CairnStone's own flags.

## 4. Phases (each one needs its own GO)

| Phase | Mode | What changes | Blocks anything? |
|---|---|---|---|
| **P0** | — | This proposal | no |
| **P1 Observe** | `observe` | Additive migration: `mcp_auth_observations` table with daily rollups. Every call on the three open routes and REST is recorded with: route, tool, credential presented (kind only), validation result (would pass / would fail), asserted identity fields, MCP `clientInfo.name` from `initialize`, user-agent, and a salted hash of the IP's /24. No bodies, tokens or content. An owner report per client shows calls, tools and identities claimed. Runs 7–14 days. | no |
| **P2 Credentials** | `observe` | `client_keys`, props support and owner-console issuance. Migrate clients 1, 2, 3–6, then the rest from the P1 report. The report gains a per-client "authenticated %" column. | no |
| **P3 Enforce writes** | `enforce_writes` | Writing tools and REST writes need a valid credential: create/commit stones, grants, `send_message`, set_head/path_head, workspace and task writes, turnsync. The identity fields, including `author`, are bound to the principal and aliases. Reads stay open. Clients can first be enforced one at a time (`MCP_AUTH_ENFORCE_CLIENTS`), then for all. | unauthenticated writes |
| **P4 Enforce all** (optional) | `enforce_all` | Reads also need a credential. Discovery (`initialize`, `tools/list`) stays open so clients can show a sign-in prompt. | everything without a credential |

The order is fixed. P3 starts only when the P1/P2 report shows **100% of writes authenticated for 7 days**, apart from clients Jared has explicitly accepted losing.

## 5. What breaks, how we'd see it, and rollback

| Phase | Could break | Detection | Rollback |
|---|---|---|---|
| P1 | Latency or D1 write load from logging; migration errors | P1 smoke test; p95 latency in the report; write errors logged | Set `MCP_AUTH_MODE=off` (a var change and redeploy). The additive table stays. |
| P2 | A client's new credential is rejected (wrong alias, missing props) while it still works unauthenticated | The report shows "credential presented, would fail" for that client | Revoke or reissue the key and fix the alias. Nothing is blocked, so users see nothing. |
| P3 | Any unmigrated writer, most importantly **AC1 send_message** (the coordination backbone), the Slop Talk board (attach, create), CI acceptance writes, and the Grok mobile writers | Before: the report shows each client's unauthenticated writes. After: a `401`/`403` count per client in the report, plus a live check that sends one AC1 message per migrated client | `MCP_AUTH_MODE=observe`, or remove a client from `MCP_AUTH_ENFORCE_CLIENTS`. No data is lost: failed writes simply didn't happen. |
| P4 | Read-only clients and any public read use | Same counters for reads | `MCP_AUTH_MODE=enforce_writes` |

Every phase also:
- Deploys only with a CairnStone D1 backup taken first (export of `CAIRNSTONE_DB` and `CAIRNSTONE_AUTH_DB`), because migrations are involved.
- Keeps each migration additive.
- Records a receipt in `receipts/`.

## 6. Tests, mutation checks and live checks

**Unit and integration** (extending `test/grant-ownership.test.js` and the core-auth tests):
1. With mode `off`, behaviour is identical to today. The full suite stays green.
2. `observe` records one row per call, with no body or secret, and never blocks. A presented valid credential is marked would-pass, and an invalid one would-fail.
3. Valid API key: resolves the principal. Revoked, expired or wrong secret: 401 in enforce modes, would-fail in observe. The key is compared by hash, in constant time.
4. Props: a binding with an allowlisted `caller` resolves. An unknown `caller` or missing props falls back to the other credential kinds. A forged `X-Caller` header is ignored.
5. `assertCallerIdentity` binds `author` on create_stone. `slop-agent:*` and `slop-user:*` are accepted only for the board's props principal. Every other wildcard attempt is refused.
6. `enforce_writes`: every writing tool in the registry is refused without a credential, and every read still works. A registry-wide test fails if a new writing tool is added without being classified.
7. `enforce_all`: reads are refused, and `initialize`/`tools/list` still answer.
8. `MCP_AUTH_ENFORCE_CLIENTS`: only listed principals are enforced.
9. Grant ownership with an authenticated principal: a non-author is refused even when it claims `grantor_actor_id`, which closes the #111 gap.

**Mutation checks** (each must fail at least one test):
- skipping the hash comparison;
- accepting expired keys;
- dropping `author` from the checked fields;
- letting the board's alias wildcard apply to other principals;
- treating an unclassified tool as a read;
- logging a token in observations.

**Live check plan, per phase:**
- **P1:** one call per known client appears in the report with the right kind, and no secret appears anywhere.
- **P2:** each migrated client shows authenticated calls.
- **P3:** for each client, one AC1 `send_message` and one harmless test stone succeed. An unauthenticated `create_stone` returns 401. A spoofed `author` returns `caller_assertion_forbidden`. The Slop Talk board can still attach and create.
- **P4:** an unauthenticated `cairnstone_get_stone` returns 401, and `tools/list` still works.

## 7. Decisions for Jared

1. **Reads:** stop at P3 (writes authenticated, reads open), or go to P4 (everything authenticated)? Recommendation: P3 first, then decide P4 from the P1 data about who reads.
2. **Key lifetime:** 90 days with a 14-day warning, or longer for CI?
3. **Grok connectors:** if the xAI or Grok mobile connector supports MCP OAuth, prefer core-auth; otherwise use API keys. This needs a quick check in the Grok app.
4. **Legacy free-text authors:** existing stones keep their author strings. After P3, a new stone's author must be the caller's principal or an alias. Is that acceptable for repo-stoning flows that used human names as `author`?
5. **`x402-cairnstone` direct D1/R2 access:** it writes to the vault outside `/mcp`, so none of this covers it. Options are a separate review: narrow its binding to read-only tables, or move its writes onto authenticated `/mcp`.
6. **`/mcp-b` and `/mcp/core`:** apply the same mode to them (recommended), or retire `/mcp-b` once clients reconnect?

## 8. Cost and effort

- **Cost:** $0 new (existing Workers and D1). P1 adds one D1 write per call, which is bounded and rolled up daily.
- **Rough size:**
  - P1: about 1 day, plus 7–14 days of observing.
  - P2: about 2–3 days, plus client migrations.
  - P3: about 1 day, plus the per-client canary.
  - P4: hours.
