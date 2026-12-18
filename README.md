# chatgpt-operator

> Drive a **logged-in ChatGPT web session** from an agent: send long prompts into a Project,
> know whether a turn is *really* still running, and bring generated files back as real bytes.
> macOS · Chrome · no CDP · no cookie copying.

```bash
npx chatgpt-operator preflight      # network → channel → login → project, in 10s
npx chatgpt-operator send   --prompt-file prompt.md --project <project-url>
npx chatgpt-operator wait   --conv <conversation-id> --timeout 900
npx chatgpt-operator artifact --conv <conversation-id> --out report.pdf
```

<p align="center"><em>1200+ documents driven end-to-end through one browser tab pool — measured, not claimed.</em></p>

---

## Why this exists

When ChatGPT's web app was unmetered and the API was metered, driving the **web UI** was the only
way to do heavy batch work. That gap is closed now — both are metered — so there is no reason to
keep the operator private. This repo is the tool, published as-is.

**Read this before you run it:**

- It operates **your own logged-in Chrome**, with your session. It never copies cookies, never opens
  a debug port, never restarts your browser.
- Automating a web UI may violate the provider's terms. Rate limits apply. **You own that risk.**
  This project does not exist to circumvent quotas, and it does not scale past what your account allows.
- Long prompts and many parallel conversations **will** hit HTTP 429. The tooling treats that as a
  first-class state (back off, cool down, resume) rather than a crash.

## What problem it actually solves

Web automation of ChatGPT fails in three specific places. Each has a contract here:

| Failure | Contract | Where |
|---|---|---|
| Long prompt silently truncated or duplicated | **Control plane** — insert by `execCommand('insertText')` only, verify by length envelope, submit with a real key event | `packages/core/src/control/` |
| "Is it still thinking?" answered by watching a spinner | **State oracle** — read the conversation JSON; `status=="in_progress"` means running, a *new* assistant node with `end_turn ∧ is_complete ∧ finish=="stop"` means done | `packages/core/src/oracle/` |
| "It said it made a PDF" with nothing on disk | **Artifact plane** — trigger the preview, diff the browser's own resource entries, fetch bytes in-page, verify `%PDF-` + `max(/Count)` + size | `packages/core/src/artifact/` |

## Architecture

```
packages/core        channel + control + oracle + artifact + recovery   (no business logic)
packages/cli         thin command surface: preflight/send/wait/artifact/batch
packages/pipelines   the flagship case: queue → window pool → branch+PR gate
examples/            runnable end-to-end recipes
docs/                architecture, contracts, vocabulary, runbooks
```

> **Implementation status:** `cli`, `pipelines`, `examples` and the assertions are in place.
> `packages/core` is still four flat modules; the `channel/control/oracle/artifact/recovery` split is a
> refactor in progress — see [docs/00-README.md](docs/00-README.md#status-of-this-layout).

Every layer is replaceable at one seam: `Channel`. The shipped implementation is AppleScript against
Chrome; adding a CDP or Playwright channel means implementing one interface — see
[docs/02-channel.md](docs/02-channel.md).

## The window pool (why it is not "just run 5 tabs")

Measured the hard way, on 1,071 topics:

- **AppleScript is a single channel.** Five concurrent pollers fail in 22–33 s with channel errors.
  Send serially, poll serially, let only ChatGPT run in parallel.
- **Your own polling is the quota killer.** 4 s polling burned the conversation API into HTTP 429 in
  ten minutes. Poll ≥12 s per conversation, 60–75 s per cycle across windows.
- **Windows need hard clocks.** Each window gets its own deadline; at the deadline it closes and is
  replaced immediately. Gates run async — never block a close on a gate.
- **Branches beat ledgers.** A batch is done when `compare/main...<branch>` shows every expected path,
  not when a state file says so.

Details and counter-examples: [docs/05-windows.md](docs/05-windows.md).

## What is measured (and what is not)

| Claim | Evidence |
|---|---|
| 43 batches × 60 files verified complete | `compare/main...opt/*` diff coverage, 43/43 |
| `<style>` and `<head>` untouched by the model | byte-identical substring check per file |
| Binary PNG commits work through the GitHub connector | 1,704 `fig-*.png` committed across branches |
| One window finishes 10 topics in 20 minutes | 28/28 batches, gate-verified |
| **PR creation** is verified | only via the API when rate limit allows — treat as *unverified* here |

## Install

```bash
git clone https://github.com/1998x-stack/chatgpt-operator && cd chatgpt-operator
pnpm install && pnpm build
node packages/cli/bin/cli.mjs preflight
```

Requirements: macOS, Google Chrome, a logged-in `chatgpt.com` session, Node ≥ 20.
Accessibility permission for your terminal (the tool types real keystrokes).

## Documentation

| Start here | |
|---|---|
| [docs/01-concepts.md](docs/01-concepts.md) | the five words you need: turn, drift, oracle gap, artifact contract, slot |
| [docs/02-channel.md](docs/02-channel.md) | the `Channel` interface, and why the index is not an identity |
| [docs/03-oracle.md](docs/03-oracle.md) | turn state decision table, with the cases that broke it |
| [docs/04-artifact.md](docs/04-artifact.md) | how bytes actually come back |
| [docs/05-windows.md](docs/05-windows.md) | concurrency, hard clocks, recovery |
| [docs/06-case-study.md](docs/06-case-study.md) | 1,071 topics → 108 batches → branches: what worked, what lied |
| [AGENTS.md](AGENTS.md) | **for agents**: invariants, forbidden actions, failure taxonomy |

## License

MIT. See [LICENSE](LICENSE).