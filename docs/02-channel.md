# 02 · Channel

The only seam in the toolkit. Everything platform-specific hides behind it.

```js
export class Channel {
  async list()                     // → [{ win, tab, url }]
  async bind(pattern)              // → { win, tab, url }   resolve once, address absolutely
  async evaluate(bound, js, opts)  // → value               sync, or awaited in-page via a slot
  async insert(bound, text)        // → { ok, want, got }
  async key(bound, code)           // → void                real key event (requires frontmost)
  async reload(bound)              // → void
  async close(bound)               // → void
}
```

## Why AppleScript, and why not CDP

Chrome ≥ 136 refuses remote debugging on the default profile, and reading the profile to attach is
blocked by the OS. The honest remaining channel is AppleScript's `execute javascript` against the
human's own running Chrome. That imposes three facts the toolkit design absorbs:

1. **It does not await promises.** `JSON.stringify(promise)` yields `"{}"`; a bare promise yields
   `""`. So install a unique result slot (`window.__v_<rand>`), return synchronously, poll the slot.
   Three states must stay distinct: `undefined` = never ran (`JS_DID_NOT_RUN`), `null` = pending,
   otherwise = result.
2. **It is a single channel.** Concurrent calls contend; five parallel pollers produce channel errors
   in ~30 s. One loop, many conversations.
3. **Real keystrokes need focus.** `key code 36` lands only in the frontmost window — assert
   `isFrontmost()`, or fall back to clicking the send button.

## Hydration

Wait for `readyState === 'complete'` **and** a composer (`contenteditable ≥ 1`). Do not wait for
visibility: hidden tabs hydrate fine (~4.5 s measured), and treating visibility as causal manufactures
phantom bugs.

## Adding a channel

Implement the interface and change nothing else: control, oracle, artifact and recovery are written
against `Channel`, not against AppleScript.
