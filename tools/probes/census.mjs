// probes/census.mjs — 枚举一个页面上的所有可交互元素，按区域分组落盘
// 用法: node probes/census.mjs <href片段|"landing"> <输出名>
import fs from 'node:fs'
import path from 'node:path'
import { jsInTab, findTab, osa, sleep, tabs } from '../../core/src/chrome.mjs'

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const target = process.argv[2]
const name = process.argv[3] || 'surface'
const projectUrl = 'https://chatgpt.com/g/g-p-6b2356162c9c81919685d1490b6ce0e6/project'

let tab = target === 'landing' ? null : await findTab(target)
if (!tab) {
  const t = await tabs()
  tab = target === 'landing'
    ? (t.list.find((x) => x.url === projectUrl) || null)
    : t.list.find((x) => x.url.includes(target))
  if (!tab && target === 'landing') {
    await osa(['-e', `tell application "Google Chrome" to tell front window
make new tab at end of tabs with properties {URL:"${projectUrl}"}
return count of tabs
end tell`])
    await sleep(5000)
    const t2 = await tabs()
    tab = t2.list.filter((x) => x.url.startsWith(projectUrl)).pop()
  }
}
if (!tab) { console.log('TAB_NOT_FOUND'); process.exit(1) }
const js = fs.readFileSync(path.join(root, 'probes/_census.js.txt'), 'utf8')
const raw = await jsInTab(tab.n, js, 120000)
const out = path.join(root, 'inventory', name + '.json')
fs.writeFileSync(out, raw)
const obj = JSON.parse(raw)
const regions = Object.entries(obj.byRegion).map(([k, v]) => k + ' (' + v.length + ')')
console.log('tab #' + tab.n + ' ' + obj.href.slice(0, 90))
console.log('total=' + obj.total + ' regions=' + regions.length)
console.log(regions.join('\n'))
console.log('→ ' + path.relative(root, out))
