// /mcp auth P1 (observe only). Proposal: docs/MCP_AUTH_PROPOSAL.md (f55f037), GO: Jared 2026-11-28
// (AC1 msg:cairnstone-mcp-auth-p1-go-20261128-01). Records who calls the unauthenticated MCP routes
// (/mcp, /mcp-b, /mcp/core) and with what credential, so P2 can migrate every client. NEVER blocks,
// NEVER throws into the request path, and NEVER stores bodies, tokens or credential values.
// Switch: env.MCP_AUTH_MODE = "off" (default) | "observe". Later modes (enforce_writes) are P3 and
// are deliberately not recognised here: anything else is treated as "off".
import { validateAccessToken, canonicalCoreAuthResource } from "./core-auth.js";

export const MCP_AUTH_MODES = Object.freeze(["off", "observe"]);
export const IDENTITY_FIELDS = Object.freeze(["from", "recipient_id", "actor_id", "grantor_actor_id", "author", "principal_actor_id"]);
const WRITE_RE = /(create|commit|set_|link|send|grant_create|revoke|delete|write|append|update|import|reconcile|dispatch|propose|note_self|mark_|forward|execute|cancel|attach|detach|lease|pause|resume|transition|register|hydrate|rename|record_|_accept|claim)/;
const ACTOR_RE = /^[A-Za-z0-9][A-Za-z0-9._:@/*-]{0,127}$/;
const RETENTION_DAYS = 30;

export function mcpAuthMode(env) {
  const raw = typeof env?.MCP_AUTH_MODE === "string" ? env.MCP_AUTH_MODE.trim().toLowerCase() : "off";
  return MCP_AUTH_MODES.includes(raw) ? raw : "off";
}

export const isWriteTool = name => typeof name === "string" && WRITE_RE.test(name);

const clip = (v, n) => (typeof v === "string" ? v.slice(0, n) : null);
async function sha16(text) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].slice(0, 8).map(b => b.toString(16).padStart(2, "0")).join("");
}

// P2-props (docs/AC1_AGENT_INBOXES_PROPOSAL.md §4.1, docs/MCP_AUTH_PROPOSAL.md §3.2; GO: Jared, AC1
// msg:agent-ac1-inboxes-p2props-repin-go-20261129-01). A service binding's ctx.props can only be set by someone
// who can deploy the CALLING Worker in this account, so no secret is involved. MCP_TRUSTED_BINDINGS is the
// owner-maintained allowlist of caller names (comma-separated). Observe only: nothing is granted or refused here.
const CALLER_RE = /^[A-Za-z][A-Za-z0-9_-]*:[A-Za-z0-9][A-Za-z0-9._:@/-]{0,126}$/;
export function trustedBindings(env) {
  const raw = typeof env?.MCP_TRUSTED_BINDINGS === "string" ? env.MCP_TRUSTED_BINDINGS : "";
  return new Set(raw.split(",").map(s => s.trim()).filter(s => CALLER_RE.test(s)));
}
/** The trusted caller name from service-binding props, or null. For later phases; P2-props only observes it. */
export function trustedBindingCaller(env, props) {
  const caller = props && typeof props.caller === "string" ? props.caller.trim() : "";
  return caller && CALLER_RE.test(caller) && trustedBindings(env).has(caller) ? caller : null;
}

// Credential KIND only; the value is never stored or returned.
export async function classifyCredential(request, env, url, props) {
  if (props && typeof props.caller === "string" && props.caller) {
    return { kind: "service_binding_props", result: trustedBindingCaller(env, props) ? "would_pass" : "would_fail", caller: clip(props.caller, 128) };
  }
  const header = request.headers.get("authorization") || "";
  const m = header.match(/^Bearer\s+(.+)$/i);
  if (!m) return { kind: "none", result: "none" };
  const token = m[1].trim();
  if (token.startsWith("csk_")) return { kind: "bearer_csk", result: "unchecked" }; // P2 issues these; none exist in P1
  try {
    const v = await validateAccessToken(env, token, { expectedResource: canonicalCoreAuthResource(env, url), url });
    if (v?.ok) return { kind: "bearer_core_auth", result: "would_pass" };
  } catch { /* fall through */ }
  return { kind: "bearer_other", result: "would_fail" };
}

// Identity claims: only the named fields, only values that look like actor ids.
export function identityClaims(args) {
  if (!args || typeof args !== "object" || Array.isArray(args)) return null;
  const out = {};
  for (const f of IDENTITY_FIELDS) {
    const v = args[f];
    if (typeof v === "string" && ACTOR_RE.test(v.trim())) out[f] = v.trim();
    else if (Array.isArray(v) && f !== "author") { /* lists such as `to` are not identity fields here */ }
  }
  if (Array.isArray(args.to)) out.to = args.to.filter(x => typeof x === "string" && ACTOR_RE.test(x)).slice(0, 10);
  return Object.keys(out).length ? out : null;
}

function rowFor(item, base) {
  const method = clip(item?.method, 64);
  const tool = method === "tools/call" ? clip(item?.params?.name, 128) : null;
  const ci = method === "initialize" ? item?.params?.clientInfo : null;
  const claims = method === "tools/call" ? identityClaims(item?.params?.arguments) : null;
  return {
    ...base,
    id: "mao_" + crypto.randomUUID(),
    rpc_method: method,
    tool,
    is_write: tool && isWriteTool(tool) ? 1 : 0,
    claims_json: claims ? JSON.stringify(claims) : null,
    client_name: clip(ci?.name, 120),
    client_version: clip(ci?.version, 60)
  };
}

// Build the rows for one HTTP request (a single RPC or a batch). Pure apart from hashing.
export async function observationRows(request, env, url, rpc, { props = null, sessionId = null } = {}) {
  const cred = await classifyCredential(request, env, url, props);
  const base = {
    observed_at: new Date().toISOString(),
    route: url.pathname,
    credential_kind: cred.kind,
    credential_result: cred.result,
    props_caller: cred.caller || null,
    user_agent: clip(request.headers.get("user-agent"), 200),
    session_hash: sessionId ? await sha16("mcp-session:" + sessionId) : null
  };
  const items = Array.isArray(rpc) ? rpc.slice(0, 50) : [rpc];
  return items.filter(x => x && typeof x === "object").map(item => rowFor(item, base));
}

export async function writeObservations(db, rows) {
  if (!db || !rows.length) return { ok: true, written: 0 };
  const stmts = rows.map(r => db.prepare(
    "INSERT INTO mcp_auth_observations (id, observed_at, route, rpc_method, tool, is_write, credential_kind, credential_result, props_caller, claims_json, client_name, client_version, user_agent, session_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(r.id, r.observed_at, r.route, r.rpc_method, r.tool, r.is_write, r.credential_kind, r.credential_result, r.props_caller, r.claims_json, r.client_name, r.client_version, r.user_agent, r.session_hash));
  if (Math.random() < 0.002) {
    stmts.push(db.prepare("DELETE FROM mcp_auth_observations WHERE observed_at < ?").bind(new Date(Date.now() - RETENTION_DAYS * 86400e3).toISOString()));
  }
  if (typeof db.batch === "function") await db.batch(stmts); else for (const s of stmts) await s.run();
  return { ok: true, written: rows.length };
}

// Entry point used by handleMcp. Never throws; never changes the response.
export async function observeMcpRequest(request, env, url, rpc, { props = null, sessionId = null, ctx = null } = {}) {
  if (mcpAuthMode(env) !== "observe") return { observed: false };
  const work = (async () => {
    try {
      const rows = await observationRows(request, env, url, rpc, { props, sessionId });
      await writeObservations(env.CAIRNSTONE_DB, rows);
    } catch (error) {
      console.log("mcp_auth_observe_failed " + String(error?.message || error).slice(0, 120));
    }
  })();
  if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(work); else await work;
  return { observed: true };
}
