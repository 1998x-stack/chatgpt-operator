# 01 · Five words

Everything else in these docs is a consequence of these five.

## Turn
One user message plus everything the assistant does until it stops. A turn is **not** a request; it
contains tool calls, intermediate nodes, and possibly minutes of silence. You cannot observe a turn by
watching a spinner — you read its state.

## Drift
The gap between a tab's *position* and its *identity*. Indices shift whenever the human opens or closes
a tab, and a stale index does not fail loudly — it points at a different page. That is how 22 KB of
prompt gets typed into the wrong conversation. Bind `{windowId, tabIndex}` once; when the binding dies,
re-resolve **by URL**, never by index alone.

## Oracle gap
The window between "believed running" and "the API agrees". Inside it `msgCount` can be 0 while the
message is already sent. Consequences:

- `n == 0` is not a failure signal, only "no output yet".
- A stop button is a proxy: proxies discover, they never decide.
- Authoritative facts are exactly two: some node has `status=="in_progress"`; or a **newly added**
  assistant node has `end_turn ∧ is_complete ∧ finish_details.type=="stop"`.

## Artifact contract
"The model said it made a file" is a claim. A byte sequence with a `%PDF-` header, a page count and a
size floor is evidence. The contract: discover the URL the browser fetched, pull bytes in-page, verify
shape, count (`max(/Count)`, never the first match) and floor.

## Slot
One conversation with its own lifecycle: opened, fed a work unit, monitored, closed, replaced. A slot is
not a browser window — five slots may live in one window, and one slot may span tabs if the human moves
things around.

## The one sentence

> Control the input losslessly, read state from the oracle, bring evidence back as bytes — the rest is
> bookkeeping.
