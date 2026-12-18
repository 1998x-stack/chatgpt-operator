# Documentation map

| Doc | Answers | Audience |
|---|---|---|
| [01-concepts.md](01-concepts.md) | What are the five words that make this tractable? | everyone, first |
| [02-channel.md](02-channel.md) | How do I *reliably* put text into the page and press Enter? | implementers |
| [03-oracle.md](03-oracle.md) | Is this turn running, done, or dead? | implementers |
| [04-artifact.md](04-artifact.md) | Where do the bytes come from? | implementers |
| [05-windows.md](05-windows.md) | How do I run N conversations without killing Chrome or my quota? | operators |
| [06-case-study.md](06-case-study.md) | What did 1,071 real documents teach us? | everyone, second |
| [07-runbook.md](07-runbook.md) | It broke at 03:00 — what do I do now? | operators |
| [08-verification.md](08-verification.md) | Which claims in this repo are proven, refuted, or pending? | skeptics |

## Status of this layout

> **Partially implemented — stated honestly.**
> `packages/cli`, `packages/pipelines`, `examples`, `scripts` and `docs` match the tree below.
> `packages/core` is currently **four flat modules** (`chrome · operator · artifact · batch`) rather than the
> `channel/control/oracle/artifact/recovery` split shown here. The split is a refactor in progress: each cut
> has to be re-verified against a live browser session, so it ships when it can be proven, not before.
> Treat the tree below as the **target contract**, and `ls packages/core/src` as today's truth.

## Repository layout

```
chatgpt-operator/
├── README.md                  ← humans: what/why/60 seconds
├── AGENTS.md                  ← agents: invariants, taxonomy, forbidden actions
├── LICENSE                    ← MIT
├── packages/
│   ├── core/                  ← the toolkit; zero business logic
│   │   └── src/
│   │       ├── channel/
│   │       │   ├── contract.mjs       Channel interface (the only seam)
│   │       │   ├── applescript.mjs    current implementation
│   │       │   ├── tabs.mjs           URL identity + snapshot self-heal
│   │       │   └── keys.mjs           real key events, frontmost assertion
│   │       ├── control/
│   │       │   ├── insert.mjs         insertText-only + length envelope
│   │       │   └── submit.mjs         Enter, button fallback, confirmation
│   │       ├── oracle/
│   │       │   ├── state.mjs          conversation JSON → verdict
│   │       │   ├── wait.mjs           polling, renewal, backoff, 429 handling
│   │       │   └── baseline.mjs       "new this turn" detection
│   │       ├── artifact/
│   │       │   ├── discover.mjs       baseline diff of estuary URLs
│   │       │   ├── fetch.mjs          in-page arrayBuffer + chunked transfer
│   │       │   └── verify.mjs         %PDF-, max(/Count), size floor
│   │       ├── recovery/
│   │       │   ├── classify.mjs       the failure taxonomy, one place
│   │       │   └── policy.mjs         cooldown, retry budgets, stall rules
│   │       └── index.mjs
│   ├── cli/                   ← thin surface over core; no logic
│   │   ├── bin/cli.mjs
│   │   └── src/{preflight,send,wait,artifact,batch,verify}.mjs
│   └── pipelines/
│       └── mn/                ← flagship case (kept out of core on purpose)
│           ├── queue.mjs       git tree → deterministic batches (+ pinned SHA)
│           ├── queue-all.mjs   worktree enumeration (immune to git quoting bugs)
│           ├── windows.mjs     stable API → spawns the hard-clock runner
│           ├── gen2.mjs        the runner: per-window deadlines, async gates
│           ├── gate.mjs        branch + diff coverage + boundary check (CLI)
│           └── sync.mjs        branch-truth reconciliation against the queue
├── examples/
│   ├── 01-pdf-report/         single turn → verified PDF
│   ├── 02-batch-windows/      5 windows × 10 topics, rolling
│   └── 03-branch-gate/        commit → branch → PR → machine gate
├── docs/                      ← the eight docs above
├── scripts/
│   ├── check-claims.mjs       every documented claim asserted against the tree
│   ├── self-test.mjs          offline promises (includes gates that must FAIL)
│   └── validate-skill.mjs     skill-spec compliance
└── .agents/skills/chatgpt-operator/   ← same knowledge, agent-loadable
    ├── SKILL.md              12 invariants + fast path
    ├── references/*.md
    ├── scripts/*.mjs
    └── assets/*.json
```

## Migration from the private kit

| Today | Becomes |
|---|---|
| `lib/chrome.mjs` | `packages/core/src/channel/{contract,applescript,tabs,keys}.mjs` |
| `lib/operator.mjs` | `control/` + `oracle/` (split by seam, not by file convenience) |
| `lib/artifact.mjs` | `artifact/{discover,fetch,verify}.mjs` |
| `lib/batch.mjs` | `recovery/classify.mjs` + `recovery/policy.mjs` |
| `probes/*.mjs` | `packages/cli/src/*.mjs` (same names, same flags) |
| `probes/mn/*.mjs` | `packages/pipelines/mn/*.mjs` |

The split is by **contract**, not by file size: anything that answers "is it running?" sits in
`oracle/`; anything that answers "did the bytes arrive?" sits in `artifact/`; anything that only
knows about AppleScript stays behind `channel/`.