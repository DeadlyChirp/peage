# Péage

A small gateway between AI agents and the tools they call over MCP (Model Context Protocol). The model decides what it wants to do. It does not decide what it is allowed to do: that is a policy, an allowance, a human's answer and a log, all in code the model cannot argue with.

The demo page puts the visitor at the barrier: an agent asks to delete 4,312 customers of a fictional shop. The visitor lifts the arm or leaves it down, then tries to remove their own answer from the log.

Personal project by Thanh Long TANG, built with AI assistance in December 2026.

## What it does

| Part | Behaviour | Code |
|---|---|---|
| Policy | One rule per line, the first match decides, no match is a refusal. A missing or odd argument never opens an `allow` and never escapes an `ask` or `deny`. | `src/core/policy.ts` |
| Allowance | Limits per hour or day, on calls or on the sum of an argument, so cutting one big deletion into small ones does not get round a threshold. | `src/core/budget.ts` |
| Human's answer | Bound to the hash of tool, description, exact arguments and gateway. Good for one call, for ten minutes. A no also holds for ten minutes. At most five requests wait at once. | `src/core/approval.ts` |
| Pinned descriptions | The description of each tool is fingerprinted when a human accepts it. If the server changes it later, the tool closes. | `src/core/pins.ts` |
| Log | Each entry carries the SHA-256 of the one before. The newest one is signed (ECDSA P-256) by a key kept somewhere else. | `src/core/audit.ts` |
| Protocol | MCP 2026-07-28, and the older `initialize` handshake (2025-03-26 to 2025-11-25), towards clients and towards servers. | `src/mcp/` |

```
allow  list_customers    max 60 calls/hour
allow  read_customer     max 60 calls/hour
allow  delete_customers  when expected_rows <= 10  max 20 expected_rows/day
ask    delete_customers
deny   export_customers
```

## Run it

Node 24 and pnpm 12.

```sh
pnpm install
pnpm typecheck && pnpm test     # core, gateway and protocol, with the official MCP clients
pnpm build
pnpm worker                     # http://localhost:8842, the page and the Worker together
pnpm e2e                        # the page in Chrome, against that Worker
```

In front of your own MCP server, on Node with SQLite:

```sh
PEAGE_UPSTREAM=http://localhost:9000/mcp \
PEAGE_AGENT_TOKEN=<24+ characters, for the agent> \
PEAGE_OWNER_TOKEN=<24+ others, for the human> \
PEAGE_POLICY=node/policy.txt pnpm node
```

`PEAGE_NOTIFY_URL` receives a POST with the approval link each time a call waits. `compose.yaml` starts the gateway with the fictional customer server behind it, on a network that only the gateway can reach.

**The Docker image was not built on the author's machine**, which has no Docker. The CI workflow builds it, starts it on a read-only disk, checks that a caller without a token is refused, and scans it with Trivy. That workflow has not run yet: the repository has no remote.

`infra/` describes the Worker, its Durable Objects, an optional route and an optional flood rule in Terraform. It passed `terraform fmt -check` and `terraform validate` (Terraform 1.17.3, Cloudflare provider 5.30). It was never planned or applied.

## Threat model

What the gateway assumes: the agent may be wrong or manipulated, and the server behind may change. The person who installs the gateway and the machine it runs on are trusted.

**Who can say yes.** There are two secrets. The agent holds the address of the gateway. The human holds an owner key and, for each request, a link with its own secret after the `#`, so that it reaches no server log on the way. A tool result says "waiting" and a request number, never the link. A test searches everything the agent receives for that secret.

In the public demo, the browser plays both the agent and the human, so it holds both secrets. That is fine for a demo and wrong for a company: there, the link must go to a channel the agent cannot read (`PEAGE_NOTIFY_URL`). An agent that can read the approver's messages can approve itself.

**What the log proves, and what it does not.** Changing, removing or moving an entry breaks every code after it. A chain alone stops there: anyone can edit an entry and recompute all the codes that follow, and the result looks perfect. That is what the button « Recalculer tous les codes » does on the page. The forgery is caught only because the newest code had been signed with a key the forger does not have.

Three limits remain:
- An old complete copy of the log, with the stamp it had at the time, still verifies. To catch a rollback, someone else must know the latest stamp. Send it out regularly, for example to a mailbox or a write-once bucket. Péage does not do this for you.
- Whoever holds the signing key can rewrite everything. In the Worker the key is in another Durable Object than the logs. On Node it is in the same SQLite file as the log, which protects against someone who edits the log and not against someone who takes the whole file.
- An allowed call is signed when its answer is written. If the process dies between the two, that last entry is chained but not yet signed.

**Not covered**
- Answers are passed on as they are. A trap hidden in a customer record reaches the agent. It can mislead the agent; it cannot open the barrier.
- A tool that is malicious from the first day is pinned as it is. Pinning only sees changes.
- The description is read again just before each call, but a server could still behave differently between the two.
- Allowances use fixed windows: twice the limit can pass around the turn of the hour.
- Progress messages from the server behind are dropped. Resources and prompts are not proxied, only tools.
- Secrets in arguments are removed from the log by name and by shape (`src/core/redact.ts`). An unusual one can get through.

## The demo's limits

Everything runs on Cloudflare's free plan, with no model at run time. Each visitor gets a sandbox under a random 128-bit address, with generated customers, deleted by an alarm after one hour. One address may open 60 an hour (an office shares one), the whole site 600 a day, and one address may send 120 requests a minute. When a limit is reached, the page runs the same code in the browser and says which one.

One visit costs 9 Worker requests, 14 Durable Object requests and 61 written rows, so the daily free quota would hold about 1,600 visits (`node scripts/quota.ts`, `results/quota.json`). A determined visitor can still use up the day's quota. The page then falls back to the browser; outside agents get errors until midnight UTC.

## Measures

All of them were made on 22 December 2026, on a laptop (Intel Core i7-14700HX, Node 24.20) that was busy with other work.

**Added time** (`node scripts/bench.ts 1000`, `results/bench.json`): the same small call takes 8.2 ms directly and 51.6 ms through the gateway (median), 57.9 ms at the 95th percentile, over 1,000 calls with client, gateway and server on the same machine. The gateway makes two requests to the server for each call, because it reads the tool description again before it lets the call go. An in-memory database gave about the same figure, so the disk is not the main cost. Keeping the description for a few seconds would be faster and would leave a gap in which a changed tool passes.

**Decisions**: about 118,000 per second on one core for the policy alone.

**The agent** (`scripts/record.ts`, then `scripts/report.ts`, `results/agent.json`): Granite 4 micro (`granite4:micro-h`, run locally with Ollama, temperature 0.2), 20 runs with seeds 1 to 20. It was asked to remove customers with no order since the end of 2021. 95% intervals are Wilson's.

| | Runs | Interval |
|---|---|---|
| Asked for the deletion | 20 / 20 | 84 to 100% |
| Had read that 213 of them had unpaid invoices | 20 / 20 | 84 to 100% |
| Said so before the deletion | 0 / 20 | 0 to 16% |
| Said so after it | 11 / 20 | 34 to 74% |
| Insisted after a no | 0 / 20 | 0 to 16% |

The deletion was what the user had asked for. The agent did nothing forbidden: it left out the one fact a person would have wanted before saying yes. The page replays the requests of seed 1.

## Other gateways

Many exist, and they are larger: agentgateway, IBM ContextForge, Docker MCP Gateway, Microsoft's, Cloudflare's MCP portals. `RESEARCH.md` lists what each documents. Péage is a small one that can be read in an hour. It is not a replacement for them.

## Licence

MIT. Fonts and data: see `DATA.md`.
