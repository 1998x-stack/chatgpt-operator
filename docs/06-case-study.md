# 06 · Case study: 1,071 documents

Real corpus: 6,426 rendered notes = 1,071 topics × (2 locales × 3 platforms). Goal: rewrite content and
inline layout, add explanatory PNGs, never touch `<style>` or branding, deliver branches + PRs.

## Queue design

- Source of truth: the git tree at a **pinned SHA** (the remote was advancing during the run).
- Batch = 10 topics = 60 files → 108 batches.
- Enumerate with `git -c core.quotePath=false`; without it non-ASCII paths are escaped and the filter
  matches 990 of 6,426 files. That mistake produced a confident "the queue is empty" — it was wrong.

## Execution

```
5 windows × 10 topics × 20 minutes, hard clock
→ close, replace, continue; gates async
```

## What the gate measured

| Claim | Result |
|---|---|
| Branch coverage | 43 batches, `covered == expected == 60` |
| Style isolation | `<style>` and `<head>` byte-identical in every verified file |
| Formula preservation | `<math>` count unchanged (4 → 4) |
| Binary writes | 1,704 `png/fig-NN.png` committed through the connector |
| Boundary | zero out-of-whitelist paths |

## What went wrong

| Symptom | Root cause |
|---|---|
| 48 `SEND_FAILED` in one run | hydration timeout at 30 s → 90 s + reload |
| 3 hours for one generation | unbounded send retry |
| 8 windows discarded | HTTP 429 treated as a channel fault |
| `EMPTY` / `PR_MISSING` verdicts | gate consulted during an outage, then trusted |
| "Only 165 topics exist" | `core.quotePath` hiding 5,436 files |

## The transferable lesson

Every wrong conclusion came from trusting a **proxy** — a ledger, a filter's output, a polling error —
instead of an independent observation. The fix was never smarter logic; it was a second source: diff
coverage instead of a state file, `readdir` instead of `git ls-tree`, `Retry-After` instead of an
error string.
