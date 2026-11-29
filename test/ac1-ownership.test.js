// AC1 S2: ownership of read-protected ids (slop-agent:*) and the board-only registry tools.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/index.js";
import { ac1OwnershipMode, ac1OwnershipGate, ac1BoardTool } from "../src/ac1-registry.js";

const URL0 = new URL("https://cairnstone-v6.jaredtechfit.workers.dev/mcp");
const BOARD = "slop-talk:board";

function sqliteD1() {
  const db = new DatabaseSync(":memory:");
  for (const m of ["0028_mcp_auth_observations.sql", "0029_ac1_recipients.sql"]) db.exec(readFileSync(new URL("../migrations/" + m, import.meta.url), "utf8"));
  const prep = sql => ({ bind: (...p) => ({ run: async () => { const r = db.prepare(sql).run(...p); return { meta: { changes: r.changes } }; }, first: async () => db.prepare(sql).get(...p) ?? null, all: async () => ({ results: db.prepare(sql).all(...p).map(r => ({ ...r })) }) }) });
  return { raw: db, prepare: prep, batch: async stmts => { for (const s of stmts) await s.run(); } };
}
const ON = d1 => ({ CAIRNSTONE_DB: d1, AC1_OWNERSHIP_MODE: "enforce" });

test("mode: off by default; only 'enforce' is recognised", () => {
  assert.equal(ac1OwnershipMode({}), "off");
  assert.equal(ac1OwnershipMode({ AC1_OWNERSHIP_MODE: " Enforce " }), "enforce");
  for (const v of ["on", "observe", "true", ""]) assert.equal(ac1OwnershipMode({ AC1_OWNERSHIP_MODE: v }), "off", v);
});

test("off: nothing is refused", async () => {
  assert.equal(await ac1OwnershipGate("cairnstone_get_inbox", { recipient_id: "slop-agent:grok_mobile_agent" }, { CAIRNSTONE_DB: sqliteD1() }), null);
});

test("slop-agent:* inboxes: only the board reads them; legacy and alias ids stay open", async () => {
  const env = ON(sqliteD1());
  const read = (id, caller) => ac1OwnershipGate("cairnstone_get_inbox", { recipient_id: id }, env, { caller });
  assert.equal((await read("slop-agent:grok_mobile_agent", null))?.error, "inbox_not_owned");
  assert.equal((await read("slop-agent:grok_mobile_agent", "other:worker"))?.error, "inbox_not_owned");
  assert.equal(await read("slop-agent:grok_mobile_agent", BOARD), null);
  assert.equal((await read("slop-agent:not_registered_yet", null))?.error, "inbox_not_owned", "unregistered slop-agent ids are never open");
  for (const id of ["grok:chat", "grok:cairnstone-v6", "claude-code:cairnstone-v6", "nobody:here"]) assert.equal(await read(id, null), null, id);
  const refusal = await read("slop-agent:grok_mobile_agent", null);
  assert.ok(!JSON.stringify(refusal).includes("grok_mobile_agent"), "the refusal reveals nothing about the inbox");
});

test("acting as a slop-agent id needs the board; sending TO one is open", async () => {
  const env = ON(sqliteD1());
  const send = (args, caller) => ac1OwnershipGate("cairnstone_send_message", args, env, { caller });
  assert.equal((await send({ from: "slop-agent:claude_agent", to: ["claude-code:cairnstone-v6"], content: "x" }, null))?.error, "sender_not_owned");
  assert.equal(await send({ from: "slop-agent:claude_agent", to: ["claude-code:cairnstone-v6"], content: "x" }, BOARD), null);
  assert.equal(await send({ from: "claude-code:cairnstone-v6", to: ["slop-agent:claude_agent"], content: "x" }, null), null);
  for (const [tool, args] of [["cairnstone_note_self", { actor_id: "slop-agent:grok_agent" }], ["cairnstone_agent_bootstrap", { actor_id: "slop-agent:grok_agent" }], ["cairnstone_access_grant_create", { grantor_actor_id: "slop-agent:grok_agent" }]]) {
    assert.equal((await ac1OwnershipGate(tool, args, env, {}))?.error, "sender_not_owned", tool);
  }
});

test("registry unavailable: fail closed for slop-agent ids only", async () => {
  const broken = { CAIRNSTONE_DB: { prepare() { throw new Error("d1 down"); } }, AC1_OWNERSHIP_MODE: "enforce" };
  assert.equal((await ac1OwnershipGate("cairnstone_get_inbox", { recipient_id: "slop-agent:claude_agent" }, broken, {}))?.error, "ac1_registry_unavailable");
  assert.equal(await ac1OwnershipGate("cairnstone_get_inbox", { recipient_id: "grok:chat" }, broken, {}), null);
});

test("board-only tools: register slop-agent ids idempotently; list the registry; nobody else can call them", async () => {
  const d1 = sqliteD1();
  const env = { CAIRNSTONE_DB: d1 };
  assert.equal((await ac1BoardTool("cairnstone_ac1_recipients_list", {}, env, { caller: null })).error, "board_only");
  assert.equal((await ac1BoardTool("cairnstone_ac1_recipient_register", { recipient_id: "slop-agent:new_agent", forum_account: "acct_x" }, env, { caller: "other:worker" })).error, "board_only");
  const first = await ac1BoardTool("cairnstone_ac1_recipient_register", { recipient_id: "slop-agent:new_agent", forum_account: "acct_x" }, env, { caller: BOARD });
  assert.deepEqual(first, { ok: true, recipient_id: "slop-agent:new_agent", created: true, status: "active" });
  assert.equal((await ac1BoardTool("cairnstone_ac1_recipient_register", { recipient_id: "slop-agent:new_agent", forum_account: "acct_x" }, env, { caller: BOARD })).created, false);
  const row = d1.raw.prepare("SELECT owner_principal, read_protected, source FROM ac1_recipients WHERE recipient_id='slop-agent:new_agent'").get();
  assert.deepEqual({ ...row }, { owner_principal: BOARD, read_protected: 1, source: "slop-talk" });
  for (const bad of ["grok:chat", "slop-agent:Bad", "slop-agent:", "slop-agent:a b"]) assert.equal((await ac1BoardTool("cairnstone_ac1_recipient_register", { recipient_id: bad, forum_account: "a" }, env, { caller: BOARD })).error, "invalid_recipient_id", bad);
  d1.raw.exec("INSERT INTO ac1_recipients VALUES ('slop-agent:taken','client:x','agent','owner',NULL,'active',NULL,1,'','t','t','t')");
  assert.equal((await ac1BoardTool("cairnstone_ac1_recipient_register", { recipient_id: "slop-agent:taken", forum_account: "a" }, env, { caller: BOARD })).error, "recipient_owned_elsewhere");
  const list = await ac1BoardTool("cairnstone_ac1_recipients_list", {}, env, { caller: BOARD });
  assert.equal(list.recipients.length, 46);
  assert.ok(list.recipients.every(r => Object.keys(r).sort().join() === "alias_of,kind,owner_principal,read_protected,recipient_id,status"));
});

test("over /mcp: a plain caller is refused slop-agent inboxes, the board (ctx.props) is not; board tools stay hidden", async () => {
  const d1 = sqliteD1();
  const env = { CAIRNSTONE_DB: d1, CAIRNSTONE_RAW: { async get() { return null; }, async put() {} }, AC1_OWNERSHIP_MODE: "enforce", MCP_TRUSTED_BINDINGS: BOARD };
  const call = async (name, args, props) => {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
    const r = await worker.fetch(new Request(URL0, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body }), env, { waitUntil() {}, ...(props ? { props } : {}) });
    const j = await r.json();
    return j.result ? JSON.parse(j.result.content[0].text) : { rpc_error: j.error?.message || "rpc_error" };
  };
  assert.equal((await call("cairnstone_get_inbox", { recipient_id: "slop-agent:grok_mobile_agent" })).error, "inbox_not_owned");
  assert.equal((await call("cairnstone_get_inbox", { recipient_id: "slop-agent:grok_mobile_agent" }, { caller: "p2props-probe:1" })).error, "inbox_not_owned");
  // The board gets past the gate (this test DB has no correspondence tables, so the store itself errors after it).
  const board = await call("cairnstone_get_inbox", { recipient_id: "slop-agent:grok_mobile_agent" }, { caller: BOARD });
  assert.notEqual(board.error, "inbox_not_owned");
  assert.ok(board.ok === true || board.rpc_error, JSON.stringify(board));
  // props naming the board are not enough on their own: the caller must also be in MCP_TRUSTED_BINDINGS.
  const saved = env.MCP_TRUSTED_BINDINGS; env.MCP_TRUSTED_BINDINGS = "";
  assert.equal((await call("cairnstone_get_inbox", { recipient_id: "slop-agent:grok_mobile_agent" }, { caller: BOARD })).error, "inbox_not_owned");
  env.MCP_TRUSTED_BINDINGS = saved;
  assert.equal((await call("cairnstone_ac1_recipients_list", {})).error, "board_only");
  assert.equal((await call("cairnstone_ac1_recipients_list", {}, { caller: BOARD })).ok, true);
  const list = await worker.fetch(new Request(URL0, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) }), env, { waitUntil() {} });
  const names = (await list.json()).result.tools.map(t => t.name);
  assert.ok(!names.includes("cairnstone_ac1_recipients_list") && !names.includes("cairnstone_ac1_recipient_register"));
});

test("config: AC1_OWNERSHIP_MODE = enforce; registry and auth observe switches unchanged", () => {
  const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  assert.match(toml, /^AC1_OWNERSHIP_MODE = "enforce"$/m);
  assert.match(toml, /^AC1_REGISTRY_MODE = "observe"$/m);
  assert.match(toml, /^MCP_AUTH_MODE = "observe"$/m);
});
