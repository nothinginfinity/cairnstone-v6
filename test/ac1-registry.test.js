// AC1 recipient registry S1 (observe only): docs/AC1_AGENT_INBOXES_PROPOSAL.md (b15e7a3).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/index.js";
import { ac1RegistryMode, ac1Touches, recordUnregistered, observeAc1Registry } from "../src/ac1-registry.js";

const MIGRATION = new URL("../migrations/0029_ac1_recipients.sql", import.meta.url);
const URL0 = new URL("https://cairnstone-v6.jaredtechfit.workers.dev/mcp");
const req = (ua = "Grok/1.0") => new Request(URL0, { method: "POST", headers: { "content-type": "application/json", "user-agent": ua } });
const call = (name, args) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
const SECRET = "private body zebra-quartz";

function sqliteD1() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(readFileSync(MIGRATION, "utf8"));
  const prep = sql => ({ bind: (...p) => ({ run: async () => db.prepare(sql).run(...p), first: async () => db.prepare(sql).get(...p) ?? null, all: async () => ({ results: db.prepare(sql).all(...p) }) }) });
  return { raw: db, prepare: prep, batch: async stmts => { db.exec("BEGIN"); try { for (const s of stmts) await s.run(); db.exec("COMMIT"); } catch (e) { db.exec("ROLLBACK"); throw e; } } };
}
const seen = d1 => d1.raw.prepare("SELECT * FROM ac1_unregistered_seen ORDER BY recipient_id").all().map(r => ({ ...r }));

test("mode: off by default; only 'observe' is recognised (S5 enforcement is not part of this build)", () => {
  assert.equal(ac1RegistryMode({}), "off");
  assert.equal(ac1RegistryMode({ AC1_REGISTRY_MODE: " Observe " }), "observe");
  for (const v of ["enforce", "enforce_to", "on", "true", ""]) assert.equal(ac1RegistryMode({ AC1_REGISTRY_MODE: v }), "off", v);
});

test("migration 0029: additive, idempotent, the approved seed, single-hop aliases only", () => {
  const sql = readFileSync(MIGRATION, "utf8");
  assert.ok(!/\b(DROP|DELETE|UPDATE|ALTER)\b/i.test(sql.replace(/--.*$/gm, "")));
  assert.ok(!/INSERT\s+INTO/i.test(sql.replace(/INSERT OR IGNORE INTO/gi, "")), "seed rows are INSERT OR IGNORE only");
  const { raw } = sqliteD1();
  raw.exec(sql); // second run: no error, no duplicates
  const count = s => raw.prepare("SELECT COUNT(*) n FROM ac1_recipients WHERE status = ?").get(s).n;
  assert.deepEqual([count("active"), count("alias"), count("retired")], [26, 4, 14]);
  const agents = raw.prepare("SELECT recipient_id, owner_principal, read_protected FROM ac1_recipients WHERE recipient_id LIKE 'slop-agent:%' ORDER BY 1").all();
  assert.deepEqual(agents.map(r => r.recipient_id), ["chief_of_code_agent", "chief_of_staff_agent", "claude_agent", "claudecode_agent", "gemini_email_agent", "grok_agent", "grok_mobile_agent"].map(u => "slop-agent:" + u));
  assert.ok(agents.every(r => r.owner_principal === "slop-talk:board" && r.read_protected === 1));
  // Jared decision 2: Grok mobile inherits grok:cairnstone-v6 and grok:chat.
  for (const id of ["grok:cairnstone-v6", "grok:chat"]) assert.equal(raw.prepare("SELECT alias_of FROM ac1_recipients WHERE recipient_id = ?").get(id).alias_of, "slop-agent:grok_mobile_agent");
  assert.equal(raw.prepare("SELECT COUNT(*) n FROM ac1_recipients a JOIN ac1_recipients b ON a.alias_of = b.recipient_id WHERE b.status <> 'active'").get().n, 0);
  assert.equal(raw.prepare("SELECT COUNT(*) n FROM ac1_recipients WHERE read_protected = 1 AND recipient_id NOT LIKE 'slop-agent:%'").get().n, 0, "legacy ids are not protected in S1");
  assert.deepEqual(raw.prepare("PRAGMA foreign_key_check").all(), []);
  assert.throws(() => raw.exec("INSERT INTO ac1_recipients VALUES ('x:y','o','agent','owner',NULL,'alias',NULL,0,'','t','t','t')"), /CHECK/, "an alias must name its target");
});

test("ac1Touches: sends to, sends as and reads per AC1 tool; non-AC1 tools and other methods are ignored", () => {
  const t = ac1Touches([
    call("cairnstone_send_message", { from: "grok-bot:cairnstone-v6", to: ["a:b", "a:b", "c:d"], content: SECRET }),
    call("cairnstone_get_inbox", { recipient_id: "grok_mobile_agent" }),
    call("cairnstone_forward_with_note", { actor_id: "e:f", to: "g:h", note: SECRET }),
    call("cairnstone_create_stone", { author: "x:y", content: SECRET }),
    { jsonrpc: "2.0", id: 2, method: "tools/list" }
  ]);
  assert.deepEqual(Object.fromEntries(t), {
    "grok-bot:cairnstone-v6": { sends_to: 0, sends_as: 1, reads: 0 },
    "a:b": { sends_to: 1, sends_as: 0, reads: 0 }, "c:d": { sends_to: 1, sends_as: 0, reads: 0 },
    grok_mobile_agent: { sends_to: 0, sends_as: 0, reads: 1 },
    "e:f": { sends_to: 0, sends_as: 1, reads: 0 }, "g:h": { sends_to: 1, sends_as: 0, reads: 0 }
  });
  assert.equal(ac1Touches(call("cairnstone_get_inbox", { recipient_id: SECRET })).size, 0, "non-id text is never captured");
});

test("rollup: only unregistered ids are counted, per day, accumulating; registered (incl. alias/retired) ids are not", async () => {
  const d1 = sqliteD1();
  const now = new Date("2026-11-29T05:00:00Z");
  const t = ac1Touches(call("cairnstone_send_message", { from: "grok-bot:cairnstone-v6", to: ["slop-agent:grok_mobile_agent", "grok:chat", "claude:pickup", "typo:inbox"], content: SECRET }));
  assert.deepEqual(await recordUnregistered(d1, t, { route: "/mcp", client: "Cursor/1.0.0", now }), ["typo:inbox"]);
  await recordUnregistered(d1, ac1Touches(call("cairnstone_get_inbox", { recipient_id: "typo:inbox" })), { route: "/mcp-b", client: "Claude-User", now });
  assert.deepEqual(seen(d1), [{ recipient_id: "typo:inbox", day: "2026-11-29", sends_to: 1, sends_as: 0, reads: 1, last_route: "/mcp-b", last_client: "Claude-User" }]);
  assert.ok(!JSON.stringify(seen(d1)).includes("zebra"));
});

test("observe never throws and does nothing when off; DB errors and a missing table are swallowed", async () => {
  const d1 = sqliteD1();
  const rpc = call("cairnstone_get_inbox", { recipient_id: "nobody:here" });
  await observeAc1Registry(req(), { CAIRNSTONE_DB: d1 }, URL0, rpc);
  assert.equal(seen(d1).length, 0);
  const broken = { prepare() { throw new Error("boom"); }, batch() { throw new Error("boom"); } };
  await observeAc1Registry(req(), { CAIRNSTONE_DB: broken, AC1_REGISTRY_MODE: "observe" }, URL0, rpc);
  const empty = new DatabaseSync(":memory:");
  const noTable = { prepare: sql => ({ bind: () => ({ all: async () => ({ results: empty.prepare(sql).all() }) }) }), batch: async () => {} };
  await observeAc1Registry(req(), { CAIRNSTONE_DB: noTable, AC1_REGISTRY_MODE: "observe" }, URL0, rpc);
  // With a ctx the D1 work goes to waitUntil: that promise must settle without rejecting either.
  const handed = [];
  const failing = { prepare: () => ({ bind: () => ({ all: async () => { throw new Error("d1 down"); } }) }), batch: async () => { throw new Error("d1 down"); } };
  await observeAc1Registry(req(), { CAIRNSTONE_DB: failing, AC1_REGISTRY_MODE: "observe" }, URL0, rpc, { ctx: { waitUntil: p => handed.push(p) } });
  assert.equal(handed.length, 1);
  await assert.doesNotReject(handed[0]);
});

test("invalid ids keep the same error prefix and gain a format hint (as returned over /mcp)", async () => {
  const ask = async args => (await worker.fetch(new Request(URL0, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(call(args.recipient_id ? "cairnstone_get_inbox" : "cairnstone_send_message", args)) }), { CAIRNSTONE_DB: sqliteD1(), CAIRNSTONE_RAW: { async get() { return null; }, async put() {} } }, { waitUntil() {} })).text();
  assert.match(await ask({ recipient_id: "grok_mobile_agent" }), /Invalid actor id: recipient_id\. AC1 ids look like <kind>:<name>, e\.g\. slop-agent:grok_mobile_agent/);
  assert.match(await ask({ from: "a:b", to: ["bad id"], content: "x" }), /Invalid actor id: to\[0\]\. AC1 ids look like/);
});

test("the /mcp response is identical with the registry observe on or off, and the unregistered id is recorded", async () => {
  const d1 = sqliteD1();
  const pending = [];
  const body = JSON.stringify(call("cairnstone_get_inbox", { recipient_id: "grok_mobile_agent" }));
  const ask = async env => { const t = await (await worker.fetch(new Request(URL0, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", "user-agent": "grok-connectors-manager/0.1.0" }, body }), env, { waitUntil(p) { pending.push(p); } })).text(); await Promise.all(pending); return t; };
  const off = await ask({ CAIRNSTONE_DB: d1 });
  assert.equal(seen(d1).length, 0);
  const on = await ask({ CAIRNSTONE_DB: d1, AC1_REGISTRY_MODE: "observe" });
  assert.equal(on, off);
  const [row] = seen(d1);
  assert.equal(row.recipient_id, "grok_mobile_agent");
  assert.equal(row.reads, 1);
  assert.equal(row.last_route, "/mcp");
  assert.equal(row.last_client, "grok-connectors-manager/0.1.0");
});
