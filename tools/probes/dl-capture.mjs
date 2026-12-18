// probes/dl-capture.mjs — 抓「下载文件」按钮真正发出的请求 URL
// 思路：先给 fetch/XHR/anchor/button 打桩，再用【真实 Enter】激活按钮（可信手势）
import fs from 'node:fs'
import path from 'node:path'
import { jsInTab, findTab, activateTab, isFrontmost, trustedKey, sleep, osa } from '../../core/src/chrome.mjs'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const patch = fs.readFileSync(path.join(root, 'probes/_patch.js.txt'), 'utf8')
const tab = await findTab(process.argv[2])
if (!tab) { console.log('TAB_NOT_FOUND'); process.exit(1) }
console.log('patched:', (await jsInTab(tab.n, patch)).trim())
const FOCUS = "JSON.stringify((function(){var bs=[].slice.call(document.querySelectorAll('button')).filter(function(b){return /下载文件|Download file/.test(b.getAttribute('aria-label')||'')});if(!bs.length)return{ok:false};var b=bs[bs.length-1];b.scrollIntoView({block:'center'});b.focus();return{ok:true,active:document.activeElement===b,aria:b.getAttribute('aria-label')}})())"
console.log('focus:', (await jsInTab(tab.n, FOCUS)).trim())
await activateTab(tab.n)
console.log('frontmost=' + await isFrontmost())
await sleep(400)
await trustedKey(36)
await sleep(3000)
console.log('captured:', (await jsInTab(tab.n, 'JSON.stringify(window.__cap||[])')).trim())
await activateTab(tab.n)
await trustedKey(49)
await sleep(2500)
console.log('captured after space:', (await jsInTab(tab.n, 'JSON.stringify(window.__cap||[])')).trim())
