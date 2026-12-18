// probes/mn/gate.mjs — 批次门禁：分支是否存在、diff 是否覆盖 expected、PR 是否出现
// 用法: node probes/mn/gate.mjs --batch <batchId> [--queue runs/mn-queue.json]
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')
const argv = process.argv.slice(2)
const flag = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d }
const queuePath = path.resolve(root, flag('queue', 'runs/mn-queue.json'))
const queue = JSON.parse(fs.readFileSync(queuePath, 'utf8'))
const batchId = flag('batch', queue.batches[0].batchId)
const batch = queue.batches.find((b) => b.batchId === batchId)
if (!batch) { console.log('批次不存在: ' + batchId); process.exit(2) }
const repo = flag('repo', queue.repo || process.env.NOTES_REPO || 'notes-repo')
const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })

const r = { batchId, branch: batch.branch, expected: batch.expected.length }
try {
  git('fetch', '--quiet', 'origin', batch.branch)
  r.branchExists = true
  const head = git('rev-parse', 'origin/' + batch.branch).trim()
  r.head = head.slice(0, 9)
  const changed = git('diff', '--name-only', 'origin/main...origin/' + batch.branch).split('\n').filter(Boolean)
  r.changed = changed.length
  const expectedSet = new Set(batch.expected)
  const changedSet = new Set(changed)
  r.covered = batch.expected.filter((p) => changedSet.has(p)).length
  r.missing = batch.expected.filter((p) => !changedSet.has(p))
  r.unexpected = changed.filter((p) => !expectedSet.has(p))
  // 边界：diff 里不许出现样式/数据/配置路径
  // 允许的新增只有 png/fig-NN.png；其它非 expected 的改动一律算越界
  const figRe = /\/png\/fig-\d{2}\.png$/
  const allowedExtra = (p) => figRe.test(p)
  const forbidden = changed.filter((p) => !p.startsWith('notes/') || /(^|\/)(profiles\.json|schemas\/|data\/|tools\/)/.test(p) || (!expectedSet.has(p) && !allowedExtra(p)))
  r.forbiddenChanges = forbidden
  r.verdict = r.forbiddenChanges.length ? 'BOUNDARY_VIOLATION'
    : (r.missing.length === 0 ? 'DONE' : (r.covered > 0 ? 'PARTIAL' : 'EMPTY'))
} catch (e) {
  r.branchExists = false
  r.verdict = 'PR_MISSING'
  r.detail = String(e.message || e).split('\n')[0].slice(0, 120)
}
r.gatePass = r.verdict === 'DONE'
console.log(JSON.stringify(r, null, 1))
process.exit(r.gatePass ? 0 : 1)