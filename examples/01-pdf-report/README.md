# Example 1 — one turn → one verified PDF

The smallest complete path: send a long prompt, wait on the oracle, pull the artifact, prove it.

```bash
node ../../packages/cli/bin/cli.mjs preflight
node ../../packages/cli/bin/cli.mjs send --prompt-file prompt.md --project "$CHATGPT_PROJECT"
# → prints a conversation id
node ../../packages/cli/bin/cli.mjs wait --conv <id> --timeout 900
node ../../packages/cli/bin/cli.mjs artifact --conv <id> --out report.pdf
node ../../packages/cli/bin/cli.mjs verify --manifest runs/manifest.json
```

Expected: `%PDF-` header, page count ≥ the floor you set, and a size floor. If the artifact step
fails, the cause is almost always "the turn produced no file" — reopen the preview and require exactly
one new estuary URL; do not retry the script blindly.

`prompt.md` is any long-form instruction that ends with an explicit deliverable ("produce a PDF with
at least N pages"). Keep the deliverable demand in the prompt: models that are not told to produce a
file will answer in prose, and prose has no bytes.
