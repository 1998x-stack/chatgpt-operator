// probes/mn/sync.mjs — 以远端分支为准，核对哪些批次真的完成了（合并/推送状态），输出剩余队列
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')
const q = JSON.parse(fs.readFileSync(path.join(root, 'runs/mn-queue.json'), 'utf8'))
const out = execFileSync('git', ['ls-remote', 'https://github.com/1998x-stack/math-notes.git', 'refs/heads/opt/*'], { encoding: 'utf8' })
const branches = new Set(out.split('\n').filter(Boolean).map((l) => l.split(/\s+/)[1].replace('refs/heads/', '')))
const res = { done: [], partial: [], empty: [], noBranch: [], apiBlocked: false }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
for (const b of q.batches) {
  if (!branches.has(b.branch)) { res.noBranch.push(b.batchId); continue }
  if (res.apiBlocked) { res.partial.push(b.batchId); continue }
  const r = await fetch('https://api.github.com/repos/1998x-stack/math-notes/compare/main...' + b.branch, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'mn-sync' } })
  if (r.status === 403 || r.status === 429) { res.apiBlocked = true; console.log('API 限流，停止在线核对（status ' + r.status + '）'); res.partial.push(b.batchId); continue }
  if (r.status !== 200) { res.noBranch.push(b.batchId); continue }
  const j = await r.json()
  const files = (j.files || []).map((f) => f.filename)
  const covered = b.expected.filter((p) => files.includes(p)).length
  if (covered === b.expected.length) res.done.push(b.batchId)
  else if (covered > 0) res.partial.push(b.batchId)
  else res.empty.push(b.batchId)
  await sleep(250)
}
const remaining = q.batches.filter((b) => !res.done.includes(b.batchId))
const save = { generatedAt: new Date().toISOString(), done: res.done.length, partial: res.partial.length, empty: res.empty.length, noBranch: res.noBranch.length, apiBlocked: res.apiBlocked, remainingBatches: remaining.map((b) => b.batchId) }
fs.writeFileSync(path.join(root, 'runs/mn-sync.json'), JSON.stringify(save, null, 1))
fs.writeFileSync(path.join(root, 'runs/mn-queue-remaining.json'), JSON.stringify({ ...q, batches: remaining, totals: { ...q.totals, batches: remaining.length } }, null, 1))
console.log(JSON.stringify({ done: res.done.length, partial: res.partial.length, empty: res.empty.length, noBranch: res.noBranch.length, remaining: remaining.length, topics: remaining.length * 10, files: remaining.reduce((a, b) => a + b.expected.length, 0), apiBlocked: res.apiBlocked }, null, 1))
