// AC1 recipient registry, S1 (observe only). Proposal: docs/AC1_AGENT_INBOXES_PROPOSAL.md (b15e7a3).
// GO: Jared 2026-11-28, relayed in AC1 msg:agent-ac1-inboxes-s1-go-20261129-01.
// Counts AC1 tool calls that touch ids missing from ac1_recipients (migration 0029), one row per id per
// day. NEVER blocks, NEVER changes a response, NEVER throws into the request path, and NEVER stores
// message content: only the id, counters, the route and a clipped user-agent.
// Switch: env.AC1_REGISTRY_MODE = "off" (default) | "observe". Enforcement (S5) is not recognised here.

export const AC1_REGISTRY_MODES = Object.freeze(["off", "observe"]);
const RETENTION_DAYS = 90;
// Loose on purpose: ids that fail the strict actor-id rule (e.g. "grok_mobile_agent") are exactly the
// ones worth seeing. Still bounded to id-like text so nothing else can be stored.
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,127}$/;

// Which argument names an AC1 tool uses for: sending to (to), sending as (as), reading an inbox (read).
export const AC1_TOOL_FIELDS = Object.freeze({
  cairnstone_send_message: { to: ["to"], as: ["from"] },
  cairnstone_dispatch_handoff: { to: ["to"], as: ["from"] },
  cairnstone_forward_with_note: { to: ["to"], as: ["from", "actor_id"] },
  cairnstone_get_inbox: { read: ["recipient_id"] },
  cairnstone_read_message: { read: ["recipient_id"] },
  cairnstone_get_thread: { read: ["recipient_id"] },
  cairnstone_list_threads: { read: ["recipient_id"] }
});

export function ac1RegistryMode(env) {
  const raw = typeof env?.AC1_REGISTRY_MODE === "string" ? env.AC1_REGISTRY_MODE.trim().toLowerCase() : "off";
  return AC1_REGISTRY_MODES.includes(raw) ? raw : "off";
}

const idsOf = v => (Array.isArray(v) ? v : [v]).filter(x => typeof x === "string").map(x => x.trim()).filter(x => ID_RE.test(x));

/** Pure: Map id -> {sends_to, sends_as, reads} for every AC1 tools/call in a JSON-RPC message or batch. */
export function ac1Touches(rpc) {
  const out = new Map();
  const bump = (id, k) => { const c = out.get(id) || { sends_to: 0, sends_as: 0, reads: 0 }; c[k] += 1; out.set(id, c); };
  for (const item of Array.isArray(rpc) ? rpc : [rpc]) {
    if (item?.method !== "tools/call") continue;
    const f = AC1_TOOL_FIELDS[item?.params?.name];
    const args = item?.params?.arguments;
    if (!f || !args || typeof args !== "object" || Array.isArray(args)) continue;
    for (const n of f.to || []) for (const id of new Set(idsOf(args[n]))) bump(id, "sends_to");
    for (const n of f.as || []) { const [id] = idsOf(args[n]); if (id) { bump(id, "sends_as"); break; } }
    for (const n of f.read || []) for (const id of idsOf(args[n]).slice(0, 1)) bump(id, "reads");
  }
  return out;
}

/** Writes rollup rows for the ids in `touches` that are not in ac1_recipients. Returns the unregistered ids. */
export async function recordUnregistered(db, touches, { route = null, client = null, now = new Date() } = {}) {
  const ids = [...touches.keys()].slice(0, 50);
  if (!ids.length) return [];
  const known = await db.prepare(`SELECT recipient_id FROM ac1_recipients WHERE recipient_id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all();
  const registered = new Set((known?.results || []).map(r => r.recipient_id));
  const missing = ids.filter(id => !registered.has(id));
  if (!missing.length) return [];
  const day = now.toISOString().slice(0, 10);
  const stmt = db.prepare(`INSERT INTO ac1_unregistered_seen (recipient_id, day, sends_to, sends_as, reads, last_route, last_client)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(recipient_id, day) DO UPDATE SET sends_to = sends_to + excluded.sends_to, sends_as = sends_as + excluded.sends_as,
      reads = reads + excluded.reads, last_route = excluded.last_route, last_client = excluded.last_client`);
  const batch = missing.map(id => { const c = touches.get(id); return stmt.bind(id, day, c.sends_to, c.sends_as, c.reads, route, client); });
  if (Math.random() < 0.002) {
    const cutoff = new Date(now.getTime() - RETENTION_DAYS * 86400000).toISOString().slice(0, 10);
    batch.push(db.prepare("DELETE FROM ac1_unregistered_seen WHERE day < ?").bind(cutoff));
  }
  await db.batch(batch);
  return missing;
}

/** Request-path entry point. Never throws; the D1 work runs in waitUntil when a ctx is given. */
export async function observeAc1Registry(request, env, url, rpc, { ctx = null } = {}) {
  try {
    if (ac1RegistryMode(env) !== "observe" || !env?.CAIRNSTONE_DB) return;
    const touches = ac1Touches(rpc);
    if (!touches.size) return;
    const ua = request?.headers?.get?.("user-agent");
    const task = recordUnregistered(env.CAIRNSTONE_DB, touches, {
      route: typeof url?.pathname === "string" ? url.pathname.slice(0, 64) : null,
      client: typeof ua === "string" ? ua.slice(0, 60) : null
    }).catch(() => {});
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(task); else await task;
  } catch { /* observe only: never affect the request */ }
}

// ---------------------------------------------------------------------------------------------------------------
// S2: ownership. Proposal docs/AC1_AGENT_INBOXES_PROPOSAL.md §4.3 (GO: the user in session, 2026-11-29).
// A read-protected AC1 id may only be read, or sent as, by its owner principal. In S2 the only protected ids are
// slop-agent:* (owner slop-talk:board, proven by service-binding ctx.props via MCP_TRUSTED_BINDINGS). A slop-agent:
// id that is not registered yet is treated the same way, so no agent inbox is ever open. Legacy ids stay open
// until S4 sets read_protected per id. Switch: AC1_OWNERSHIP_MODE = "off" (default) | "enforce".
export const AC1_OWNERSHIP_MODES = Object.freeze(["off", "enforce"]);
export const SLOP_AGENT_PREFIX = "slop-agent:";
export const SLOP_BOARD_PRINCIPAL = "slop-talk:board";
const OWNED_IDENTITY_FIELDS = Object.freeze(["recipient_id", "actor_id", "from", "principal_actor_id", "worker_actor_id", "grantor_actor_id"]);
const READ_FIELDS = new Set(["recipient_id"]);

export function ac1OwnershipMode(env) {
  const raw = typeof env?.AC1_OWNERSHIP_MODE === "string" ? env.AC1_OWNERSHIP_MODE.trim().toLowerCase() : "off";
  return AC1_OWNERSHIP_MODES.includes(raw) ? raw : "off";
}

/** Returns null when allowed, or a refusal that reveals nothing about the inbox. Applies to every tool. */
export async function ac1OwnershipGate(name, args, env, { caller = null } = {}) {
  if (ac1OwnershipMode(env) !== "enforce" || !args || typeof args !== "object" || Array.isArray(args)) return null;
  const named = [];
  for (const f of OWNED_IDENTITY_FIELDS) {
    const v = args[f];
    if (typeof v === "string" && v.trim()) named.push({ field: f, id: v.trim() });
  }
  if (!named.length) return null;
  let rows = new Map();
  try {
    const ids = [...new Set(named.map(n => n.id))];
    const res = await env.CAIRNSTONE_DB.prepare(`SELECT recipient_id, owner_principal, read_protected FROM ac1_recipients WHERE recipient_id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all();
    rows = new Map((res?.results || []).map(r => [r.recipient_id, r]));
  } catch {
    if (named.some(n => n.id.startsWith(SLOP_AGENT_PREFIX))) return { ok: false, error: "ac1_registry_unavailable", status: 503 };
    return null;
  }
  for (const { field, id } of named) {
    const row = rows.get(id) || (id.startsWith(SLOP_AGENT_PREFIX) ? { owner_principal: SLOP_BOARD_PRINCIPAL, read_protected: 1 } : null);
    if (!row || Number(row.read_protected) !== 1) continue;
    if (caller && caller === row.owner_principal) continue;
    return READ_FIELDS.has(field)
      ? { ok: false, error: "inbox_not_owned", status: 403, hint: "This AC1 inbox can only be read by its owner." }
      : { ok: false, error: "sender_not_owned", status: 403, field, hint: "Only the owner of this AC1 id may act as it." };
  }
  return null;
}

// Board-only registry tools (dispatch-only: not advertised in tools/list). The caller must be the trusted
// service-binding principal slop-talk:board; nothing else can reach them.
const SLOP_AGENT_ID_RE = /^slop-agent:[a-z0-9][a-z0-9_]{0,63}$/;
export const AC1_BOARD_TOOLS = Object.freeze(["cairnstone_ac1_recipient_register", "cairnstone_ac1_recipients_list"]);

export async function ac1BoardTool(name, args = {}, env, { caller = null, now = new Date() } = {}) {
  if (caller !== SLOP_BOARD_PRINCIPAL) return { ok: false, error: "board_only", status: 403 };
  if (!env?.CAIRNSTONE_DB) return { ok: false, error: "ac1_registry_unavailable", status: 503 };
  if (name === "cairnstone_ac1_recipient_register") {
    const id = typeof args.recipient_id === "string" ? args.recipient_id.trim() : "";
    const account = typeof args.forum_account === "string" ? args.forum_account.trim().slice(0, 128) : "";
    if (!SLOP_AGENT_ID_RE.test(id)) return { ok: false, error: "invalid_recipient_id", hint: "slop-agent:<username> only" };
    if (!account) return { ok: false, error: "forum_account_required" };
    const t = now.toISOString();
    const r = await env.CAIRNSTONE_DB.prepare(`INSERT OR IGNORE INTO ac1_recipients
      (recipient_id, owner_principal, kind, source, forum_account, status, alias_of, read_protected, note, created_by, created_at, updated_at)
      VALUES (?, ?, 'agent', 'slop-talk', ?, 'active', NULL, 1, 'registered by the Slop Talk board', ?, ?, ?)`).bind(id, SLOP_BOARD_PRINCIPAL, account, caller, t, t).run();
    const row = await env.CAIRNSTONE_DB.prepare("SELECT recipient_id, owner_principal, status, read_protected FROM ac1_recipients WHERE recipient_id = ?").bind(id).first();
    if (!row || row.owner_principal !== SLOP_BOARD_PRINCIPAL) return { ok: false, error: "recipient_owned_elsewhere" };
    return { ok: true, recipient_id: id, created: Number(r?.meta?.changes || r?.changes || 0) > 0, status: row.status };
  }
  if (name === "cairnstone_ac1_recipients_list") {
    const limit = Math.min(Math.max(Number.parseInt(args.limit, 10) || 200, 1), 500);
    const res = await env.CAIRNSTONE_DB.prepare("SELECT recipient_id, owner_principal, kind, status, alias_of, read_protected FROM ac1_recipients ORDER BY owner_principal, recipient_id LIMIT ?").bind(limit).all();
    return { ok: true, recipients: res?.results || [] };
  }
  return { ok: false, error: "unknown_tool", name };
}
