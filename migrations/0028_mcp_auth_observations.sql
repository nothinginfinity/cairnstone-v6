-- /mcp auth P1 (observe only): one row per JSON-RPC call on the unauthenticated MCP routes
-- (/mcp, /mcp-b, /mcp/core) while MCP_AUTH_MODE=observe. Additive and idempotent; no existing
-- table or row is read, changed or removed. Never stores request bodies, tool arguments other
-- than the named identity fields (actor ids), tokens, or credential values -- only the credential
-- KIND and whether it would pass. Proposal: docs/MCP_AUTH_PROPOSAL.md (f55f037), phase P1.
CREATE TABLE IF NOT EXISTS mcp_auth_observations (
  id TEXT PRIMARY KEY,
  observed_at TEXT NOT NULL,
  route TEXT NOT NULL,
  rpc_method TEXT,
  tool TEXT,
  is_write INTEGER NOT NULL DEFAULT 0 CHECK (is_write IN (0, 1)),
  credential_kind TEXT NOT NULL CHECK (credential_kind IN ('none', 'service_binding_props', 'bearer_core_auth', 'bearer_csk', 'bearer_other')),
  credential_result TEXT NOT NULL CHECK (credential_result IN ('none', 'would_pass', 'would_fail', 'unchecked')),
  props_caller TEXT,
  claims_json TEXT,
  client_name TEXT,
  client_version TEXT,
  user_agent TEXT,
  session_hash TEXT
);
CREATE INDEX IF NOT EXISTS mcp_auth_observations_time_idx ON mcp_auth_observations(observed_at);
CREATE INDEX IF NOT EXISTS mcp_auth_observations_client_idx ON mcp_auth_observations(client_name, credential_kind);
