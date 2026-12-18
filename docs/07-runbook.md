# 07 · Runbook

## Before anything

```bash
node packages/cli/bin/cli.mjs preflight
```

Checks network, then channel, then login, then the project page. If it reports the network down, say the
network is down — do not report "not logged in".

## Symptoms → action

| Symptom | Class | Do this |
|---|---|---|
| `JS_DID_NOT_RUN` | channel stall | tab navigating or script error; reload and retry |
| `Can't get tab N` | drift | re-resolve by URL; the binding is dead, not the browser |
| `Application isn't running (-600)` | wrong window | your tab lives in another window; enumerate all windows |
| insert length mismatch | control | do not send; re-insert; check for a duplicate insertion |
| no `/c/<uuid>` after send | send unverified | adopt the orphan conversation; otherwise stop — never resend |
| 401 / 403 on oracle | auth | re-read `/api/auth/session` once; then ask the human to re-login |
| 429 on oracle | rate limit | sleep `Retry-After`, continue; do **not** close windows |
| silent 10 min after reload | stalled | close the window, requeue the batch |
| artifact card but no file | artifact | reopen preview; require exactly one new estuary URL |
| page count below floor | generation | re-run in a **new** conversation with a stronger prompt |

## Escalation rule

Two consecutive batches failing for the same class → stop the pool and report the class. Continuing
converts a diagnosis problem into a quota problem.

## Cleanup

Close only tabs carrying **your** project id.
