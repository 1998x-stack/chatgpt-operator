import fs from 'node:fs'
import path from 'node:path'
import { jsInTab, findTab, activateTab, sleep } from '../../core/src/chrome.mjs'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const [hrefPart, outName] = process.argv.slice(2)
const tab = await findTab(hrefPart)
await activateTab(tab.n)
let s = {}
for (let i = 0; i < 10; i++) {
  s = JSON.parse(String(await jsInTab(tab.n, 'JSON.stringify({ready:document.readyState,body:document.body.innerText.length,ce:document.querySelectorAll("[contenteditable=true]").length,vis:document.visibilityState})')).trim())
  console.log(i + ' ' + JSON.stringify(s))
  if (s.ready === 'complete' && s.ce > 0) break
  await sleep(1500)
}
const js = fs.readFileSync(path.join(root, 'probes/_census.js.txt'), 'utf8')
const raw = String(await jsInTab(tab.n, js))
fs.writeFileSync(path.join(root, 'inventory', outName + '.json'), raw)
const o = JSON.parse(raw)
console.log('total=' + o.total)
for (const [k, v] of Object.entries(o.byRegion)) console.log('  ' + k + ' (' + v.length + ')')
