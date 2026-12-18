# Example 2 — five windows, rolling

Five conversations, ten work units each, hard 20-minute clocks.

```js
import { runWindows } from '../../packages/pipelines/mn/windows.mjs'  // stable API surface

await runWindows({
  project: process.env.CHATGPT_PROJECT,
  slots: 5,              // conversations in flight
  perSlot: 1,            // work units per window
  minutes: 20,           // hard deadline per window, from open time
  queue: 'runs/queue.json',
})
```

## What the runtime guarantees

- **Sends are serialized** (real Enter needs the frontmost window); only ChatGPT runs in parallel.
- **One monitoring loop** walks every live conversation each cycle — never N concurrent pollers.
- **Hard clocks**: at `openedAt + 20 min` the window closes and a replacement opens, even mid-work.
- **Gates run after the close**, asynchronously; a close never waits on a gate.
- **429 does not kill a window**: it sleeps `Retry-After` and continues.
- **Bounded retries**: 3 send attempts (15 s / 45 s) then `SEND_FAILED`.

## Queue shape

```json
{ "batches": [ { "batchId": "ch01-001", "branch": "opt/ch01-001",
                "topics": ["ID-1","ID-2"], "expected": ["notes/.../note.html"] } ] }
```

`expected` is the contract: a batch is done when the branch diff covers it exactly.