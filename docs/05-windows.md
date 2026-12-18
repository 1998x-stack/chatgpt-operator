# 05 · Windows and concurrency

## Three rules

1. **One monitoring loop.** AppleScript is a single channel. Five concurrent pollers fail in 22–33 s;
   one loop walking five conversations every 60–75 s is stable.
2. **Hard clocks per window.** Each window gets `deadline = openedAt + 20 min`. At the deadline it closes
   immediately and a replacement opens. Gates run afterwards, asynchronously — a close never waits on a gate.
3. **Serialized sends.** Real Enter needs the frontmost window, so sends queue. Only ChatGPT runs in parallel.

## Measured throughput

| Quantity | Value |
|---|---|
| One window, 20 min, 10 topics (60 files + 60 PNGs) | completed, gate-verified |
| 5 windows per generation | ~50 topics / 20 min |
| First symptom when overloaded | HTTP 429 on the *polling* endpoint |

## Recovery ladder

```
poll fails ─► 3 consecutive failures ─► reload tab ─► still failing ─► close window, requeue batch
       └── 429 instead ─► sleep Retry-After; do not count as failure; do not close the window
```

Distinguishing 429 from a channel fault is the difference between "wait" and "throw away a healthy
conversation". Implemented wrongly first, this discarded eight working windows in one run.

## Sending

```
hydrate (90 s) ─► insert (verify 0.85×–1.6×) ─► Enter ─► wait for a real UUID
                                                     └─ optimistic local-chatgpt:<uuid> id? keep waiting
retry: 3 attempts, backoff 15 s / 45 s, then mark SEND_FAILED and move on
```

Unbounded retry is how one stuck window burns three hours.

## Tabs

Close what you opened, every time. Tabs accumulate silently; one long session reached the point where
every new window timed out on hydration because the browser carried hundreds of tabs. Cleanup must match
**your** project id — never "all chatgpt tabs".
