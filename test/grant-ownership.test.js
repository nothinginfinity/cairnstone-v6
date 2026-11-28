// 2026-11-28 grant-ownership fix: a stone can only be granted by its author or by an actor the stone names in
// metadata.grant_delegates; authenticated callers can only grant as themselves.
import test from "node:test";
import assert from "node:assert/strict";
import { createAccessGrantFromBody, checkGrantOwnership } from "../src/access-grant.js";
import { assertCallerIdentity, CHECKED_CALLER_ASSERTION_FIELDS } from "../src/core-auth.js";

const AUTHOR = "claude-code:cairnstone-v6";
const H1 = "1".repeat(64), H2 = "2".repeat(64), H3 = "3".repeat(64);

class FakeDb {
  constructor() {
    this.grants = new Map();
    this.stones = new Map([
      [H1, { hash: H1, author: AUTHOR, stone_json: JSON.stringify({ border: { hash: H1 }, metadata: {} }) }],
      [H2, { hash: H2, author: "slop-agent:claude_agent", stone_json: JSON.stringify({ metadata: { grant_delegates: ["slop-talk:board"] } }) }],
      [H3, { hash: H3, author: AUTHOR, stone_json: "{not json" }]
    ]);
  }
  prepare(sql) {
    const db = this;
    return {
      bind(...args) {
        return {
          async run() {
            if (sql.includes("INSERT INTO access_grants")) {
              const [grant_id, schema, object_ref, principal_actor_id, permission, grantor_actor_id, created_at, expires_at, notify] = args;
              db.grants.set(grant_id, { grant_id, schema, object_ref, principal_actor_id, permission, grantor_actor_id, created_at, expires_at, revoked_at: null, status: "granted", first_read_at: null, notify, notify_message_id: null, notify_stone_hash: null, accepted_state_authority: 0 });
            }
            return { success: true, meta: { changes: 1 } };
          },
          async first() {
            if (sql.includes("FROM stones WHERE hash")) return db.stones.get(args[0]) || null;
            if (sql.includes("FROM access_grants WHERE grant_id")) return db.grants.get(args[0]) || null;
            return null;
          },
          async all() { return { results: [] }; }
        };
      }
    };
  }
}
const envFor = db => ({ CAIRNSTONE_DB: db });
const grant = (db, object_ref, grantor, principal = "slop-talk:board") =>
  createAccessGrantFromBody({ object_ref, principal_actor_id: principal, permission: "read", grantor_actor_id: grantor }, envFor(db));

test("the author can grant their stone", async () => {
  const db = new FakeDb();
  const r = await grant(db, `stone:${H1}`, AUTHOR);
  assert.equal(r.ok, true);
  assert.equal(db.grants.size, 1);
});

test("anyone else is refused with grantor_not_owner, and nothing is written", async () => {
  const db = new FakeDb();
  for (const who of ["grok-bot:cairnstone-v6", "slop-talk:board", "claude-code:other"]) {
    const r = await grant(db, `stone:${H1}`, who);
    assert.equal(r.ok, false, who);
    assert.equal(r.error, "grantor_not_owner", who);
  }
  assert.equal(db.grants.size, 0);
});

test("an actor listed in the stone's metadata.grant_delegates can grant (and the author still can)", async () => {
  const db = new FakeDb();
  assert.equal((await grant(db, `stone:${H2}`, "slop-talk:board")).ok, true);
  assert.equal((await grant(db, `stone:${H2}`, "slop-agent:claude_agent", "slop-agent:claude_agent")).ok, true);
  assert.equal((await grant(db, `stone:${H2}`, "slop-talk:other")).error, "grantor_not_owner");
});

test("unknown stones are refused; malformed stone_json means no delegates; actor_id alias is checked too", async () => {
  const db = new FakeDb();
  assert.equal((await grant(db, `stone:${"9".repeat(64)}`, AUTHOR)).error, "object_not_found");
  assert.equal((await grant(db, `stone:${H3}`, AUTHOR)).ok, true, "author still works");
  assert.equal((await grant(db, `stone:${H3}`, "slop-talk:board")).error, "grantor_not_owner");
  const viaAlias = await createAccessGrantFromBody({ object_ref: `stone:${H1}`, principal_actor_id: "slop-talk:board", permission: "read", actor_id: "grok-bot:cairnstone-v6" }, envFor(db));
  assert.equal(viaAlias.error, "grantor_not_owner");
});

test("non-stone object refs keep their previous behaviour (no recorded owner)", async () => {
  const db = new FakeDb();
  assert.deepEqual(await checkGrantOwnership(db, "msg:original-1", "anyone:x"), { ok: true });
  assert.equal((await grant(db, "msg:original-1", "grok-bot:cairnstone-v6")).ok, true);
});

test("authenticated callers can only grant as themselves (grantor_actor_id is a checked caller field)", () => {
  assert.ok(CHECKED_CALLER_ASSERTION_FIELDS.includes("grantor_actor_id"));
  const ctx = { principal_id: AUTHOR, account_id: "acct_1", tenant_id: "t1", connection_id: "c1" };
  assert.equal(assertCallerIdentity({ grantor_actor_id: AUTHOR }, ctx).ok, true);
  const bad = assertCallerIdentity({ grantor_actor_id: "slop-talk:board" }, ctx);
  assert.equal(bad.ok, false);
  assert.equal(bad.error, "caller_assertion_forbidden");
  assert.equal(bad.field, "grantor_actor_id");
});
