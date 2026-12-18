// probes/oracle.mjs — 「这一轮到底在不在跑」的状态神谕：DOM 信号 vs 后端会话状态
import fs from 'node:fs'
import path from 'node:path'
import { execAsync, findTab } from '../../core/src/chrome.mjs'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const js = fs.readFileSync(path.join(root, 'probes/_oracle.js.txt'), 'utf8')
const targets = process.argv.slice(2)
for (const t of targets) {
  const tab = await findTab(t)
  if (!tab) { console.log(t + ' TAB_NOT_FOUND'); continue }
  const r = await execAsync(tab.n, js, { tries: 60, gap: 500 })
  console.log('=== ' + t + ' (tab #' + tab.n + ') ===')
  console.log('DOM  ' + JSON.stringify(r.dom))
  console.log('API  ' + JSON.stringify({ status: r.api.status, msgCount: r.api.msgCount, latencyMs: r.api.latencyMs, http: r.api.httpStatus, title: r.api.title, error: r.api.error }))
  for (const m of (r.api.messages || [])) console.log('     ' + JSON.stringify(m))
}
