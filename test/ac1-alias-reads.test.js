// AC1 S3: alias reads (read time only; no delivery row is rewritten). Uses the real migrations in node:sqlite.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/index.js";
import { aliasReadsOn, mailboxIdsFor } from "../src/correspondence.js";

const MIG = new URL("../migrations/", import.meta.url);
function harness(extraEnv = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = OFF");
  for (const f of readdirSync(MIG).filter(f => /^0\d+.*\.sql$/.test(f)).sort()) db.exec(readFileSync(new URL(f, MIG), "utf8"));
  const prep = sql => ({ bind: (...p) => ({ run: async () => { const r = db.prepare(sql).run(...p); return { meta: { changes: r.changes } }; }, first: async () => db.prepare(sql).get(...p) ?? null, all: async () => ({ results: db.prepare(sql).all(...p).map(r => ({ ...r })) }) }), run: async () => db.prepare(sql).run(), first: async () => db.prepare(sql).get() ?? null, all: async () => ({ results: db.prepare(sql).all() }) });
  const r2 = new Map();
  const env = {
    CAIRNSTONE_DB: { prepare: prep, batch: async st => { const o = []; for (const s of st) o.push(await s.run()); return o; } },
    CAIRNSTONE_RAW: { async get(k) { return r2.has(k) ? { async text() { return r2.get(k); } } : null; }, async put(k, v) { r2.set(k, String(v)); }, async head(k) { return r2.has(k) ? {} : null; } },
    AC1_OWNERSHIP_MODE: "enforce", MCP_TRUSTED_BINDINGS: "slop-talk:board", AC1_ALIAS_READS: "on", ...extraEnv
  };
  const call = async (name, args, props) => {
    const r = await worker.fetch(new Request("https://x/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }), env, { waitUntil() {}, ...(props ? { props } : {}) });
    const j = await r.json();
    return j.result ? JSON.parse(j.result.content[0].text) : { rpc_error: j.error?.message };
  };
  return { db, env, call };
}
const BOARD = { caller: "slop-talk:board" };
const deliveries = db => db.prepare("SELECT id, recipient_id, message_id, status FROM correspondence_deliveries ORDER BY id").all().map(r => ({ ...r }));

async function seed(call) {
  assert.equal((await call("cairnstone_send_message", { from: "claude-code:cairnstone-v6", to: ["grok:chat"], content: "old mail to the alias", message_id: "msg:a1", thread_id: "thread:t", subject: "to alias" })).ok, true);
  assert.equal((await call("cairnstone_send_message", { from: "claude-code:cairnstone-v6", to: ["slop-agent:grok_mobile_agent"], content: "new mail", message_id: "msg:c1", thread_id: "thread:t", subject: "to canonical" })).ok, true);
}

test("switch: on only for 'on'; aliases resolve to single-hop active targets", async () => {
  assert.equal(aliasReadsOn({}), false);
  assert.equal(aliasReadsOn({ AC1_ALIAS_READS: " ON " }), true);
  const { env } = harness();
  assert.deepEqual(await mailboxIdsFor(env, "slop-agent:grok_mobile_agent"), ["slop-agent:grok_mobile_agent", "grok:cairnstone-v6", "grok:chat", "grok:xai"]);
  assert.deepEqual(await mailboxIdsFor(env, "grok:chat"), ["grok:chat"], "an alias has no aliases of its own");
  assert.deepEqual(await mailboxIdsFor({ ...env, AC1_ALIAS_READS: "off" }, "slop-agent:grok_mobile_agent"), ["slop-agent:grok_mobile_agent"]);
  assert.deepEqual(await mailboxIdsFor({ ...env, CAIRNSTONE_DB: { prepare() { throw new Error("down"); } } }, "x:y"), ["x:y"], "registry trouble falls back to the id alone");
});

test("the canonical inbox and thread include alias mail with addressed_to; delivery rows are untouched", async () => {
  const { db, call } = harness();
  await seed(call);
  const before = deliveries(db);
  const inbox = await call("cairnstone_get_inbox", { recipient_id: "slop-agent:grok_mobile_agent" }, BOARD);
  assert.deepEqual(inbox.messages.map(m => [m.message_id, m.addressed_to ?? null]), [["msg:c1", null], ["msg:a1", "grok:chat"]]);
  const thread = await call("cairnstone_get_thread", { recipient_id: "slop-agent:grok_mobile_agent", thread_id: "thread:t" }, BOARD);
  assert.equal(thread.messages.length, 2);
  const threads = await call("cairnstone_list_threads", { recipient_id: "slop-agent:grok_mobile_agent" }, BOARD);
  assert.equal(threads.threads.length, 1);
  assert.deepEqual(deliveries(db), before, "reading changes no delivery row");
});

test("read_message through the canonical id marks the alias delivery read (and only it)", async () => {
  const { db, call } = harness();
  await seed(call);
  const r = await call("cairnstone_read_message", { recipient_id: "slop-agent:grok_mobile_agent", message_id: "msg:a1" }, BOARD);
  assert.equal(r.ok, true);
  const rows = deliveries(db);
  assert.equal(rows.find(x => x.message_id === "msg:a1").status, "read");
  assert.equal(rows.find(x => x.message_id === "msg:c1").status, "delivered");
  assert.equal(rows.length, 2, "no row added or moved");
});

test("off: the canonical inbox shows only its own mail; the alias id itself is unchanged either way", async () => {
  const { call, env } = harness({ AC1_ALIAS_READS: "off" });
  await seed(call);
  assert.deepEqual((await call("cairnstone_get_inbox", { recipient_id: "slop-agent:grok_mobile_agent" }, BOARD)).messages.map(m => m.message_id), ["msg:c1"]);
  for (const mode of ["off", "on"]) {
    env.AC1_ALIAS_READS = mode;
    const own = await call("cairnstone_get_inbox", { recipient_id: "grok:chat" });
    assert.deepEqual(own.messages.map(m => [m.message_id, m.addressed_to ?? null]), [["msg:a1", null]], mode);
  }
});

test("alias reads never bypass ownership: a plain caller still cannot read the canonical slop-agent inbox", async () => {
  const { call } = harness();
  await seed(call);
  assert.equal((await call("cairnstone_get_inbox", { recipient_id: "slop-agent:grok_mobile_agent" })).error, "inbox_not_owned");
  assert.equal((await call("cairnstone_read_message", { recipient_id: "slop-agent:grok_mobile_agent", message_id: "msg:a1" })).error, "inbox_not_owned");
});

test("aliases of a retired or alias id are ignored", async () => {
  const { db, env } = harness();
  db.exec("INSERT INTO ac1_recipients VALUES ('x:old','client:claude-app','legacy','owner',NULL,'alias','claude:pickup',0,'','t','t','t')");
  assert.deepEqual(await mailboxIdsFor(env, "claude:pickup"), ["claude:pickup"]);
});

test("one message to both an id and its alias: read_message via the id marks the id's own delivery", async () => {
  const { db, call } = harness();
  assert.equal((await call("cairnstone_send_message", { from: "claude-code:cairnstone-v6", to: ["slop-agent:grok_mobile_agent", "grok:chat"], content: "to both", message_id: "msg:both" })).ok, true);
  const r = await call("cairnstone_read_message", { recipient_id: "slop-agent:grok_mobile_agent", message_id: "msg:both" }, BOARD);
  assert.equal(r.ok, true);
  const rows = deliveries(db).filter(x => x.message_id === "msg:both");
  assert.equal(rows.find(x => x.recipient_id === "slop-agent:grok_mobile_agent").status, "read");
  assert.equal(rows.find(x => x.recipient_id === "grok:chat").status, "delivered");
});
