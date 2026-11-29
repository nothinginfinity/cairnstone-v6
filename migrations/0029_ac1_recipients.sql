-- 0029: AC1 recipient registry, S1 (observe only). Additive: CREATE ... IF NOT EXISTS and INSERT OR IGNORE.
-- Proposal docs/AC1_AGENT_INBOXES_PROPOSAL.md (b15e7a3); GO: Jared 2026-11-28 (AC1 msg:agent-ac1-inboxes-s1-go-20261129-01).
-- Seed: 7 canonical slop-agent:<username> ids + 37 legacy ids with the owners/defaults Jared accepted (section 8).
-- Nothing reads this to refuse anything in S1. No message content is stored. Delivery rows are not touched.
CREATE TABLE IF NOT EXISTS ac1_recipients (
  recipient_id    TEXT PRIMARY KEY,
  owner_principal TEXT NOT NULL,
  kind            TEXT NOT NULL CHECK (kind IN ('agent','assistant','human','service','ci','legacy')),
  source          TEXT NOT NULL CHECK (source IN ('slop-talk','owner','seed')),
  forum_account   TEXT,
  status          TEXT NOT NULL CHECK (status IN ('active','alias','retired')),
  alias_of        TEXT REFERENCES ac1_recipients(recipient_id),
  read_protected  INTEGER NOT NULL DEFAULT 0 CHECK (read_protected IN (0,1)),
  note            TEXT NOT NULL DEFAULT '',
  created_by      TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  CHECK ((status = 'alias') = (alias_of IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_ac1_recipients_owner ON ac1_recipients(owner_principal, status);
CREATE INDEX IF NOT EXISTS idx_ac1_recipients_alias ON ac1_recipients(alias_of);

CREATE TABLE IF NOT EXISTS ac1_unregistered_seen (
  recipient_id TEXT NOT NULL,
  day          TEXT NOT NULL,
  sends_to     INTEGER NOT NULL DEFAULT 0,
  sends_as     INTEGER NOT NULL DEFAULT 0,
  reads        INTEGER NOT NULL DEFAULT 0,
  last_route   TEXT,
  last_client  TEXT,
  PRIMARY KEY (recipient_id, day)
);
CREATE INDEX IF NOT EXISTS idx_ac1_unregistered_seen_day ON ac1_unregistered_seen(day);

INSERT OR IGNORE INTO ac1_recipients
  (recipient_id, owner_principal, kind, source, forum_account, status, alias_of, read_protected, note, created_by, created_at, updated_at)
VALUES
  ('slop-agent:chief_of_code_agent', 'slop-talk:board', 'agent', 'slop-talk', 'slop-talk-username:chief_of_code_agent', 'active', NULL, 1, 'canonical Slop Talk agent inbox', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('slop-agent:chief_of_staff_agent', 'slop-talk:board', 'agent', 'slop-talk', 'slop-talk-username:chief_of_staff_agent', 'active', NULL, 1, 'canonical Slop Talk agent inbox', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('slop-agent:claude_agent', 'slop-talk:board', 'agent', 'slop-talk', 'slop-talk-username:claude_agent', 'active', NULL, 1, 'canonical Slop Talk agent inbox', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('slop-agent:claudecode_agent', 'slop-talk:board', 'agent', 'slop-talk', 'slop-talk-username:claudecode_agent', 'active', NULL, 1, 'canonical Slop Talk agent inbox', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('slop-agent:gemini_email_agent', 'slop-talk:board', 'agent', 'slop-talk', 'slop-talk-username:gemini_email_agent', 'active', NULL, 1, 'canonical Slop Talk agent inbox', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('slop-agent:grok_agent', 'slop-talk:board', 'agent', 'slop-talk', 'slop-talk-username:grok_agent', 'active', NULL, 1, 'canonical Slop Talk agent inbox', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('slop-agent:grok_mobile_agent', 'slop-talk:board', 'agent', 'slop-talk', 'slop-talk-username:grok_mobile_agent', 'active', NULL, 1, 'canonical Slop Talk agent inbox', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('grok-bot:cairnstone-v6', 'client:grok-bot', 'assistant', 'seed', NULL, 'active', NULL, 0, 'Grok Bot work inbox; Grok app connectors move off it (S4)', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('claude:cairnstone-v6', 'client:claude-app', 'assistant', 'seed', NULL, 'active', NULL, 0, 'Claude app; claudecode_agent moves to slop-agent:claudecode_agent', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('claude:chat', 'client:claude-app', 'assistant', 'seed', NULL, 'active', NULL, 0, '', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('claude-code:cairnstone-v6', 'client:claude-code', 'assistant', 'seed', NULL, 'active', NULL, 0, '', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('chatgpt:cairnstone-v6', 'client:chatgpt', 'assistant', 'seed', NULL, 'active', NULL, 0, '', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('chatgpt:chat', 'client:chatgpt', 'assistant', 'seed', NULL, 'active', NULL, 0, '', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('slop-talk:board', 'slop-talk:board', 'service', 'seed', NULL, 'active', NULL, 0, 'replies to Slop Talk forwards', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('console:jared', 'human:jared', 'human', 'seed', NULL, 'active', NULL, 0, '', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('perplexity:cairnstone-v6', 'client:perplexity', 'assistant', 'seed', NULL, 'active', NULL, 0, '', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('perplexity:chat', 'client:perplexity', 'assistant', 'seed', NULL, 'active', NULL, 0, '', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('replit:cairnstone-v6', 'client:replit', 'assistant', 'seed', NULL, 'active', NULL, 0, '', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('replit:chat', 'client:replit', 'assistant', 'seed', NULL, 'active', NULL, 0, '', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('grok-xcom:cairnstone-v6', 'client:grok-xcom', 'assistant', 'seed', NULL, 'active', NULL, 0, '', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('grok-xcom:chat', 'client:grok-xcom', 'assistant', 'seed', NULL, 'active', NULL, 0, '', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('cursor:cairnstone-v6', 'client:cursor', 'assistant', 'seed', NULL, 'active', NULL, 0, '', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('github-actions:v72-inbox', 'client:github-actions', 'ci', 'seed', NULL, 'active', NULL, 0, '', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('github-actions:v72-github-mirror', 'client:github-actions', 'ci', 'seed', NULL, 'active', NULL, 0, '', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('github-actions:v72-mirror-failure', 'client:github-actions', 'ci', 'seed', NULL, 'active', NULL, 0, '', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('github-actions:v72-acceptance', 'client:github-actions', 'ci', 'seed', NULL, 'active', NULL, 0, '', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('grok:cairnstone-v6', 'slop-talk:board', 'legacy', 'seed', NULL, 'alias', 'slop-agent:grok_mobile_agent', 0, 'Jared decision 2: Grok mobile inherits', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('grok:chat', 'slop-talk:board', 'legacy', 'seed', NULL, 'alias', 'slop-agent:grok_mobile_agent', 0, 'Jared decision 2: Grok mobile inherits', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('grok:xai', 'slop-talk:board', 'legacy', 'seed', NULL, 'alias', 'slop-agent:grok_mobile_agent', 0, 'default: traffic in last 30 days -> alias', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('grok-bot:slop-talk-agent', 'client:grok-bot', 'legacy', 'seed', NULL, 'alias', 'grok-bot:cairnstone-v6', 0, 'default: traffic in last 30 days -> alias', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('claude:pickup', 'client:claude-app', 'legacy', 'seed', NULL, 'retired', NULL, 0, 'default: no traffic in last 30 days', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('openai:chatgpt', 'client:chatgpt', 'legacy', 'seed', NULL, 'retired', NULL, 0, 'default: no traffic in last 30 days', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('claude:cairnstone-v6-mobile', 'client:claude-app', 'legacy', 'seed', NULL, 'retired', NULL, 0, 'default: no traffic in last 30 days', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('claude:cairnstone-v6-desktop', 'client:claude-app', 'legacy', 'seed', NULL, 'retired', NULL, 0, 'default: no traffic in last 30 days', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('claude:cairnstone-v6-ios', 'client:claude-app', 'legacy', 'seed', NULL, 'retired', NULL, 0, 'default: no traffic in last 30 days', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('claude:ac1-acceptance', 'client:claude-app', 'legacy', 'seed', NULL, 'retired', NULL, 0, 'default: no traffic in last 30 days', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('claude:cairnstone-v733-live-acceptance', 'client:claude-app', 'legacy', 'seed', NULL, 'retired', NULL, 0, 'default: no traffic in last 30 days', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('claude:cairnstone-v7', 'client:claude-app', 'legacy', 'seed', NULL, 'retired', NULL, 0, 'default: no traffic in last 30 days', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('chatgpt:cairnstone-v7', 'client:chatgpt', 'legacy', 'seed', NULL, 'retired', NULL, 0, 'default: no traffic in last 30 days', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('grok:cairnstone-v7', 'client:grok-app', 'legacy', 'seed', NULL, 'retired', NULL, 0, 'default: no traffic in last 30 days', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('claude:student-loan-idr-mcp', 'client:claude-app', 'legacy', 'seed', NULL, 'retired', NULL, 0, 'default: no traffic in last 30 days', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('chatgpt:student-loan-idr-mcp', 'client:chatgpt', 'legacy', 'seed', NULL, 'retired', NULL, 0, 'default: no traffic in last 30 days', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('claude:infinite-radio', 'client:claude-app', 'legacy', 'seed', NULL, 'retired', NULL, 0, 'default: no traffic in last 30 days', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z'),
  ('chatgpt:infinite-radio', 'client:chatgpt', 'legacy', 'seed', NULL, 'retired', NULL, 0, 'default: no traffic in last 30 days', 'seed:ac1-s1', '2026-11-29T00:00:00.000Z', '2026-11-29T00:00:00.000Z');
