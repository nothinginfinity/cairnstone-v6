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
