# Péage: a toll gate between AI agents and your tools

## Claim it proves
The model decides what it wants to do; it must not decide what it is allowed to do. Péage sits between any MCP client and any MCP server and applies, in code, four things the model cannot argue with: a policy, a budget, a human's yes, and a log that shows when someone rewrites it.

Skills shown: MCP (current spec 2026-07-28 and the older handshake), security, Cloudflare Workers and Durable Objects, Docker, Terraform, CI/CD.

Honest position: many MCP gateways exist (RESEARCH.md). Péage is a small one, made to be read in an hour. It is not a replacement for agentgateway or ContextForge.

## The 10-second reveal
A road, a barrier, a booth. The first screen says who made the page and what it is, then: « Un agent IA veut effacer 4 312 clients. Vous tenez la barrière. » Behind the arm, 4,312 dots, one per customer, 213 of them yellow because they owe money. Under it, the tickets of the calls that already passed, and the one that stopped. One arm to lift (drag, button or keyboard), one button to leave it down.
- Down: the agent gets "refused by a human", the rows are still there.
- Up: the dots leave in a sweep. The rows are really deleted, in this visitor's own database. « 213 vous devaient de l'argent. L'agent l'avait lu, il ne l'a pas dit avant. »
- Then: « Votre oui est noté dans ce journal. Essayez de le faire disparaître. » The visitor rubs the ticket out, and every ticket after it turns false, recomputed in the browser. They can recompute all the codes: the chain holds again, and the signed stamp gives them away.

The surprise that is true: the person who opened the barrier cannot hide it, as long as the last stamp is out of their reach.

Below:
1. **Vos règles**: the policy as text. Every edit judges the same twelve calls again with the same engine, compiled for the browser. Three batches of ten show why the daily sum matters.
2. **Le piège de la nuit**: the server changes the description of an accepted tool. The gateway closes the tool and shows the added sentence.
3. **Branchez le vôtre**: a private MCP address, a configuration and an Inspector command. A request from outside appears on the page, with a link to answer from a phone.
4. **Ce que ça coûte, ce que ça ne fait pas**: measured latency and four limits.

## Architecture
One package, no workspaces: the parts are folders, and nothing is published separately.
- `src/core`: pure TypeScript, no I/O. Policy, allowance, approvals, log, pins, redaction, and a small `Store` interface with a memory and a SQLite version.
- `src/mcp`: the wire. Serves both protocol generations, and speaks both to the server behind.
- `src/gateway`: the gateway, and the desk (the human's side: state, rules, tools, requests).
- `src/demo`: the fictional customer server, reached only through MCP messages, and one visitor's sandbox.
- `worker`: a Cloudflare Worker. One Durable Object per visitor (SQLite, deleted by an alarm after an hour) and one for the site, which counts sandboxes and holds the signing key.
- `node`: the same gateway on Node with SQLite, one agent token and one owner token. `Dockerfile` (distroless, non-root), `compose.yaml` (read-only disk, the server behind on an internal network).
- `web`: the page, plain TypeScript, no framework. When the server is full or out of reach, the same sandbox code runs in the page, which says so.
- `infra`: Terraform for the Worker, with an optional route and flood rule.

## Decisions
- **Two secrets.** The agent has the address, the human has the owner key and one secret per request, placed after the `#` of the link. The page of the demo plays both parts and says it.
- **Elicitation.** A client that declares it can open a URL for its user gets `input_required` with the address of the desk, without any secret. Other clients get a plain "waiting, send the same call again".
- **A no sticks** for ten minutes, so an agent cannot wear the human out by asking again.
- **The call that cannot be written down does not leave.** When the log is full, everything is refused.
- **The description is read before every call.** It costs a round trip and closes most of the gap in which a changed tool could pass.
- **Lazy sandbox.** Nothing is created until a visitor moves, so robots cost no quota. The first screen is written into the HTML at build time.
- **Customers in blocks of 1,000 per row**, so that opening a sandbox writes 15 rows and not 9,486.

## Left out
QR code for the approval link (a copy button instead), proxying resources and prompts, progress messages, sliding windows for allowances, shipping the stamp to a third party, and agent identities (one gateway, one agent).

## Visual direction
French motorway: signage blue and white, asphalt, concrete, yellow for what the visitor can touch, red and white for the arm. The arm has weight: it accelerates, bounces and bends. Overpass, a face drawn after road signs, for everything; Share Tech Mono on receipts and code only. Receipts are thermal paper with a torn edge. No gradients, no cards.

## Tests
`tests/` (Vitest): policy table and default refusal, allowances under concurrent calls, approvals bound to arguments, single use, expiry, edit, delete, reorder and truncate on the log, changed descriptions, token isolation, header and Origin checks, both protocol generations with the official SDK clients, sandbox isolation, redaction, Node app with two tokens. Eleven rules were broken on purpose to see the suite fail; the one it missed, the queue that keeps the log in order, got its own test.
`e2e/` (Playwright): the page at 375 and 1280 px against the local Worker.
