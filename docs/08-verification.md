# 08 · Verification ledger

Statuses: **confirmed**, **corrected**, **refuted**, **unverified**.

| Claim | Status | Evidence |
|---|---|---|
| Synthetic `paste` fails above ~15 KB | confirmed | 1 char inserted at 15 KB; 9.6 KB worked |
| Mixing `paste` + `insertText` duplicates | confirmed | 9,620 → 19,261 chars |
| Hidden tabs hydrate | confirmed | ~4.5 s; the earlier causal claim is **refuted** |
| `msgCount == 0` right after send is normal | corrected | observed at t=0 and t=3.5 s; not a failure signal |
| First `/Count` undercounts | confirmed | `[9,11]`, `[8,11]`, `[9,10]` |
| `async_status` decides running/done | refuted | persisted inconsistently; discovery only |
| Diff coverage proves a batch done | confirmed | 43 branches, 43 matches |
| Model respects the `<style>` boundary | confirmed | byte-identical substrings, 6/6 pilot files |
| Connector commits binary files | confirmed | 1,704 PNGs |
| **PR objects are created** | **unverified** | one API check succeeded, later 403; not systematic |
| 5 concurrent pollers work | refuted | channel errors in 22–33 s |
| Polling does not consume quota | refuted | 4 s polling → 429 within 10 min |

```bash
node scripts/check-claims.mjs   # 29 assertions: documentation vs tree
node scripts/check-links.mjs    # every referenced file must exist
node scripts/self-test.mjs      # runs both, plus a gate that MUST reject a 2-page PDF
```

A claim that cannot be asserted in code stays **unverified** until someone measures it.