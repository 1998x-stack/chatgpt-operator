// probes/verify.mjs — 断言式验收（对齐 playbook）：manifest 里每一条都要有会话 + 真实 PDF 字节
// 退出码 0 = 全通过；任何一条不满足即非零
import fs from 'node:fs'
import path from 'node:path'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const manifestPath = process.env.CHATGPT_MANIFEST || path.join(root, 'runs', 'manifest.json')
if (!fs.existsSync(manifestPath)) { console.log('没有 runs/manifest.json'); process.exit(2) }
const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
const job = (() => { try { return JSON.parse(fs.readFileSync(path.join(root, 'job.json'), 'utf8')) } catch { return {} } })()
const minPages = (job.policy && job.policy.minPages) || 6
const minBytes = (job.policy && job.policy.minBytes) || 20000
const expect = Number((process.argv.find((a) => a.startsWith('--expect=')) || '').split('=')[1] || 0)
const items = m.items || []
const problems = []
let okCount = 0

for (const it of items) {
  const p = []
  if (!it.convId) p.push('无 convId')
  if (!it.sentAt) p.push('无 sentAt')
  if (it.verdict !== 'done') p.push('verdict=' + it.verdict + '（' + ((it.lastAction && it.lastAction.reason) || '无 reason') + '）')
  const a = it.artifact || {}
  if (!a.file) p.push('无产物路径')
  else {
    const f = path.isAbsolute(a.file) ? a.file : path.join(root, a.file)
    if (!fs.existsSync(f)) p.push('产物文件不存在')
    else {
      const buf = fs.readFileSync(f)
      const head = buf.slice(0, 5).toString('latin1')
      if (head !== '%PDF-') p.push('不是 PDF（head=' + JSON.stringify(head) + '）')
      const counts = [...buf.toString('latin1').matchAll(/\/Count\s+(\d+)/g)].map((x) => Number(x[1]))
      const pages = counts.length ? Math.max(...counts) : 0
      if (pages < minPages) p.push('页数不足: ' + pages + ' < ' + minPages)
      if (buf.length < minBytes) p.push('体积可疑: ' + buf.length + ' < ' + minBytes)
      if (pages !== (a.pages || 0)) p.push('登记页数(' + a.pages + ')与实测(' + pages + ')不符')
      if (buf.length !== (a.bytes || 0)) p.push('登记体积(' + a.bytes + ')与实测(' + buf.length + ')不符')
    }
  }
  if (p.length) problems.push({ id: it.id, p })
  else okCount++
}

// 交叉检查：manifest 里不应有重复 id
const ids = items.map((i) => i.id)
if (new Set(ids).size !== ids.length) problems.push({ id: '(manifest)', p: ['存在重复 id'] })

if (expect && items.length !== expect) problems.push({ id: '(manifest)', p: ['条目数 ' + items.length + ' != expect ' + expect] })
const convIds = items.map((i) => i.convId).filter(Boolean)
if (new Set(convIds).size !== convIds.length) problems.push({ id: '(manifest)', p: ['convId 重复'] })
console.log('条目 ' + items.length + '，通过 ' + okCount + '，问题 ' + problems.length + '（阈值 pages>=' + minPages + ' bytes>=' + minBytes + '）')
for (const x of problems) console.log('  ✗ ' + x.id + ' :: ' + x.p.join(' / '))
console.log(problems.length ? '❌ 验收未通过' : '✅ 验收通过（每条都有会话、真 PDF、页数与体积一致）')
process.exit(problems.length ? 1 : 0)