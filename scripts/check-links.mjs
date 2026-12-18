#!/usr/bin/env node
// scripts/check-links.mjs — every file reference from docs/examples must exist.
// Catches the most reader-hostile defect: an example that imports a module nobody shipped.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const files = []
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (['node_modules', '.git', 'runs'].includes(e.name)) continue
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (e.name.endsWith('.md')) files.push(p)
  }
}
walk(ROOT)

const problems = []
const add = (from, ref, why) => problems.push({ from: path.relative(ROOT, from), ref, why })

for (const f of files) {
  const src = fs.readFileSync(f, 'utf8')
  const rel = path.relative(ROOT, f)

  // relative markdown links → *.md
  for (const m of src.matchAll(/\]\(([^)\s]+\.md)(?:#[^)]*)?\)/g)) {
    if (/^https?:/.test(m[1])) continue
    if (!fs.existsSync(path.resolve(path.dirname(f), m[1]))) add(f, m[1], 'markdown link target missing')
  }
  // repo-relative package paths
  for (const m of src.matchAll(/\b((?:packages|scripts|examples|docs|tools)\/[\w./-]+\.(?:mjs|json|md))/g)) {
    if (!fs.existsSync(path.join(ROOT, m[1]))) add(f, m[1], 'repo path does not exist')
  }
  // relative import specifiers inside code samples: ../../packages/... or ./x.mjs
  for (const m of src.matchAll(/from\s+['"]((?:\.{1,2}\/)+[\w./-]+\.mjs)['"]/g)) {
    const t = path.resolve(path.dirname(f), m[1])
    if (!fs.existsSync(t)) add(f, m[1], 'import target missing from this file')
  }
  // bare package import of our own bin
  if (/packages\/cli\/bin\/cli\.mjs/.test(src) && !fs.existsSync(path.join(ROOT, 'packages/cli/bin/cli.mjs'))) {
    add(f, 'packages/cli/bin/cli.mjs', 'cli entry missing')
  }
  void rel
}

const seen = new Set()
const unique = problems.filter((p) => { const k = p.from + '|' + p.ref; if (seen.has(k)) return false; seen.add(k); return true })
for (const p of unique) console.log('❌ ' + p.from + ' → ' + p.ref + '  (' + p.why + ')')
console.log('\n扫描 ' + files.length + ' 个 md，失效引用 ' + unique.length + ' 条')
process.exit(unique.length ? 1 : 0)
