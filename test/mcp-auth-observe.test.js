// /mcp auth P1 (observe only): docs/MCP_AUTH_PROPOSAL.md (f55f037).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/index.js";
import { mcpAuthMode, observeMcpRequest, observationRows, writeObservations, identityClaims, isWriteTool } from "../src/mcp-auth-observe.js";

const URL0 = new URL("https://cairnstone-v6.jaredtechfit.workers.dev/mcp");
const req = (headers = {}, path = "/mcp") => new Request("https://cairnstone-v6.jaredtechfit.workers.dev" + path, { method: "POST", headers: { "content-type": "application/json", ...headers } });
const SECRET_BODY = "super secret stone content zebra-quartz";
const call = (name, args) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });

// A real SQLite DB with migration 0028, shaped like D1's prepare/bind/run/batch.
function sqliteD1() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../migrations/0028_mcp_auth_observations.sql", import.meta.url), "utf8"));
  const prep = sql => ({ bind: (...p) => ({ run: async () => db.prepare(sql).run(...p), first: async () => db.prepare(sql).get(...p) ?? null, all: async () => ({ results: db.prepare(sql).all(...p) }), _sql: sql, _p: p }) });
  return { raw: db, prepare: prep, batch: async stmts => { db.exec("BEGIN"); try { for (const s of stmts) await s.run(); db.exec("COMMIT"); } catch (e) { db.exec("ROLLBACK"); throw e; } } };
}
const rows = d1 => d1.raw.prepare("SELECT * FROM mcp_auth_observations ORDER BY rowid").all();

test("mode: off by default; only 'observe' is recognised (P3 modes are not part of this build)", () => {
  assert.equal(mcpAuthMode({}), "off");
  assert.equal(mcpAuthMode({ MCP_AUTH_MODE: " Observe " }), "observe");
  for (const v of ["enforce_writes", "enforce_all", "required", "on", ""]) assert.equal(mcpAuthMode({ MCP_AUTH_MODE: v }), "off", v);
});

test("off: nothing is written", async () => {
  const d1 = sqliteD1();
  const r = await observeMcpRequest(req(), { CAIRNSTONE_DB: d1 }, URL0, call("cairnstone_create_stone", { author: "a:b", content: SECRET_BODY }));
  assert.equal(r.observed, false);
  assert.equal(rows(d1).length, 0);
});

test("observe: one row per call with tool, write flag, credential kind and identity claims; never the body", async () => {
  const d1 = sqliteD1();
  await observeMcpRequest(req({ "user-agent": "Grok/1.0" }), { CAIRNSTONE_DB: d1, MCP_AUTH_MODE: "observe" }, URL0,
    call("cairnstone_create_stone", { author: "slop-agent:claude_agent", title: "t", content: SECRET_BODY, chain: "c" }));
  const [r] = rows(d1);
  assert.equal(r.route, "/mcp"); assert.equal(r.rpc_method, "tools/call"); assert.equal(r.tool, "cairnstone_create_stone");
  assert.equal(r.is_write, 1); assert.equal(r.credential_kind, "none"); assert.equal(r.credential_result, "none");
  assert.deepEqual(JSON.parse(r.claims_json), { author: "slop-agent:claude_agent" });
  assert.equal(r.user_agent, "Grok/1.0");
  assert.ok(!JSON.stringify(rows(d1)).includes("zebra-quartz"), "no tool argument content stored");
});

test("batches give one row per item; initialize records clientInfo; reads are not marked as writes", async () => {
  const d1 = sqliteD1();
  const batch = [
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { clientInfo: { name: "grok-mobile", version: "2.3" } } },
    call("cairnstone_get_stone", { hash: "a".repeat(64) }),
    call("cairnstone_send_message", { from: "grok-bot:cairnstone-v6", to: ["claude-code:cairnstone-v6"], content: SECRET_BODY })
  ];
  await observeMcpRequest(req({}, "/mcp-b"), { CAIRNSTONE_DB: d1, MCP_AUTH_MODE: "observe" }, new URL("https://x/mcp-b"), batch, { sessionId: "sess-1" });
  const r = rows(d1);
  assert.equal(r.length, 3);
  assert.equal(r[0].client_name, "grok-mobile"); assert.equal(r[0].client_version, "2.3");
  assert.equal(r[1].is_write, 0);
  assert.equal(r[2].is_write, 1); assert.deepEqual(JSON.parse(r[2].claims_json), { from: "grok-bot:cairnstone-v6", to: ["claude-code:cairnstone-v6"] });
  assert.ok(r.every(x => x.route === "/mcp-b" && /^[0-9a-f]{16}$/.test(x.session_hash)));
  assert.ok(!JSON.stringify(r).includes("sess-1"), "session id only as a hash");
});

test("credential kind only: csk_ keys and other bearers are classified, never stored; service-binding props are recorded", async () => {
  const env = { MCP_AUTH_MODE: "observe" };
  const csk = await observationRows(req({ authorization: "Bearer csk_abc_SECRETVALUE" }), env, URL0, call("cairnstone_health", {}));
  assert.equal(csk[0].credential_kind, "bearer_csk"); assert.equal(csk[0].credential_result, "unchecked");
  const other = await observationRows(req({ authorization: "Bearer not-a-real-token-123" }), env, URL0, call("cairnstone_health", {}));
  assert.equal(other[0].credential_kind, "bearer_other"); assert.equal(other[0].credential_result, "would_fail");
  for (const r of [...csk, ...other]) assert.ok(!JSON.stringify(r).includes("SECRETVALUE") && !JSON.stringify(r).includes("not-a-real-token"));
  const props = await observationRows(req(), env, URL0, call("cairnstone_get_inbox", { recipient_id: "claude-code:cairnstone-v6" }), { props: { caller: "slop-talk:board" } });
  assert.equal(props[0].credential_kind, "service_binding_props"); assert.equal(props[0].props_caller, "slop-talk:board");
});

test("identity claims keep only actor-id-shaped values of the named fields", () => {
  assert.equal(identityClaims({ content: "x" }), null);
  assert.deepEqual(identityClaims({ actor_id: "ok:id", from: "has spaces not an id", grantor_actor_id: "x".repeat(300) }), { actor_id: "ok:id" });
  assert.ok(isWriteTool("cairnstone_access_grant_create") && isWriteTool("cairnstone_commit_v2") && !isWriteTool("cairnstone_get_lod") && !isWriteTool("cairnstone_search"));
});

test("observe never throws into the request: DB errors and a missing table are swallowed", async () => {
  const broken = { prepare: () => ({ bind: () => ({ run: async () => { throw new Error("no such table"); } }) }), batch: async () => { throw new Error("no such table: mcp_auth_observations"); } };
  const r = await observeMcpRequest(req(), { CAIRNSTONE_DB: broken, MCP_AUTH_MODE: "observe" }, URL0, call("cairnstone_health", {}));
  assert.equal(r.observed, true);
  assert.equal((await writeObservations(null, [{}])).written, 0);
});

test("the /mcp response is identical with observe on or off (tools/list), and /mcp/core-auth is never observed", async () => {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/list" });
  const pending = [];
  const ask = async (env, path = "/mcp") => { const t = await (await worker.fetch(new Request("https://cairnstone-v6.jaredtechfit.workers.dev" + path, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body }), env, { waitUntil(p) { pending.push(p); } })).text(); await Promise.all(pending); return t; };
  const d1 = sqliteD1();
  const off = await ask({});
  const on = await ask({ MCP_AUTH_MODE: "observe", CAIRNSTONE_DB: d1 });
  assert.equal(on, off);
  assert.equal(rows(d1).length, 1, "the observed /mcp call was recorded");assert.equal(rows(d1)[0].rpc_method, "tools/list");
  const before = rows(d1).length;
  await ask({ MCP_AUTH_MODE: "observe", CAIRNSTONE_DB: d1 }, "/mcp/core-auth");
  assert.equal(rows(d1).length, before, "core-auth requests are not observed");
});

test("migration 0028 is additive and idempotent", () => {
  const sql = readFileSync(new URL("../migrations/0028_mcp_auth_observations.sql", import.meta.url), "utf8").replace(/--.*$/gm, "");
  assert.ok(!/\b(DROP|DELETE|UPDATE|INSERT|ALTER|REPLACE)\b/i.test(sql));
  const db = new DatabaseSync(":memory:");
  db.exec(sql); db.exec(sql);
});
