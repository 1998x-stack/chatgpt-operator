// probes/artifact-path.mjs — 取产物并登记账本（手工路径也能通过 verify）
import fs from 'node:fs'
import path from 'node:path'
import { findTab, openTab, activateTab, closeTab, jsInTab, sleep } from '../../core/src/chrome.mjs'
import { saveArtifact } from '../../core/src/operator.mjs'
import { loadManifest, saveManifest } from '../../core/src/batch.mjs'

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const argv = process.argv.slice(2)
const flag = (k, d) => { const i = argv.indexOf('--' + k); if (i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--')) return argv[i + 1]; const h = argv.find((a) => a.startsWith('--' + k + '=')); return h ? h.slice(k.length + 3) : d }
const convId = flag('conv', '')
if (!convId) { console.log('缺少 --conv'); process.exit(2) }
const outName = flag('out', convId + '.pdf')

let tab = await findTab(convId)
let created = null
if (!tab) {
  created = await openTab('https://chatgpt.com/c/' + convId)
  await activateTab(created.n)
  for (let i = 0; i < 15; i++) { await sleep(1200); if (String(await jsInTab(created.n, 'document.readyState')).trim() === 'complete') break }
  tab = await findTab(convId)
}
if (!tab) { console.log('TAB_GONE'); process.exit(3) }

let r
try { r = await saveArtifact(tab.n, path.join(root, 'runs', outName)) }
finally { if (created) await closeTab(created) }

const mp = path.join(root, 'runs', 'manifest.json')
const manifest = loadManifest(mp)
let entry = (manifest.items || []).find((i) => i.convId === convId)
if (!entry) { entry = { id: convId, convId, sentAt: new Date().toISOString(), via: 'manual' }; manifest.items.push(entry) }
entry.artifact = { isPdf: r.isPdf, pages: r.pages, bytes: r.bytes, file: path.relative(root, r.file) }
entry.verdict = r.isPdf && r.pages >= 4 ? 'done' : 'error'
entry.lastAction = { action: entry.verdict === 'done' ? 'done' : 'retry-artifact', reason: 'manual-artifact-path' }
saveManifest(mp, manifest)

console.log(JSON.stringify({ file: path.relative(root, r.file), bytes: r.bytes, pages: r.pages, isPdf: r.isPdf, pageCounts: r.pageCounts, verdict: entry.verdict }, null, 1))
if (!r.isPdf) {
  console.log('\n❌ 拿到的不是 PDF。下一步（按顺序试）：')
  console.log('  1) 该轮可能没产出文件 → 看 SEND/回复里有没有 sandbox 链接')
  console.log('  2) 一轮多文件 → 候选不唯一，需要人工指定 arguments（ESTUARY_AMBIGUOUS）')
  console.log('  3) 生成不足（页数 < policy.minPages）→ 改 prompt 在新会话重发，不要重试脚本')
}
process.exit(r.isPdf ? 0 : 1)