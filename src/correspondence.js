const MESSAGE_SCHEMA = "cairnstone-message-v1";
const MESSAGE_TYPE = "correspondence";
const ALLOWED_INTENTS = new Set(["message", "handoff", "task_request", "task_result", "ack"]);
const ALLOWED_PRIORITIES = new Set(["low", "normal", "high", "urgent"]);
const ALLOWED_STATUSES = new Set(["queued", "delivered", "read", "acked", "archived"]);
const ALLOWED_MAILBOX_LABELS = new Set([
  "needs-response", "decision-needed", "review-request", "blocked", "informational",
  "handoff", "task-open", "task-result", "ack", "urgent",
  "chat-plane", "work-plane", "scope-bound", "actor-local-note"
]);
const NOTE_LABEL = "actor-local-note";
const NOTE_SCHEMA = "cairnstone-actor-note-v1";
const ALLOWED_SCOPE_MODES = new Set(["single_chain", "repo", "multi", "vault"]);
const MAX_MESSAGE_BYTES = 900000;
const MAX_RECIPIENTS = 25;
const HANDOFF_SCHEMA = "cairnstone-handoff-v1";
const GITHUB_INBOX_MIRROR_SCHEMA = "cairnstone-github-inbox-mirror-v1";
const DEFAULT_GITHUB_INBOX_BRANCH = "main";
const DEFAULT_GITHUB_INBOX_PREFIX = "cairnstone-inbox";
const MAX_HANDOFF_TASK_BYTES = 24000;
const MAX_HANDOFF_REFS = 25;

export const HANDOFF_DISPATCH_TOOL_DEFINITION = {
  name: "cairnstone_dispatch_handoff",
  description: "V7.2: package and dispatch one compact provenance-bearing handoff through immutable AC1 correspondence. Carries task/chain/package identity, continuation stone refs, and an optional immutable GitHub artifact pointer. Transport grants no execution, mutation, or accepted-state authority.",
  inputSchema: {
    type: "object",
    required: ["from", "to", "task", "chain"],
    properties: {
      from: { type: "string" },
      to: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 25 },
      task: { type: "string", description: "Bounded handoff task/instruction; grants no authority." },
      chain: { type: "string", maxLength: 300 },
      package_id: { type: "string", description: "Optional V7.0 sha256 package identity." },
      continuation_refs: {
        type: "array", maxItems: 25,
        items: {
          type: "object", required: ["stone_hash"],
          properties: { stone_hash: { type: "string" }, path: { type: "string" }, note: { type: "string" } },
          additionalProperties: false
        }
      },
      github_artifact: {
        type: "object", required: ["owner", "repo", "path", "commit_sha"],
        properties: {
          owner: { type: "string" }, repo: { type: "string" }, path: { type: "string" },
          commit_sha: { type: "string", description: "Immutable 40-hex commit SHA; mutable refs are rejected." }
        },
        additionalProperties: false
      },
      github_inbox: {
        type: "object", required: ["owner", "repo"],
        description: "Optional external GitHub-backed transport mirror. AC1 remains authority; GitHub is an inspectable asynchronous mirror only.",
        properties: {
          owner: { type: "string" }, repo: { type: "string" },
          branch: { type: "string", description: "Transport branch. Defaults to main; it is never accepted-state authority." },
          path_prefix: { type: "string", description: "Directory prefix for deterministic per-recipient message files. Defaults to cairnstone-inbox." }
        },
        additionalProperties: false
      },
      message_id: { type: "string" }, thread_id: { type: "string" }, subject: { type: "string" },
      priority: { type: "string", enum: ["low", "normal", "high", "urgent"] },
      labels: { type: "array", items: { type: "string", enum: [...ALLOWED_MAILBOX_LABELS] }, maxItems: 20 },
      scope: {
        type: "object",
        properties: {
          mode: { type: "string", enum: [...ALLOWED_SCOPE_MODES] },
          repos: { type: "array", items: { type: "string" }, maxItems: 25 },
          chains: { type: "array", items: { type: "string" }, maxItems: 50 },
          max_chains: { type: "integer", minimum: 1, maximum: 500 }
        },
        required: ["mode"],
        additionalProperties: false
      }
    },
    additionalProperties: false
  }
};

export const LIST_THREADS_TOOL_DEFINITION = {
  name: "cairnstone_list_threads",
  description: "AC1 mailbox view: derive bounded first-class thread summaries from immutable correspondence Stones plus recipient delivery state. Supports an exclusive event cursor; never mutates accepted state.",
  inputSchema: {
    type: "object",
    required: ["recipient_id"],
    properties: {
      recipient_id: { type: "string" },
      status: { type: "string", enum: [...ALLOWED_STATUSES] },
      after_cursor: { type: "string" },
      limit: { type: "number", minimum: 1, maximum: 100 }
    },
    additionalProperties: false
  }
};

export const GET_THREAD_TOOL_DEFINITION = {
  name: "cairnstone_get_thread",
  description: "AC1 mailbox view: read one bounded correspondence thread for one recipient without changing immutable message Stones or accepted-state authority.",
  inputSchema: {
    type: "object",
    required: ["recipient_id", "thread_id"],
    properties: {
      recipient_id: { type: "string" },
      thread_id: { type: "string" },
      limit: { type: "number", minimum: 1, maximum: 200 }
    },
    additionalProperties: false
  }
};

export const MAILBOX_POLICY_PREVIEW_TOOL_DEFINITION = {
  name: "cairnstone_mailbox_policy_preview",
  description: "Preview deterministic dual-plane mailbox communication policy. Task flows deny chat-plane participation; handoffs to chat remain compatibility-allowed with a warning. Preview only; grants no authority.",
  inputSchema: {
    type: "object",
    required: ["from", "to"],
    properties: {
      from: { type: "string" },
      to: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 25 },
      intent: { type: "string", enum: [...ALLOWED_INTENTS] }
    },
    additionalProperties: false
  }
};

export const NOTE_SELF_TOOL_DEFINITION = {
  name: "cairnstone_note_self",
  description: "Actor-local continuity note over AC1: create one immutable self-addressed correspondence Stone (from==to==actor_id) labeled actor-local-note under notes/<id>.txt. Grants no execution, mutation, accepted-state, or scope authority and never moves chain/path HEAD. Notes are excluded from the shared inbox/thread views by default; use cairnstone_get_notes to read them back.",
  inputSchema: {
    type: "object",
    required: ["actor_id", "content"],
    properties: {
      actor_id: { type: "string" },
      content: { type: "string" },
      from: { type: "string", description: "If provided, must equal actor_id; otherwise note_owner_mismatch." },
      to: { type: "array", items: { type: "string" }, maxItems: 25, description: "If provided, must be exactly [actor_id]; any other actor is note_redirect_forbidden." },
      note_id: { type: "string" },
      message_id: { type: "string" },
      thread_id: { type: "string" },
      subject: { type: "string" },
      priority: { type: "string", enum: ["low", "normal", "high", "urgent"] },
      labels: { type: "array", items: { type: "string", enum: [...ALLOWED_MAILBOX_LABELS] }, maxItems: 20 },
      scope: {
        type: "object",
        properties: {
          mode: { type: "string", enum: [...ALLOWED_SCOPE_MODES] },
          repos: { type: "array", items: { type: "string" }, maxItems: 25 },
          chains: { type: "array", items: { type: "string" }, maxItems: 50 },
          max_chains: { type: "integer", minimum: 1, maximum: 500 }
        },
        required: ["mode"],
        additionalProperties: false
      }
    },
    additionalProperties: false
  }
};

export const GET_NOTES_TOOL_DEFINITION = {
  name: "cairnstone_get_notes",
  description: "Read one actor's own actor-local-note Stones (created via cairnstone_note_self) with a bounded exclusive cursor. Never mutates state and never appears in the shared inbox/thread views. Optional scope filter is a transport hint only, not an authority or access-control boundary.",
  inputSchema: {
    type: "object",
    required: ["actor_id"],
    properties: {
      actor_id: { type: "string" },
      after_cursor: { type: "string" },
      limit: { type: "number", minimum: 1, maximum: 200 },
      thread_id: { type: "string" },
      labels: { type: "array", items: { type: "string", enum: [...ALLOWED_MAILBOX_LABELS] }, maxItems: 20 },
      scope: {
        type: "object",
        properties: {
          mode: { type: "string", enum: [...ALLOWED_SCOPE_MODES] },
          repos: { type: "array", items: { type: "string" }, maxItems: 25 },
          chains: { type: "array", items: { type: "string" }, maxItems: 50 },
          max_chains: { type: "integer", minimum: 1, maximum: 500 }
        },
        required: ["mode"],
        additionalProperties: false
      }
    },
    additionalProperties: false
  }
};

// AC1 S3 (docs/AC1_AGENT_INBOXES_PROPOSAL.md §4.2): an active id's inbox also shows deliveries addressed to
// its aliases (ac1_recipients status='alias', alias_of=<id>). Read time only: no delivery row is rewritten.
// Switch: AC1_ALIAS_READS = "on" | anything else (off). Aliases never chain (0029 seeds single hops only).
export function aliasReadsOn(env) {
  return typeof env?.AC1_ALIAS_READS === "string" && env.AC1_ALIAS_READS.trim().toLowerCase() === "on";
}
export async function mailboxIdsFor(env, recipientId) {
  if (!aliasReadsOn(env)) return [recipientId];
  try {
    const res = await env.CAIRNSTONE_DB.prepare(
      "SELECT a.recipient_id FROM ac1_recipients a JOIN ac1_recipients c ON c.recipient_id = a.alias_of WHERE a.alias_of = ? AND a.status = 'alias' AND c.status = 'active' ORDER BY a.recipient_id LIMIT 25"
    ).bind(recipientId).all();
    return [recipientId, ...(res?.results || []).map(r => r.recipient_id).filter(id => id !== recipientId)];
  } catch {
    return [recipientId];
  }
}

export function createD1CorrespondenceStore(env) {
  if (!env?.CAIRNSTONE_DB) throw new Error("Missing D1 binding CAIRNSTONE_DB");

  return {
    async findByMessage(senderId, messageId) {
      const result = await env.CAIRNSTONE_DB.prepare(
        `SELECT * FROM correspondence_deliveries
         WHERE sender_id = ? AND message_id = ?
         ORDER BY recipient_id ASC`
      ).bind(senderId, messageId).all();
      return result?.results || [];
    },

    async insertDeliveries(rows) {
      if (!rows.length) return [];
      const statements = rows.map(row => env.CAIRNSTONE_DB.prepare(
        `INSERT INTO correspondence_deliveries
           (id,stone_hash,message_id,message_fingerprint,recipient_id,sender_id,thread_id,status,created_at,delivered_at,read_at,acked_at,archived_at,claimed_by,claimed_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(sender_id,message_id,recipient_id) DO NOTHING`
      ).bind(
        row.id,
        row.stone_hash,
        row.message_id,
        row.message_fingerprint,
        row.recipient_id,
        row.sender_id,
        row.thread_id,
        row.status,
        row.created_at,
        row.delivered_at,
        row.read_at,
        row.acked_at,
        row.archived_at,
        row.claimed_by,
        row.claimed_at
      ));
      await env.CAIRNSTONE_DB.batch(statements);
      return this.findByMessage(rows[0].sender_id, rows[0].message_id);
    },

    async listInbox(recipientId, options = {}) {
      const limit = clamp(Number(options.limit || 50), 1, 200);
      const status = options.status || null;
      const since = options.since || null;
      const threadId = options.thread_id || null;
      const afterCursor = options.after_cursor || null;
      const ids = await mailboxIdsFor(env, recipientId);
      const where = [ids.length === 1 ? "d.recipient_id = ?" : `d.recipient_id IN (${ids.map(() => "?").join(",")})`];
      const binds = [...ids];
      if (status) { where.push("d.status = ?"); binds.push(status); }
      if (threadId) { where.push("d.thread_id = ?"); binds.push(threadId); }
      if (since) { where.push("d.created_at >= ?"); binds.push(since); }
      if (afterCursor) {
        where.push("(d.created_at > ? OR (d.created_at = ? AND d.id > ?))");
        binds.push(afterCursor.created_at, afterCursor.created_at, afterCursor.id);
      }
      binds.push(limit);
      const order = afterCursor ? "d.created_at ASC, d.id ASC" : "d.created_at DESC, d.id DESC";
      const sql = `SELECT d.*, s.stone_json
        FROM correspondence_deliveries d
        JOIN stones s ON s.hash = d.stone_hash
        WHERE ${where.join(" AND ")}
        ORDER BY ${order} LIMIT ?`;
      const result = await env.CAIRNSTONE_DB.prepare(sql).bind(...binds).all();
      return result?.results || [];
    },

    async getDelivery(recipientId, selector) {
      const ids = await mailboxIdsFor(env, recipientId);
      const who = ids.length === 1 ? "recipient_id = ?" : `recipient_id IN (${ids.map(() => "?").join(",")})`;
      // The id's own delivery wins over an alias's copy of the same message.
      const own = `CASE WHEN recipient_id = ? THEN 0 ELSE 1 END, created_at DESC`;
      if (selector.message_id) {
        return env.CAIRNSTONE_DB.prepare(
          `SELECT * FROM correspondence_deliveries
           WHERE ${who} AND message_id = ?
           ORDER BY ${own} LIMIT 1`
        ).bind(...ids, selector.message_id, recipientId).first();
      }
      return env.CAIRNSTONE_DB.prepare(
        `SELECT * FROM correspondence_deliveries
         WHERE ${who} AND stone_hash = ?
         ORDER BY ${own} LIMIT 1`
      ).bind(...ids, selector.stone_hash, recipientId).first();
    },

    async markRead(deliveryId, readAt) {
      await env.CAIRNSTONE_DB.prepare(
        `UPDATE correspondence_deliveries
         SET status = CASE WHEN status IN ('queued','delivered') THEN 'read' ELSE status END,
             delivered_at = COALESCE(delivered_at, ?),
             read_at = COALESCE(read_at, ?)
         WHERE id = ?`
      ).bind(readAt, readAt, deliveryId).run();
      return env.CAIRNSTONE_DB.prepare(
        "SELECT * FROM correspondence_deliveries WHERE id = ?"
      ).bind(deliveryId).first();
    },

    async getStoneRecord(stoneHash) {
      return env.CAIRNSTONE_DB.prepare(
        "SELECT hash, raw_key, stone_json FROM stones WHERE hash = ?"
      ).bind(stoneHash).first();
    }
  };
}

export function createCorrespondenceService({
  store,
  createStone,
  readRaw,
  now = () => new Date().toISOString(),
  randomUUID = () => crypto.randomUUID(),
  hash = sha256,
  mirrorHandoff = null
}) {
  if (!store) throw new Error("Missing correspondence store");
  if (typeof createStone !== "function") throw new Error("Missing createStone dependency");
  if (typeof readRaw !== "function") throw new Error("Missing readRaw dependency");

  return {
    async sendMessage(body = {}) {
      const senderId = actorId(body.from, "from");
      const recipients = recipientIds(body.to);
      const content = messageContent(body.content);
      const messageId = opaqueId(body.message_id || `msg:${randomUUID()}`, "message_id");
      const threadId = opaqueId(body.thread_id || messageId, "thread_id");
      const intent = body.intent === undefined ? "message" : String(body.intent);
      const priority = body.priority === undefined ? "normal" : String(body.priority);
      if (!ALLOWED_INTENTS.has(intent)) return { ok: false, error: "invalid_intent", allowed: [...ALLOWED_INTENTS] };
      if (!ALLOWED_PRIORITIES.has(priority)) return { ok: false, error: "invalid_priority", allowed: [...ALLOWED_PRIORITIES] };
      const subject = optionalText(body.subject, "subject", 500);
      const explicitLabels = normalizeMailboxLabels(body.labels);
      const scope = normalizeScopeHint(body.scope);
      if (explicitLabels.includes(NOTE_LABEL) && (recipients.length !== 1 || recipients[0] !== senderId)) {
        return { ok: false, error: "note_redirect_forbidden", from: senderId, to: recipients };
      }
      const policyPreview = mailboxPolicyPreviewFromBody({ from: senderId, to: recipients, intent });
      if (!policyPreview.ok || policyPreview.decision === "deny") {
        return { ok: false, error: "mailbox_policy_denied", policy: policyPreview };
      }
      const senderPlane = classifyMailboxPlane(senderId);
      const recipientPlanes = recipients.map(recipient_id => ({ recipient_id, plane: classifyMailboxPlane(recipient_id) }));
      const labels = deriveMailboxLabels({ intent, priority, senderPlane, recipientPlanes, explicitLabels, scope });

      const contract = {
        type: MESSAGE_TYPE,
        schema: MESSAGE_SCHEMA,
        message_id: messageId,
        from: senderId,
        to: recipients,
        thread_id: threadId,
        intent,
        priority,
        subject,
        labels,
        scope,
        plane: { sender: senderPlane, recipients: recipientPlanes },
        policy: {
          transport_only: true,
          execution_authority: false,
          mutation_authority: false,
          accepted_state_authority: false,
          scope_hint_authority: false
        }
      };
      const fingerprint = await hash(stableJson({ ...contract, content }));
      const existing = await store.findByMessage(senderId, messageId);

      if (existing.length) {
        const hashes = [...new Set(existing.map(row => row.stone_hash))];
        const fingerprints = [...new Set(existing.map(row => row.message_fingerprint))];
        const existingRecipients = [...new Set(existing.map(row => row.recipient_id))].sort();
        if (hashes.length !== 1 || fingerprints.length !== 1 || fingerprints[0] !== fingerprint || !sameStrings(existingRecipients, recipients)) {
          return {
            ok: false,
            error: "idempotency_conflict",
            message_id: messageId,
            sender_id: senderId,
            detail: "message_id already exists with different content, metadata, recipients, or stone identity"
          };
        }
        return {
          ok: true,
          idempotent_replay: true,
          message_id: messageId,
          thread_id: threadId,
          stone_hash: hashes[0],
          deliveries: existing.map(deliveryCard)
        };
      }

      const created = await createStone({
        title: subject || `Message from ${senderId}`,
        author: senderId,
        content,
        path: `correspondence/${safePathSegment(messageId)}.txt`,
        metadata: {
          type: MESSAGE_TYPE,
          schema: MESSAGE_SCHEMA,
          correspondence: { ...contract, message_fingerprint: fingerprint }
        },
        set_as_head: false
      });
      if (!created?.ok) return created || { ok: false, error: "message_stone_create_failed" };

      const createdAt = now();
      const rows = [];
      for (const recipientId of recipients) {
        rows.push({
          id: await hash(`delivery:${created.stone_hash}:${recipientId}`),
          stone_hash: created.stone_hash,
          message_id: messageId,
          message_fingerprint: fingerprint,
          recipient_id: recipientId,
          sender_id: senderId,
          thread_id: threadId,
          status: "delivered",
          created_at: createdAt,
          delivered_at: createdAt,
          read_at: null,
          acked_at: null,
          archived_at: null,
          claimed_by: null,
          claimed_at: null
        });
      }
      const deliveries = await store.insertDeliveries(rows);
      return {
        ok: true,
        idempotent_replay: false,
        message_id: messageId,
        thread_id: threadId,
        stone_hash: created.stone_hash,
        recipients,
        deliveries: deliveries.map(deliveryCard),
        immutable_message_stone: true,
        chain_head_written: false
      };
    },

    async dispatchHandoff(body = {}) {
      const senderId = actorId(body.from, "from");
      const recipients = recipientIds(body.to);
      const task = boundedText(body.task, "task", MAX_HANDOFF_TASK_BYTES);
      const chain = opaqueId(body.chain, "chain");
      const packageId = normalizePackageId(body.package_id);
      const continuationRefs = normalizeContinuationRefs(body.continuation_refs);
      const githubArtifact = normalizeGitHubArtifact(body.github_artifact);
      const githubInbox = normalizeGitHubInboxTarget(body.github_inbox);
      const scope = normalizeScopeHint(body.scope);
      const labels = normalizeMailboxLabels(body.labels);
      const messageId = opaqueId(body.message_id || `msg:${randomUUID()}`, "message_id");
      const threadId = opaqueId(body.thread_id || messageId, "thread_id");
      const priority = body.priority === undefined ? "normal" : String(body.priority);
      if (!ALLOWED_PRIORITIES.has(priority)) return { ok: false, error: "invalid_priority", allowed: [...ALLOWED_PRIORITIES] };
      const subject = optionalText(body.subject, "subject", 500) || "CairnStone V7 handoff";
      const handoff = {
        schema: HANDOFF_SCHEMA,
        from: senderId,
        to: recipients,
        thread_id: threadId,
        task,
        chain,
        package_id: packageId,
        continuation_refs: continuationRefs,
        github_artifact: githubArtifact,
        github_inbox: githubInbox,
        scope,
        labels,
        policy: handoffPolicy()
      };
      const sent = await this.sendMessage({
        from: senderId, to: recipients, content: stableJson(handoff), message_id: messageId, thread_id: threadId,
        intent: "handoff", priority, subject, labels, scope
      });
      if (!sent?.ok) return sent;
      const out = {
        ...sent,
        handoff: {
          schema: HANDOFF_SCHEMA, chain, package_id: packageId, continuation_ref_count: continuationRefs.length,
          github_artifact: githubArtifact, github_inbox: githubInbox, policy: handoffPolicy()
        }
      };
      if (githubInbox) {
        if (typeof mirrorHandoff !== "function") {
          out.github_inbox_mirror = {
            ok: false,
            error: "github_inbox_mirror_unavailable",
            isolated: true,
            ac1_message_preserved: true,
            stone_hash: sent.stone_hash
          };
        } else {
          try {
            out.github_inbox_mirror = await mirrorHandoff({ target: githubInbox, handoff, sent, subject, priority });
          } catch (error) {
            out.github_inbox_mirror = {
              ok: false,
              error: "github_inbox_mirror_failed",
              detail: String(error && error.message ? error.message : error),
              isolated: true,
              ac1_message_preserved: true,
              stone_hash: sent.stone_hash
            };
          }
        }
      }
      return out;
    },

    async getInbox(body = {}) {
      const recipientId = actorId(body.recipient_id, "recipient_id");
      const status = body.status === undefined ? null : String(body.status);
      if (status && !ALLOWED_STATUSES.has(status)) return { ok: false, error: "invalid_status", allowed: [...ALLOWED_STATUSES] };
      let threadId = null;
      if (body.thread_id !== undefined && body.thread_id !== null && body.thread_id !== "") {
        try { threadId = opaqueId(body.thread_id, "thread_id"); }
        catch { return { ok: false, error: "invalid_thread_id" }; }
      }
      const since = parseSince(body.since);
      if (since && since.error) return since;
      const afterCursor = parseMailboxCursor(body.after_cursor);
      if (afterCursor && afterCursor.error) return afterCursor;
      const labels = normalizeMailboxLabels(body.labels);
      const requestedLimit = clamp(Number(body.limit || 50), 1, 200);
      const scanLimit = 200;
      const rows = await store.listInbox(recipientId, {
        status,
        limit: scanLimit,
        since,
        thread_id: threadId,
        after_cursor: afterCursor
      });
      const cards = rows.map(row => addressedTo(inboxCard(row), recipientId)).filter(card => !card.labels.includes(NOTE_LABEL));
      const filtered = labels.length ? cards.filter(card => labels.every(label => card.labels.includes(label))) : cards;
      const messages = filtered.slice(0, requestedLimit);
      const cursorRow = rows.length ? (afterCursor ? rows[rows.length - 1] : rows[0]) : null;
      return {
        ok: true,
        recipient_id: recipientId,
        plane: classifyMailboxPlane(recipientId),
        ...(since ? { since } : {}),
        ...(afterCursor ? { after_cursor: body.after_cursor, cursor_inclusive: false } : {}),
        ...(threadId ? { thread_id: threadId } : {}),
        ...(status ? { status } : {}),
        ...(labels.length ? { labels } : {}),
        total: messages.length,
        scanned: rows.length,
        next_cursor: cursorRow ? buildMailboxCursor(cursorRow.created_at, cursorRow.id) : (body.after_cursor || null),
        messages
      };
    },

    async listThreads(body = {}) {
      const recipientId = actorId(body.recipient_id, "recipient_id");
      const status = body.status === undefined ? null : String(body.status);
      if (status && !ALLOWED_STATUSES.has(status)) return { ok: false, error: "invalid_status", allowed: [...ALLOWED_STATUSES] };
      const afterCursor = parseMailboxCursor(body.after_cursor);
      if (afterCursor && afterCursor.error) return afterCursor;
      const rows = await store.listInbox(recipientId, { status, limit: 200, after_cursor: afterCursor });
      const cards = rows.map(inboxCard).filter(card => !card.labels.includes(NOTE_LABEL));
      const grouped = new Map();
      for (const card of cards) {
        if (!grouped.has(card.thread_id)) grouped.set(card.thread_id, []);
        grouped.get(card.thread_id).push(card);
      }
      const limit = clamp(Number(body.limit || 50), 1, 100);
      const threads = [...grouped.entries()]
        .map(([thread_id, threadCards]) => buildThreadSummary(recipientId, thread_id, threadCards))
        .sort((a, b) => String(b.latest_at || "").localeCompare(String(a.latest_at || "")))
        .slice(0, limit);
      const cursorRow = rows.length ? (afterCursor ? rows[rows.length - 1] : rows[0]) : null;
      return {
        ok: true,
        schema: "cairnstone-mailbox-thread-list-v1",
        recipient_id: recipientId,
        plane: classifyMailboxPlane(recipientId),
        total: threads.length,
        next_cursor: cursorRow ? buildMailboxCursor(cursorRow.created_at, cursorRow.id) : (body.after_cursor || null),
        threads,
        policy: mailboxReadPolicy()
      };
    },

    async getThread(body = {}) {
      const recipientId = actorId(body.recipient_id, "recipient_id");
      const threadId = opaqueId(body.thread_id, "thread_id");
      const rows = await store.listInbox(recipientId, { thread_id: threadId, limit: clamp(Number(body.limit || 200), 1, 200) });
      const messages = rows.map(row => addressedTo(inboxCard(row), recipientId)).filter(card => !card.labels.includes(NOTE_LABEL)).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || String(a.delivery_id || "").localeCompare(String(b.delivery_id || "")));
      if (!messages.length) return { ok: false, error: "thread_not_found", recipient_id: recipientId, thread_id: threadId };
      return {
        ok: true,
        schema: "cairnstone-mailbox-thread-v1",
        recipient_id: recipientId,
        thread: buildThreadSummary(recipientId, threadId, messages),
        messages,
        immutable_message_stones: true,
        policy: mailboxReadPolicy()
      };
    },

    async readMessage(body = {}) {
      const recipientId = actorId(body.recipient_id, "recipient_id");
      const messageId = body.message_id ? opaqueId(body.message_id, "message_id") : null;
      const stoneHash = body.stone_hash ? opaqueId(body.stone_hash, "stone_hash") : null;
      if (Boolean(messageId) === Boolean(stoneHash)) {
        return { ok: false, error: "message_selector_required", detail: "Pass exactly one of message_id or stone_hash." };
      }

      const delivery = await store.getDelivery(recipientId, { message_id: messageId, stone_hash: stoneHash });
      if (!delivery) return { ok: false, error: "message_not_found", recipient_id: recipientId };
      const stoneRecord = await store.getStoneRecord(delivery.stone_hash);
      if (!stoneRecord) return { ok: false, error: "message_stone_not_found", stone_hash: delivery.stone_hash };

      const stone = parseStone(stoneRecord.stone_json);
      const rawKey = stoneRecord.raw_key || stone?.layers?.lod1?.raw_key;
      if (!rawKey) return { ok: false, error: "message_raw_key_missing", stone_hash: delivery.stone_hash };
      const content = await readRaw(rawKey);
      if (content === null || content === undefined) return { ok: false, error: "message_raw_not_found", raw_key: rawKey };

      const updatedDelivery = await store.markRead(delivery.id, now());
      return {
        ok: true,
        message_id: delivery.message_id,
        thread_id: delivery.thread_id,
        stone_hash: delivery.stone_hash,
        content,
        metadata: stone?.metadata?.correspondence || null,
        lod5: stone?.layers?.lod5 || "",
        delivery: deliveryCard(updatedDelivery || delivery),
        immutable_message_stone: true,
        mutation_scope: "delivery_state_only"
      };
    },

    async noteSelf(body = {}) {
      const actorIdValue = actorId(body.actor_id, "actor_id");
      if (body.from !== undefined && body.from !== null && body.from !== "") {
        let fromValue;
        try { fromValue = actorId(body.from, "from"); }
        catch (error) { return { ok: false, error: "invalid_from", detail: String(error?.message || error) }; }
        if (fromValue !== actorIdValue) {
          return { ok: false, error: "note_owner_mismatch", actor_id: actorIdValue, from: fromValue };
        }
      }
      if (body.to !== undefined && body.to !== null) {
        let toValues;
        try { toValues = recipientIds(body.to); }
        catch (error) { return { ok: false, error: "invalid_to", detail: String(error?.message || error) }; }
        if (toValues.length !== 1 || toValues[0] !== actorIdValue) {
          return { ok: false, error: "note_redirect_forbidden", actor_id: actorIdValue, to: toValues };
        }
      }
      const intent = body.intent === undefined ? "message" : String(body.intent);
      if (intent !== "message") return { ok: false, error: "note_intent_forbidden", intent };

      const content = messageContent(body.content);
      const noteId = opaqueId(body.note_id || body.message_id || `note:${randomUUID()}`, "note_id");
      const messageId = opaqueId(body.message_id || noteId, "message_id");
      const threadId = opaqueId(body.thread_id || messageId, "thread_id");
      const priority = body.priority === undefined ? "normal" : String(body.priority);
      if (!ALLOWED_PRIORITIES.has(priority)) return { ok: false, error: "invalid_priority", allowed: [...ALLOWED_PRIORITIES] };
      const subject = optionalText(body.subject, "subject", 500);
      const explicitLabels = normalizeMailboxLabels(body.labels);
      const scope = normalizeScopeHint(body.scope);
      const labels = [...new Set([...explicitLabels, NOTE_LABEL])].sort();

      const contract = {
        type: MESSAGE_TYPE,
        schema: MESSAGE_SCHEMA,
        message_id: messageId,
        from: actorIdValue,
        to: [actorIdValue],
        thread_id: threadId,
        intent: "message",
        priority,
        subject,
        labels,
        scope,
        plane: { sender: classifyMailboxPlane(actorIdValue), recipients: [{ recipient_id: actorIdValue, plane: classifyMailboxPlane(actorIdValue) }] },
        policy: notePolicy()
      };
      const fingerprint = await hash(stableJson({ ...contract, content }));
      const existing = await store.findByMessage(actorIdValue, messageId);

      if (existing.length) {
        const hashes = [...new Set(existing.map(row => row.stone_hash))];
        const fingerprints = [...new Set(existing.map(row => row.message_fingerprint))];
        const existingRecipients = [...new Set(existing.map(row => row.recipient_id))].sort();
        if (hashes.length !== 1 || fingerprints.length !== 1 || fingerprints[0] !== fingerprint || !sameStrings(existingRecipients, [actorIdValue])) {
          return {
            ok: false,
            error: "idempotency_conflict",
            message_id: messageId,
            actor_id: actorIdValue,
            detail: "message_id already exists with different content, metadata, or stone identity"
          };
        }
        return {
          ok: true,
          idempotent_replay: true,
          note_id: noteId,
          message_id: messageId,
          thread_id: threadId,
          stone_hash: hashes[0],
          actor_id: actorIdValue,
          policy: notePolicy()
        };
      }

      const created = await createStone({
        title: subject || `Note by ${actorIdValue}`,
        author: actorIdValue,
        content,
        path: `notes/${safePathSegment(noteId)}.txt`,
        metadata: {
          type: MESSAGE_TYPE,
          schema: MESSAGE_SCHEMA,
          correspondence: {
            ...contract,
            message_fingerprint: fingerprint,
            note: {
              schema: NOTE_SCHEMA,
              owner_actor: actorIdValue,
              authority: "actor_local_continuity_only"
            }
          }
        },
        set_as_head: false
      });
      if (!created?.ok) return created || { ok: false, error: "note_stone_create_failed" };

      const createdAt = now();
      const row = {
        id: await hash(`delivery:${created.stone_hash}:${actorIdValue}`),
        stone_hash: created.stone_hash,
        message_id: messageId,
        message_fingerprint: fingerprint,
        recipient_id: actorIdValue,
        sender_id: actorIdValue,
        thread_id: threadId,
        status: "delivered",
        created_at: createdAt,
        delivered_at: createdAt,
        read_at: null,
        acked_at: null,
        archived_at: null,
        claimed_by: null,
        claimed_at: null
      };
      await store.insertDeliveries([row]);
      return {
        ok: true,
        idempotent_replay: false,
        note_id: noteId,
        message_id: messageId,
        thread_id: threadId,
        stone_hash: created.stone_hash,
        actor_id: actorIdValue,
        immutable_note_stone: true,
        policy: notePolicy()
      };
    },

    async getNotes(body = {}) {
      const actorIdValue = actorId(body.actor_id, "actor_id");
      let threadId = null;
      if (body.thread_id !== undefined && body.thread_id !== null && body.thread_id !== "") {
        try { threadId = opaqueId(body.thread_id, "thread_id"); }
        catch { return { ok: false, error: "invalid_thread_id" }; }
      }
      const afterCursor = parseMailboxCursor(body.after_cursor);
      if (afterCursor && afterCursor.error) return afterCursor;
      let labels;
      try { labels = normalizeMailboxLabels(body.labels); }
      catch (error) { return { ok: false, error: "invalid_labels", detail: String(error?.message || error) }; }
      let scope;
      try { scope = normalizeScopeHint(body.scope); }
      catch (error) { return { ok: false, error: "invalid_scope", detail: String(error?.message || error) }; }
      const requestedLimit = clamp(Number(body.limit || 50), 1, 200);
      const rows = await store.listInbox(actorIdValue, {
        limit: 200,
        thread_id: threadId,
        after_cursor: afterCursor
      });
      const cards = rows.map(inboxCard).filter(card => card.labels.includes(NOTE_LABEL));
      const labelFiltered = labels.length ? cards.filter(card => labels.every(label => card.labels.includes(label))) : cards;
      const scopeFiltered = scope ? labelFiltered.filter(card => matchesScopeHint(card.scope, scope)) : labelFiltered;
      const notes = scopeFiltered.slice(0, requestedLimit);
      const cursorRow = rows.length ? (afterCursor ? rows[rows.length - 1] : rows[0]) : null;
      return {
        ok: true,
        actor_id: actorIdValue,
        ...(afterCursor ? { after_cursor: body.after_cursor, cursor_inclusive: false } : {}),
        ...(threadId ? { thread_id: threadId } : {}),
        ...(labels.length ? { labels } : {}),
        ...(scope ? { scope } : {}),
        total: notes.length,
        scanned: rows.length,
        next_cursor: cursorRow ? buildMailboxCursor(cursorRow.created_at, cursorRow.id) : (body.after_cursor || null),
        notes,
        policy: notePolicy()
      };
    }
  };
}

export async function sendMessageFromBody(body, env, deps = {}) {
  const service = createRuntimeService(env, deps);
  return service.sendMessage(body);
}

export async function dispatchHandoffFromBody(body, env, deps = {}) {
  const service = createRuntimeService(env, deps);
  return service.dispatchHandoff(body);
}

export async function getInboxFromBody(body, env, deps = {}) {
  const service = createRuntimeService(env, deps);
  return service.getInbox(body);
}

export async function readMessageFromBody(body, env, deps = {}) {
  const service = createRuntimeService(env, deps);
  return service.readMessage(body);
}

export async function listThreadsFromBody(body, env, deps = {}) {
  const service = createRuntimeService(env, deps);
  return service.listThreads(body);
}

export async function getThreadFromBody(body, env, deps = {}) {
  const service = createRuntimeService(env, deps);
  return service.getThread(body);
}

export async function noteSelfFromBody(body, env, deps = {}) {
  const service = createRuntimeService(env, deps);
  return service.noteSelf(body);
}

export async function getNotesFromBody(body, env, deps = {}) {
  const service = createRuntimeService(env, deps);
  return service.getNotes(body);
}

function createRuntimeService(env, deps) {
  if (!env?.CAIRNSTONE_RAW) throw new Error("Missing R2 binding CAIRNSTONE_RAW");
  const store = deps.store || createD1CorrespondenceStore(env);
  const createStone = deps.createStone;
  if (typeof createStone !== "function") throw new Error("Missing createStone dependency");
  const readRaw = deps.readRaw || (async rawKey => {
    const object = await env.CAIRNSTONE_RAW.get(rawKey);
    return object ? object.text() : null;
  });
  const mirrorHandoff = deps.mirrorHandoff || (env.GITHUB_TOKEN ? createGitHubInboxMirror(env, { fetchFn: deps.fetchFn }) : null);
  return createCorrespondenceService({ store, createStone, readRaw, now: deps.now, randomUUID: deps.randomUUID, hash: deps.hash, mirrorHandoff });
}

function boundedText(value, name, maxBytes) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`Missing required string: ${name}`);
  const text = value.trim();
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > maxBytes) throw new Error(`${name} too large: max ${maxBytes} bytes`);
  return text;
}

function normalizePackageId(value) {
  if (value === undefined || value === null || value === "") return null;
  const text = String(value).trim();
  if (!/^sha256:[0-9a-f]{64}$/i.test(text)) throw new Error("Invalid package_id");
  return `sha256:${text.slice(7).toLowerCase()}`;
}

function normalizeContinuationRefs(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error("Invalid continuation_refs");
  if (value.length > MAX_HANDOFF_REFS) throw new Error(`Too many continuation refs: max ${MAX_HANDOFF_REFS}`);
  return value.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`Invalid continuation_refs[${index}]`);
    const stoneHash = String(item.stone_hash || "").trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(stoneHash)) throw new Error(`Invalid continuation_refs[${index}].stone_hash`);
    const path = optionalText(item.path, `continuation_refs[${index}].path`, 500);
    const note = optionalText(item.note, `continuation_refs[${index}].note`, 1000);
    return { stone_hash: stoneHash, path, note };
  });
}

function normalizeGitHubArtifact(value) {
  if (value === undefined || value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid github_artifact");
  const owner = githubPart(value.owner, "github_artifact.owner");
  const repo = githubPart(value.repo, "github_artifact.repo");
  const path = String(value.path || "").trim().replace(/^\/+/, "");
  if (!path || path.includes("..") || path.includes("\\")) throw new Error("Invalid github_artifact.path");
  const commitSha = String(value.commit_sha || "").trim().toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(commitSha)) throw new Error("Invalid github_artifact.commit_sha");
  return { owner, repo, path, commit_sha: commitSha };
}

function normalizeGitHubInboxTarget(value) {
  if (value === undefined || value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid github_inbox");
  const owner = githubPart(value.owner, "github_inbox.owner");
  const repo = githubPart(value.repo, "github_inbox.repo");
  const branch = String(value.branch || DEFAULT_GITHUB_INBOX_BRANCH).trim();
  if (!/^[A-Za-z0-9_./-]+$/.test(branch) || branch.includes("..")) throw new Error("Invalid github_inbox.branch");
  const pathPrefix = String(value.path_prefix || DEFAULT_GITHUB_INBOX_PREFIX).trim().replace(/^\/+|\/+$/g, "");
  if (!pathPrefix || pathPrefix.includes("..") || pathPrefix.includes("\\")) throw new Error("Invalid github_inbox.path_prefix");
  return { owner, repo, branch, path_prefix: pathPrefix };
}

function githubPart(value, name) {
  const text = String(value || "").trim();
  if (!/^[A-Za-z0-9_.-]+$/.test(text)) throw new Error(`Invalid ${name}`);
  return text;
}

export function createGitHubInboxMirror(env, deps = {}) {
  const token = String(env?.GITHUB_TOKEN || "").trim();
  const fetchFn = deps.fetchFn || fetch;
  return async ({ target, handoff, sent, subject, priority }) => {
    if (!token) {
      return { ok: false, error: "github_token_unavailable", isolated: true, ac1_message_preserved: true, stone_hash: sent.stone_hash };
    }
    const artifacts = [];
    const failures = [];
    for (const recipient of handoff.to) {
      const path = `${target.path_prefix}/${safePathSegment(recipient)}/${safePathSegment(sent.message_id)}.json`;
      const payload = JSON.stringify({
        schema: GITHUB_INBOX_MIRROR_SCHEMA,
        authority: "ac1_message_stone",
        ac1: {
          message_id: sent.message_id,
          thread_id: sent.thread_id,
          stone_hash: sent.stone_hash,
          immutable_message_stone: true
        },
        envelope: { subject, priority, recipient },
        handoff,
        policy: {
          transport_mirror_only: true,
          execution_authority: false,
          mutation_authority: false,
          accepted_state_authority: false
        }
      }, null, 2) + "\n";
      const result = await putGitHubMirrorFile({ target, path, payload, token, fetchFn, messageId: sent.message_id });
      if (result.ok) artifacts.push({ recipient, ...result });
      else failures.push({ recipient, ...result });
    }
    return {
      ok: failures.length === 0,
      schema: GITHUB_INBOX_MIRROR_SCHEMA,
      authority: "ac1_message_stone",
      ac1_stone_hash: sent.stone_hash,
      artifacts,
      failures,
      isolated: failures.length > 0,
      ac1_message_preserved: true
    };
  };
}

async function putGitHubMirrorFile({ target, path, payload, token, fetchFn, messageId }) {
  const api = `https://api.github.com/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/contents/${path.split("/").map(encodeURIComponent).join("/")}`;
  const headers = {
    "User-Agent": "cairnstone-v6-worker",
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "Authorization": `Bearer ${token}`
  };
  const existingResponse = await fetchFn(`${api}?ref=${encodeURIComponent(target.branch)}`, { headers });
  if (existingResponse.status === 200) {
    const existing = await existingResponse.json();
    const existingText = decodeBase64Utf8(existing.content || "");
    if (existingText !== payload) {
      return { ok: false, error: "github_inbox_mirror_conflict", status: 409, owner: target.owner, repo: target.repo, branch: target.branch, path };
    }
    const commitSha = await resolveGitHubTransportCommit(target, token, fetchFn);
    return {
      ok: true,
      idempotent_replay: true,
      owner: target.owner,
      repo: target.repo,
      branch: target.branch,
      path,
      blob_sha: existing.sha || null,
      commit_sha: commitSha,
      html_url: existing.html_url || null
    };
  }
  if (existingResponse.status !== 404) {
    return { ok: false, error: "github_inbox_lookup_failed", status: existingResponse.status, owner: target.owner, repo: target.repo, branch: target.branch, path };
  }

  const createdResponse = await fetchFn(api, {
    method: "PUT",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: `CairnStone inbox mirror: ${messageId}`,
      content: encodeBase64Utf8(payload),
      branch: target.branch
    })
  });
  if (!createdResponse.ok) {
    return { ok: false, error: "github_inbox_write_failed", status: createdResponse.status, owner: target.owner, repo: target.repo, branch: target.branch, path };
  }
  const created = await createdResponse.json();
  return {
    ok: true,
    idempotent_replay: false,
    owner: target.owner,
    repo: target.repo,
    branch: target.branch,
    path,
    blob_sha: created.content?.sha || null,
    commit_sha: created.commit?.sha || null,
    html_url: created.content?.html_url || null
  };
}

async function resolveGitHubTransportCommit(target, token, fetchFn) {
  const url = `https://api.github.com/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/commits/${encodeURIComponent(target.branch)}`;
  const response = await fetchFn(url, {
    headers: {
      "User-Agent": "cairnstone-v6-worker",
      "Accept": "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Authorization": `Bearer ${token}`
    }
  });
  if (!response.ok) return null;
  const data = await response.json();
  return typeof data?.sha === "string" ? data.sha : null;
}

function encodeBase64Utf8(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function decodeBase64Utf8(value) {
  const binary = atob(String(value || "").replace(/\s+/g, ""));
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function handoffPolicy() {
  return { transport_only: true, execution_authority: false, mutation_authority: false, accepted_state_authority: false, external_mirror_authority: false, scope_hint_authority: false };
}

export function classifyMailboxPlane(actorIdValue) {
  const value = String(actorIdValue || "").trim().toLowerCase();
  if (value.endsWith(":chat")) return "chat";
  if (value.endsWith(":cairnstone-v6")) return "work";
  return "custom";
}

function normalizeMailboxLabels(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error("Invalid mailbox labels");
  const labels = [...new Set(value.map(item => String(item || "").trim()).filter(Boolean))].sort();
  if (labels.length > 20) throw new Error("Too many mailbox labels: max 20");
  const invalid = labels.filter(label => !ALLOWED_MAILBOX_LABELS.has(label));
  if (invalid.length) throw new Error(`Invalid mailbox labels: ${invalid.join(",")}`);
  return labels;
}

function normalizeScopeHint(value) {
  if (value === undefined || value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid scope hint");
  const mode = String(value.mode || "").trim();
  if (!ALLOWED_SCOPE_MODES.has(mode)) throw new Error("Invalid scope hint mode");
  const repos = Array.isArray(value.repos) ? [...new Set(value.repos.map(item => String(item || "").trim()).filter(Boolean))].slice(0, 25) : [];
  const chains = Array.isArray(value.chains) ? [...new Set(value.chains.map(item => String(item || "").trim()).filter(Boolean))].slice(0, 50) : [];
  const maxChains = Number.isInteger(Number(value.max_chains)) ? clamp(Number(value.max_chains), 1, 500) : null;
  if (mode === "single_chain" && chains.length !== 1) throw new Error("single_chain scope hint requires exactly one chain");
  if (mode === "repo" && repos.length !== 1) throw new Error("repo scope hint requires exactly one repo");
  if (mode === "multi" && !repos.length && !chains.length) throw new Error("multi scope hint requires repos or chains");
  return {
    schema: "cairnstone-scope-v1",
    mode,
    ...(repos.length ? { repos } : {}),
    ...(chains.length ? { chains } : {}),
    ...(maxChains !== null ? { max_chains: maxChains } : {}),
    authority: "transport_hint_only"
  };
}

function deriveMailboxLabels({ intent, priority, senderPlane, recipientPlanes, explicitLabels, scope }) {
  const labels = new Set(explicitLabels || []);
  if (intent === "handoff") labels.add("handoff");
  if (intent === "task_request") labels.add("task-open");
  if (intent === "task_result") labels.add("task-result");
  if (intent === "ack") labels.add("ack");
  if (priority === "urgent") labels.add("urgent");
  const planes = new Set([senderPlane, ...(recipientPlanes || []).map(item => item.plane)]);
  if (planes.has("chat")) labels.add("chat-plane");
  if (planes.has("work")) labels.add("work-plane");
  if (scope) labels.add("scope-bound");
  return [...labels].sort();
}

export function mailboxPolicyPreviewFromBody(body = {}) {
  let sender;
  let recipients;
  try {
    sender = actorId(body.from, "from");
    recipients = recipientIds(body.to);
  } catch (error) {
    return { ok: false, error: "invalid_mailbox_policy_request", detail: String(error.message || error) };
  }
  const intent = body.intent === undefined ? "message" : String(body.intent);
  if (!ALLOWED_INTENTS.has(intent)) return { ok: false, error: "invalid_intent", allowed: [...ALLOWED_INTENTS] };
  const senderPlane = classifyMailboxPlane(sender);
  const recipientPlanes = recipients.map(recipient_id => ({ recipient_id, plane: classifyMailboxPlane(recipient_id) }));
  const chatInTaskFlow = ["task_request", "task_result"].includes(intent) &&
    (senderPlane === "chat" || recipientPlanes.some(item => item.plane === "chat"));
  const warnings = [];
  if (intent === "handoff" && (senderPlane === "chat" || recipientPlanes.some(item => item.plane === "chat"))) {
    warnings.push("durable engineering handoffs should normally use the :cairnstone-v6 work plane; chat-plane handoffs remain compatibility-allowed");
  }
  return {
    ok: true,
    schema: "cairnstone-mailbox-policy-decision-v1",
    decision: chatInTaskFlow ? "deny" : "allow",
    reason: chatInTaskFlow ? "task_flow_requires_work_or_custom_plane" : "mailbox_policy_allowed",
    from: { actor_id: sender, plane: senderPlane },
    to: recipientPlanes,
    intent,
    warnings,
    policy: {
      transport_only: true,
      accepted_state_authority: false,
      execution_authority: false,
      mutation_authority: false,
      chat_plane: "conversation_coordination_design",
      work_plane: "durable_engineering_handoffs_history"
    }
  };
}

function mailboxReadPolicy() {
  return {
    read_only: true,
    immutable_message_stones: true,
    delivery_state_authority: false,
    accepted_state_authority: false,
    execution_authority: false,
    mutation_authority: false
  };
}

function notePolicy() {
  return {
    execution_authority: false,
    mutation_authority: false,
    accepted_state_authority: false,
    scope_hint_authority: false,
    inbox_excluded_by_default: true,
    chain_head_written: false,
    path_head_written: false
  };
}

function matchesScopeHint(cardScope, filterScope) {
  if (!filterScope) return true;
  if (!cardScope) return false;
  if (cardScope.mode !== filterScope.mode) return false;
  if (Array.isArray(filterScope.chains) && filterScope.chains.length) {
    const cardChains = Array.isArray(cardScope.chains) ? cardScope.chains : [];
    if (!filterScope.chains.some(chain => cardChains.includes(chain))) return false;
  }
  if (Array.isArray(filterScope.repos) && filterScope.repos.length) {
    const cardRepos = Array.isArray(cardScope.repos) ? cardScope.repos : [];
    if (!filterScope.repos.some(repo => cardRepos.includes(repo))) return false;
  }
  return true;
}

function buildMailboxCursor(createdAt, id) {
  const raw = stableJson({ created_at: String(createdAt || ""), id: String(id || "") });
  let binary = "";
  for (const byte of new TextEncoder().encode(raw)) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
}

function parseMailboxCursor(value) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") return { ok: false, error: "invalid_mailbox_cursor" };
  try {
    const text = value.replaceAll("-", "+").replaceAll("_", "/");
    const padded = text + "=".repeat((4 - (text.length % 4 || 4)) % 4);
    const binary = atob(padded);
    const decoded = new TextDecoder().decode(Uint8Array.from(binary, char => char.charCodeAt(0)));
    const parsed = JSON.parse(decoded);
    if (!parsed || typeof parsed.created_at !== "string" || !Number.isFinite(Date.parse(parsed.created_at)) || typeof parsed.id !== "string" || !parsed.id) {
      return { ok: false, error: "invalid_mailbox_cursor" };
    }
    return { created_at: parsed.created_at, id: parsed.id };
  } catch {
    return { ok: false, error: "invalid_mailbox_cursor" };
  }
}

function buildThreadSummary(recipientId, threadId, cards) {
  const ordered = [...cards].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const latest = ordered.at(-1) || null;
  const participants = [...new Set(ordered.flatMap(card => [card.sender_id, card.recipient_id]).filter(Boolean))].sort();
  const labels = [...new Set(ordered.flatMap(card => Array.isArray(card.labels) ? card.labels : []))].sort();
  const planes = [...new Set(ordered.flatMap(card => [card.sender_plane, card.recipient_plane]).filter(Boolean))].sort();
  const unreadCount = ordered.filter(card => card.status === "queued" || card.status === "delivered").length;
  const taskRequests = ordered.filter(card => card.intent === "task_request").length;
  const taskResults = ordered.filter(card => card.intent === "task_result").length;
  const scopeHints = [];
  const scopeSeen = new Set();
  for (const card of ordered) {
    if (!card.scope) continue;
    const key = stableJson(card.scope);
    if (scopeSeen.has(key)) continue;
    scopeSeen.add(key);
    scopeHints.push(card.scope);
  }
  return {
    thread_id: threadId,
    recipient_id: recipientId,
    participants,
    planes,
    labels,
    message_count: ordered.length,
    unread_count: unreadCount,
    open_task_count: Math.max(0, taskRequests - taskResults),
    latest_at: latest?.created_at || null,
    latest_message: latest ? {
      message_id: latest.message_id,
      stone_hash: latest.stone_hash,
      sender_id: latest.sender_id,
      subject: latest.subject,
      intent: latest.intent,
      priority: latest.priority,
      lod5: latest.lod5
    } : null,
    scope_hints: scopeHints,
    authority: "correspondence_transport_only"
  };
}

function recipientIds(value) {
  const list = Array.isArray(value) ? value : [];
  if (!list.length) throw new Error("Missing required array: to");
  if (list.length > MAX_RECIPIENTS) throw new Error(`Too many recipients: max ${MAX_RECIPIENTS}`);
  return [...new Set(list.map((item, index) => actorId(item, `to[${index}]`)))].sort();
}

// AC1 registry S1: same rule and error prefix, plus a hint (Grok mobile tried "grok_mobile_agent", 2026-11-29).
const ACTOR_ID_HINT = "AC1 ids look like <kind>:<name>, e.g. slop-agent:grok_mobile_agent or grok-bot:cairnstone-v6";
function actorId(value, name) {
  const text = opaqueId(value, name);
  if (!text.includes(":")) throw new Error(`Invalid actor id: ${name}. ${ACTOR_ID_HINT}`);
  if (!/^[A-Za-z][A-Za-z0-9_-]*:[A-Za-z0-9][A-Za-z0-9._:@/-]*$/.test(text)) throw new Error(`Invalid actor id: ${name}. ${ACTOR_ID_HINT}`);
  return text;
}

function opaqueId(value, name) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`Missing required string: ${name}`);
  const text = value.trim();
  if (text.length > 240 || /[\u0000-\u001f\u007f]/.test(text)) throw new Error(`Invalid identifier: ${name}`);
  return text;
}

function messageContent(value) {
  if (typeof value !== "string" || !value.length) throw new Error("Missing required string: content");
  const bytes = new TextEncoder().encode(value).length;
  if (bytes > MAX_MESSAGE_BYTES) throw new Error(`Message too large: max ${MAX_MESSAGE_BYTES} bytes`);
  return value;
}

function optionalText(value, name, maxLength) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw new Error(`Invalid string: ${name}`);
  const text = value.trim();
  if (text.length > maxLength) throw new Error(`${name} too long`);
  return text || null;
}

function safePathSegment(value) {
  return String(value).replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 160) || "message";
}

function addressedTo(card, requestedId) {
  return card.recipient_id && card.recipient_id !== requestedId ? { ...card, addressed_to: card.recipient_id } : card;
}

function inboxCard(row) {
  const stone = parseStone(row.stone_json);
  const metadata = stone?.metadata?.correspondence || {};
  const recipientPlane = classifyMailboxPlane(row.recipient_id);
  return {
    delivery_id: row.id,
    cursor: buildMailboxCursor(row.created_at, row.id),
    message_id: row.message_id,
    stone_hash: row.stone_hash,
    sender_id: row.sender_id,
    recipient_id: row.recipient_id,
    thread_id: row.thread_id,
    status: row.status,
    subject: metadata.subject || null,
    intent: metadata.intent || "message",
    priority: metadata.priority || "normal",
    labels: Array.isArray(metadata.labels) ? metadata.labels : [],
    scope: metadata.scope || null,
    sender_plane: metadata.plane?.sender || classifyMailboxPlane(row.sender_id),
    recipient_plane: metadata.plane?.recipients?.find?.(item => item.recipient_id === row.recipient_id)?.plane || recipientPlane,
    lod5: stone?.layers?.lod5 || "",
    created_at: row.created_at,
    delivered_at: row.delivered_at,
    read_at: row.read_at
  };
}

function deliveryCard(row) {
  return {
    id: row.id,
    stone_hash: row.stone_hash,
    message_id: row.message_id,
    recipient_id: row.recipient_id,
    sender_id: row.sender_id,
    thread_id: row.thread_id,
    status: row.status,
    created_at: row.created_at,
    delivered_at: row.delivered_at,
    read_at: row.read_at
  };
}

function parseStone(value) {
  if (!value) return null;
  if (typeof value === "object") return value;
  try { return JSON.parse(value); } catch { return null; }
}

function sameStrings(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

function parseSince(value) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") return { ok: false, error: "invalid_since" };
  const text = value.trim();
  if (!text || !Number.isFinite(Date.parse(text))) return { ok: false, error: "invalid_since" };
  return text;
}

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.floor(value)));
}

async function sha256(value) {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(",")}}`;
  return JSON.stringify(value);
}
