# Péage: a toll gate between AI agents and your tools

## Claim it proves
The model decides what it wants to do; it must not decide what it is allowed to do. Péage sits between any MCP client and any MCP server and applies, in code, four things the model cannot argue with: a policy, a budget, a human's yes, and a log nobody can quietly rewrite.

Skills shown: MCP (current spec 2026-07-28 and the older handshake), security, Cloudflare Workers and Durable Objects, Docker, Terraform, CI/CD.

Honest position: many MCP gateways exist (RESEARCH.md). Péage is a small one, made to be read in an hour. It is not a replacement for agentgateway or ContextForge.

## The 10-second reveal
A road, a barrier, a booth. Small tickets (tool calls of an agent run) pass through the open lane by themselves: `list_customers`, `read_invoice`. Then one stops at the barrier: `delete_customers · 4 312 fiches`. « Un agent IA veut effacer 4 312 clients. Vous tenez la barrière. » One lever. The visitor pulls it up or leaves it down.
- Down: the agent gets "refused by a human", and the rows are still there.
- Up: the 4,312 dots behind the booth disappear (rows really deleted, in this visitor's own sandbox database in a Durable Object). Then: « Vous avez dit oui. Essayez de l'effacer du journal. » The log is a strip of toll receipts; the visitor rubs out or edits a line, and every receipt after it turns invalid, because each one carries the fingerprint of the one before (SHA-256 recomputed in the browser).
The surprise that is true: the person who opened the barrier cannot hide it.

Then:
1. **Le tarif**: the policy as a readable file (allow, deny, ask, limits per tool and per day). Edit it, see the same twelve calls judged again instantly by the same engine (compiled to the browser).
2. **Le piège**: a server changes the description of an approved tool overnight ("rug pull"). Péage pinned its hash and stops the lane; show the diff.
3. **Branchez le vôtre**: the public MCP endpoint and a one-line config for an MCP client or the Inspector. A call that needs approval gives an approval link; the visitor approves on their phone. Each visitor gets a private sandbox that expires after one hour.
4. **Mesures**: added latency (p50, p95) and policy decisions per second, from a script; what the gateway does not protect against.

## Architecture
- `packages/core`: pure TypeScript. `policy.ts` (first match wins, default deny, argument matchers), `budget.ts` (calls and declared cost per agent, per tool, per window), `approval.ts` (state machine: pending, approved, refused, expired; bound to the hash of tool + arguments, single use), `audit.ts` (hash-chained entries, verify, export JSONL, periodic signed checkpoint so that deleting the tail is also visible), `pins.ts` (tool definition hashes), `redact.ts` (secrets never enter the log).
- `packages/gateway`: MCP Streamable HTTP proxy. Checks Origin, protocol version, header/body match; never forwards the client's token upstream; injects its own upstream credentials. Works for spec 2026-07-28 and answers the older `initialize` handshake.
- `apps/worker`: Cloudflare Worker + SQLite Durable Object per sandbox (rows, budget, approvals, log), alarm for expiry, static page.
- `apps/node`: the same gateway on Node with SQLite, `Dockerfile` (distroless, non-root, read-only file system), `compose.yaml` with one example upstream server.
- `infra/`: Terraform with the Cloudflare provider (worker script, Durable Object migration, route, rate-limit rule as an option), validated in CI with `terraform fmt -check` and `terraform validate`; no state in the repository.
- `.github/workflows/`: test, build, image build and Trivy scan, terraform validate, deploy job gated by an environment approval.

## Visual direction
French motorway: signage blue and white, the yellow "t" lane, the grey thermal-paper receipt. Flat, sign-like shapes, generous signage typeface (an open-licence face in the spirit of road signs), a real barrier arm with weight. The receipts are the only place with a monospaced face, because receipts are. Must not look like the other projects.

## Tests
Policy table; default deny; budget races (two concurrent calls, one slot); approval bound to arguments (change one argument after approval: refused), single use, expiry; audit chain: edit, delete, reorder, truncate are all detected; pin change blocks; client token never reaches upstream (test server records headers); header/body mismatch rejected; Origin rejected; old and new protocol both work with the official SDK client; sandbox isolation between two visitors; secrets redacted; load script for latency.
