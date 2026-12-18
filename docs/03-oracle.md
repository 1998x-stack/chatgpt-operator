# 03 · State oracle

## Decision table

| Observation | Verdict |
|---|---|
| some node `status == "in_progress"` | **running** |
| last node is assistant ∧ `end_turn` ∧ `is_complete` ∧ `finish_details.type == "stop"` ∧ **added this turn** | **done** |
| any node `status == "error"` | **errored** |
| none of the above and `msgCount` flat for 10 min | **stalled** |
| `msgCount == 0` | **unknown** — never a verdict |

## Why "added this turn" is mandatory

Mapping order is not temporal order. Taking the last node can return the **previous** turn's finished
assistant message, yielding `done: true` on the first poll — after which artifact discovery and gating
operate on the wrong turn. Capture a baseline `{msgCount, lastId}` at send time and require growth.

## Why `finish_details` is mandatory

`end_turn + is_complete` can both be true on an intermediate assistant node that is handing off to a
tool. The turn is not over. Observed live: `end_turn=false` with a pending tool callback.

## Interleaved tool phases

A long turn looks like this (real heartbeat):

```
 2s  running  msgs=26   model generating
45s  idle     msgs=26   a step finished, the turn did not
95s  running  msgs=34   next tool phase
```

An idle gap is normal. Only the two authoritative facts may end the wait.

## Polling budget

Polling spends the same quota as the work.

- per conversation: ≥ 12 s
- across windows: one loop, 60–75 s per cycle
- on 429: sleep `Retry-After` (min 30 s) and continue; do not fail the turn
- renewal: while `msgCount` or text length grows, extend the deadline (cap ~3× base)
