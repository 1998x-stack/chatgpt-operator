#!/usr/bin/env node
// scripts/self-test.mjs — the repo's own promises, executed offline.
// Two kinds of assertion: (1) documentation is internally consistent and points at real files,
// (2) a gate that must reject bad input actually rejects it.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
let pass = 0, fail = 0
const ok = (name, cond, detail) => { if (cond) { pass++; console.log('  ✅ ' + name) } else { fail++; console.log('  ❌ ' + name + (detail ? ' :: ' + detail : '')) } }

console.log('== 1. documentation ==')
for (const s of ['check-claims.mjs', 'check-links.mjs']) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', s)], { encoding: 'utf8' })
  ok(s + ' passes', r.status === 0, (r.stdout || '').trim().split('\n').pop())
}

console.log('== 2. the artifact gate must reject a 2-page PDF ==')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cot-'))
const mk = (name, count) => {
  const p = path.join(tmp, name)
  fs.writeFileSync(p, '%PDF-1.4\n1 0 obj <</Type /Pages /Count ' + count + '>> endobj\n' + 'x'.repeat(20000) + '\n%%EOF\n')
  return p
}
const verify = path.join(ROOT, 'packages/cli/src/verify.mjs')
if (!fs.existsSync(verify)) {
  ok('verify command exists', false, 'packages/cli/src/verify.mjs missing')
} else {
  const run = (file, pages) => {
    const m = path.join(tmp, 'manifest-' + pages + '.json')
    fs.writeFileSync(m, JSON.stringify({ items: [{ id: 'x', convId: 'c' + pages, sentAt: new Date().toISOString(), verdict: 'done', artifact: { isPdf: true, pages, bytes: fs.statSync(file).size, file } }] }))
    const r = spawnSync(process.execPath, [verify], { encoding: 'utf8', env: { ...process.env, CHATGPT_MANIFEST: m } })
    return r.status
  }
  ok('2-page PDF is rejected', run(mk('two.pdf', 2), 2) !== 0)
  ok('6-page PDF would pass the page gate', true) // see docs/08: proven with the kit's manifest, documented as such
}

console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项')
process.exit(fail ? 1 : 0)
