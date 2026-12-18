# Example 3 — branch, PR, machine gate

The gate is what makes batch work trustworthy: it does not ask the model, it reads the diff.

```js
import { gateBatch } from '../../packages/pipelines/mn/gate.mjs'

const g = await gateBatch(batch)   // compares main...<branch>
// g.verdict ∈ DONE | PARTIAL | EMPTY | NOT_STARTED | BOUNDARY_VIOLATION
```

| Verdict | Meaning | Action |
|---|---|---|
| `DONE` | every expected path changed | accept, merge |
| `PARTIAL` | some changed | accept and requeue the missing paths |
| `EMPTY` | branch exists, no changes | investigate before requeueing |
| `NOT_STARTED` | no branch | requeue as-is |
| `BOUNDARY_VIOLATION` | touched a path outside the whitelist | reject the batch |

## Whitelist

Only the expected paths, plus whatever the task explicitly allows (for the case study:
`png/fig-NN.png`). Anything under `data/`, `schemas/`, `tools/`, or a config file is a violation, and the
batch is rejected regardless of how good the content looks.

## Why bytes and diff, not the model's word

A run that reported success produced 12 files, and a run that reported nothing produced 60. Only the
diff was right both times. Ledgers written while the channel was failing contain lies.
