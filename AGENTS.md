# AGENTS.md — operating contract

You are driving a human's real browser session. Every rule below exists because breaking it
produced a measurable failure. Follow them literally.

## Non-negotiables

1. **Never restart, quit, or relaunch Chrome.** Never open a remote-debugging port. Never read or copy
   cookies or profile files. Operate tabs only.
2. **Locate tabs by URL, then address them absolutely.** A tab index is not an identity: indices shift
   when the human opens or closes tabs. Bind `{windowId, tabIndex}` once and reuse it.
3. **Poll for hydration** (`readyState === 'complete' && contenteditable ≥ 1`), then insert.
   Do **not** attribute slowness to tab visibility — hidden tabs hydrate fine (measured).
4. **Long text goes through `document.execCommand('insertText')` only.** Synthetic `paste` works below
   ~10 KB and silently inserts one character above ~15 KB. Never mix the two: they duplicate text.
5. **Verify insertion by length** (0.85×–1.6× of the source). A mismatch means abort, never send a
   half-typed prompt.
6. **Send once.** Confirmation = composer emptied ∧ URL contains `/c/<uuid>`. Project-scoped URLs first
   emit an optimistic `local-chatgpt:<uuid>` id — wait for a real UUID or you will monitor a ghost.
   If you cannot confirm, adopt the orphan conversation; if you cannot adopt, stop and report.
7. **Turn state comes from the oracle, never the UI.** Running = some node has `status=="in_progress"`.
   Done = a **newly added** assistant node with `end_turn==true ∧ is_complete==true ∧ finish_details.type=="stop"`.
   Stop buttons, spinners and `async_status` are proxies — good for discovery, never for verdicts.
8. **Artifacts are bytes.** `%PDF-` header, `max(/Count)` (the first match undercounts: 9 vs 11 measured),
   and a size floor. A "100%" card is not evidence.
9. **One monitoring loop for many conversations.** AppleScript is a single channel; N concurrent pollers
   self-destruct in ~30 s.
10. **HTTP 429 is a state, not an error.** Back off by `Retry-After`, share a pool-wide cooldown,
    resume. Never recycle a healthy window because polling was throttled.
11. **Branches beat ledgers.** Completion = diff coverage against the expected path set.
    A ledger written while the channel was failing contains lies.
12. **Enumerate corpora with `git -c core.quotePath=false`.** Non-ASCII paths are otherwise escaped and
    your `grep 'note.html$'` silently matches a fraction of the tree (measured: 990 of 6,426).

## Failure taxonomy — say which one it is

| Class | Signal | Action |
|---|---|---|
| `NETWORK_DOWN` | fetch throws, no status | pool-wide cooldown |
| `RATE_LIMITED` | HTTP 429 | honor `Retry-After`, then resume |
| `AUTH_EXPIRED` | 401 / 403 | re-read `/api/auth/session`, do not loop |
| `CHANNEL_STALL` | `JS_DID_NOT_RUN`, AppleScript timeout, tab lost | **reload the tab and retry** — not a network problem |
| `TURN_STALLED` | zero growth for 10 min after a reload | close the window, requeue the batch |
| `SEND_UNVERIFIED` | sent, but no real conversation id | adopt or stop; **never resend** |
| `BOUNDARY_VIOLATION` | diff touches paths outside the whitelist | reject the batch |

## Environment

```
CHATGPT_PROJECT   project URL (defaults to the configured project)
CHATGPT_KIT       repository root override (only for the thin script wrappers)
```

## Reporting

State what happened in facts an outsider can re-check: conversation id, elapsed, artifact path,
page count, byte size, and which layer failed (channel / oracle / artifact / gate). When something is
unverified, write **unverified** — never let a proxy become a verdict.
