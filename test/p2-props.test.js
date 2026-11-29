// P2-props: service-binding identity (props.caller) is classified against MCP_TRUSTED_BINDINGS. Observe only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/index.js";
import { classifyCredential, trustedBindings, trustedBindingCaller } from "../src/mcp-auth-observe.js";

const URL0 = new URL("https://cairnstone-v6.jaredtechfit.workers.dev/mcp");
const req = (headers = {}) => new Request(URL0, { method: "POST", headers: { "content-type": "application/json", ...headers } });
const TRUSTED = { MCP_TRUSTED_BINDINGS: "slop-talk:board" };

function sqliteD1() {
  const db = new DatabaseSync(":memory:");
  for (const m of ["0028_mcp_auth_observations.sql", "0029_ac1_recipients.sql"]) db.exec(readFileSync(new URL("../migrations/" + m, import.meta.url), "utf8"));
  const prep = sql => ({ bind: (...p) => ({ run: async () => db.prepare(sql).run(...p), first: async () => db.prepare(sql).get(...p) ?? null, all: async () => ({ results: db.prepare(sql).all(...p) }) }) });
  return { raw: db, prepare: prep, batch: async stmts => { db.exec("BEGIN"); try { for (const s of stmts) await s.run(); db.exec("COMMIT"); } catch (e) { db.exec("ROLLBACK"); throw e; } } };
}

test("trusted bindings: comma list, trimmed, malformed names dropped, empty by default", () => {
  assert.deepEqual([...trustedBindings({})], []);
  assert.deepEqual([...trustedBindings({ MCP_TRUSTED_BINDINGS: " slop-talk:board , bad name,*, x:y " })].sort(), ["slop-talk:board", "x:y"]);
  assert.equal(trustedBindingCaller(TRUSTED, { caller: "slop-talk:board" }), "slop-talk:board");
  assert.equal(trustedBindingCaller(TRUSTED, { caller: " slop-talk:board " }), "slop-talk:board");
  for (const props of [null, {}, { caller: "slop-talk:Board" }, { caller: "other:worker" }, { caller: 7 }]) assert.equal(trustedBindingCaller(TRUSTED, props), null, JSON.stringify(props));
  assert.equal(trustedBindingCaller({}, { caller: "slop-talk:board" }), null, "nothing is trusted without the allowlist");
});

test("classification: listed caller would_pass, unlisted would_fail; a bearer header never overrides props", async () => {
  assert.deepEqual(await classifyCredential(req(), TRUSTED, URL0, { caller: "slop-talk:board" }), { kind: "service_binding_props", result: "would_pass", caller: "slop-talk:board" });
  assert.deepEqual(await classifyCredential(req(), TRUSTED, URL0, { caller: "p2props-smoke:1" }), { kind: "service_binding_props", result: "would_fail", caller: "p2props-smoke:1" });
  assert.deepEqual(await classifyCredential(req(), {}, URL0, { caller: "slop-talk:board" }), { kind: "service_binding_props", result: "would_fail", caller: "slop-talk:board" });
  const withBearer = await classifyCredential(req({ authorization: "Bearer zz-not-real" }), TRUSTED, URL0, { caller: "slop-talk:board" });
  assert.equal(withBearer.result, "would_pass");
  assert.equal((await classifyCredential(req(), TRUSTED, URL0, null)).kind, "none", "no props: unchanged P1 behaviour");
});

test("over /mcp: ctx.props.caller is recorded as would_pass, the response is identical with or without props", async () => {
  const d1 = sqliteD1();
  const pending = [];
  const body = JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/list" });
  const ask = async ctxProps => {
    const ctx = { waitUntil(p) { pending.push(p); }, ...(ctxProps ? { props: ctxProps } : {}) };
    const t = await (await worker.fetch(new Request(URL0, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body }), { CAIRNSTONE_DB: d1, MCP_AUTH_MODE: "observe", ...TRUSTED }, ctx)).text();
    await Promise.all(pending);
    return t;
  };
  const plain = await ask(null);
  const board = await ask({ caller: "slop-talk:board" });
  const other = await ask({ caller: "p2props-smoke:1" });
  assert.equal(board, plain);
  assert.equal(other, plain);
  const rows = d1.raw.prepare("SELECT credential_kind, credential_result, props_caller FROM mcp_auth_observations ORDER BY rowid").all().map(r => ({ ...r }));
  assert.deepEqual(rows, [
    { credential_kind: "none", credential_result: "none", props_caller: null },
    { credential_kind: "service_binding_props", credential_result: "would_pass", props_caller: "slop-talk:board" },
    { credential_kind: "service_binding_props", credential_result: "would_fail", props_caller: "p2props-smoke:1" }
  ]);
});

test("config: MCP_TRUSTED_BINDINGS lists exactly slop-talk:board; both observe switches stay observe", () => {
  const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  assert.match(toml, /^MCP_TRUSTED_BINDINGS = "slop-talk:board"$/m);
  assert.match(toml, /^MCP_AUTH_MODE = "observe"$/m);
  assert.match(toml, /^AC1_REGISTRY_MODE = "observe"$/m);
});
