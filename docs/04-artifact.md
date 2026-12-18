# 04 · Artifact plane

## What does not work

- **Patching `fetch`/XHR** — downloads are issued by the Service Worker; page hooks never see them.
- **Clicking "download"** — it writes a randomly named file to the human's disk, still unreadable from the page.
- **Trusting the UI** — a "100%" card or filename chip is a claim, not a byte.

## What works

1. Click the file's **preview** button so the browser fetches the content itself.
2. Read the URL from `performance.getEntriesByType('resource')`, filtered to
   `/backend-api/estuary/content?id=file_...`.
3. `fetch(url)` **in the page** (same origin, session cookies) → `arrayBuffer()`.
4. Transfer in 512 KB base64 chunks, verifying each chunk's decoded length exactly.
5. Verify the artifact: `%PDF-` header, `max(/Count)` pages, size floor.

## Freshness, not "last one"

A reused tab already holds the previous turn's resource entry. Taking "the last estuary URL" downloads
the wrong file while every downstream check passes. Correct: snapshot the set, click, then require
**exactly one new** candidate; more than one is `ESTUARY_AMBIGUOUS` — stop and investigate.

## Page count

`/Count` appears at several levels of the page tree. Measured on three real PDFs: `[9,11]`, `[8,11]`,
`[9,10]` — **the first match undercounts every time**. Always take the maximum.

## Integrity

`Buffer.from(b64,'base64')` silently drops invalid characters. Without a length check a truncated
artifact still looks plausible and still passes a page check. Verify each chunk, then verify the total
against the reported byte size.
