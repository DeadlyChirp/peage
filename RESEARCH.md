# Péage - prior art (2026-12-22)

"unverified" = not confirmed in sources I read; check before claiming it publicly.

## 1. Existing MCP gateways (licence / human approval / budgets / hash-chained audit)
- Docker MCP Gateway: MIT; runs servers in isolated containers. Approval/budget/hash-chain: none found. https://pkg.go.dev/github.com/docker/mcp-gateway@v0.41.0 , https://www.docker.com/blog/docker-mcp-gateway-secure-infrastructure-for-agentic-ai/
- agentgateway (Solo.io -> Linux Foundation / AAIF, Jun 2026): Apache-2.0; MCP, A2A, LLM proxy in Rust. Approval/budget/hash-chain: not found. https://agentgateway.dev/blog/2026-06-04-agentgateway-joins-aaif/
- IBM ContextForge: Apache-2.0; rate-limiting and structured logs. README mentions no human approval, no budgets, no tamper-evident audit, no Cloudflare Workers target. https://raw.githubusercontent.com/IBM/mcp-context-forge/main/README.md
- Microsoft mcp-gateway: MIT (only via a mirror, unverified); Kubernetes reverse proxy + management layer. Approval/budget/hash-chain: not found. https://microsoft.github.io/mcp-gateway/
- Lasso mcp-gateway: MIT (PyPI listing); plugin guardrails (sanitise, secret filter, reputation scan). https://pypi.org/project/mcp-gateway/
- Kong AI Gateway: commercial platform with rate limiting, analytics; MCP is an add-on (not open core as a gateway for this). Approval/hash-chain: not found. https://www.getmaxim.ai/articles/mcp-gateway-comparison-2026-bifrost-docker-microsoft-kong-cloudflare/
- Cloudflare MCP server portals: commercial (Zero Trust), GA 2026-09-24; one endpoint, Access policies, activity logs, DLP via Gateway. Human approval/budgets/hash-chain: not found. https://developers.cloudflare.com/changelog/post/2026-09-24-mcp-portals-ga/

## 2. Honest difference
Every gateway above covers auth, routing, rate limits or content filtering; I found none that documents per-call human approval, spend budgets, and a hash-chained audit log together. Péage would be a small single-purpose enforcement layer, runnable on the Workers free plan or in Docker, but it is a niche slice, not a new category, and the big gateways can add these features.

## 3. Spec and platform facts
- Current spec: 2026-07-28 (versions are dates; negotiated per request). https://modelcontextprotocol.io/specification/versioning
- BIG CHANGE vs 2025-11-25: Streamable HTTP now has no protocol-level sessions (no `Mcp-Session-Id`), no GET stream, no resumable SSE, no `initialize` handshake. Old clients (<= 2025-11-25) still send it; a gateway needs a compatibility path. https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http
- Essentials: single endpoint, every message is its own POST; `Accept: application/json, text/event-stream`; response is JSON or per-request SSE; required `MCP-Protocol-Version`, `Mcp-Method`, `Mcp-Name` (tools/call, resources/read, prompts/get) headers that MUST match the body (else 400 / -32020 HeaderMismatch); unsupported version -> 400 UnsupportedProtocolVersionError; servers MUST validate `Origin` (403). Same URL as above. Version/`server/discover`: https://modelcontextprotocol.io/specification/versioning
- Header mirroring is a gift for a gateway: policy can key on `Mcp-Method`/`Mcp-Name` without parsing bodies, but must still verify header = body.
- Elicitation: supported, forms and URL modes; server cannot send its own request any more, it returns `InputRequiredResult` containing `elicitation/create` and the client retries with `inputResponses` (MRTR); actions accept/decline/cancel; client declares capability in `_meta`. A gateway can use this for human approval ONLY if the client declares elicitation; otherwise it needs an out-of-band approval URL/webhook. https://modelcontextprotocol.io/specification/2026-07-28/client/elicitation
- TypeScript SDK (main = v2, implements 2026-07-28; Apache-2.0 for new code, MIT for old): packages `@modelcontextprotocol/server`, `@modelcontextprotocol/client`, optional `/node`, `/express`, `/fastify`, `/hono`; v1.x gets fixes >= 6 months. https://github.com/modelcontextprotocol/typescript-sdk . npm `@modelcontextprotocol/server` latest 2.6.0, Node >= 20, exports a `workerd` shim and `./validators/cf-worker`, so Workers is designed-for, but README lists only Node/Bun/Deno: test it. https://registry.npmjs.org/@modelcontextprotocol/server/latest
- Workers FREE plan: SQLite-backed Durable Objects only; 100,000 requests/day, 13,000 GB-s/day, 5M rows read/day, 100,000 rows written/day, 5 GB stored; errors when exceeded. https://developers.cloudflare.com/durable-objects/platform/pricing/ (100k rows written/day caps an audit log at ~100k entries/day.)

## 4. Attacks to block
- Tool poisoning (hidden instructions in tool descriptions) and shadowing (one server's description changes behaviour of another's tool): https://invariantlabs.ai/blog/mcp-security-notification , https://www.reversinglabs.com/glossary/mcp-tool-shadowing
- Rug pull (description changes after approval): hash/pin tool definitions at approval, block on change. Pinning does not help against a server malicious from day one. https://labs.cloudsecurityalliance.org/research-rb/csa-whitepaper-mcp-security-tool-poisoning-20260506-csa-styl/ , https://dev.to/waxell/the-mcp-rug-pull-attack-the-threat-that-changes-your-tools-after-youve-approved-them-2km0
- Token passthrough: never forward client tokens downstream or accept tokens not issued for the gateway; validate audience/expiry/signature; use own downstream credentials. https://modelcontextprotocol.io/specification/2026-07-28/basic/security_best_practices.md
- Also: Origin/DNS-rebinding check (transport page above); header/body mismatch (transport page).
