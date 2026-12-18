// probes/recheck-artifact.mjs — R7 专项复测（不发送任何消息，只测产物面）
import fs from 'node:fs'
import path from 'node:path'
import { jsInTab, execAsync, findTab, activateTab, sleep, openTab } from '../../core/src/chrome.mjs'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const CONV = process.argv[2] || '6b235d7d-31dc-83ea-af80-a10062e55302'
const rec = (id, claim, observed, verdict) => console.log([id, verdict, claim, '→', observed].join(' | '))
const out = {}

let tab = await findTab(CONV)
if (!tab) {
  const t = await openTab('https://chatgpt.com/c/' + CONV)
  await activateTab(t.n)
  for (let i = 0; i < 15; i++) { await sleep(1500); if (String(await jsInTab(t.n, 'document.readyState')).trim() === 'complete' && String(await jsInTab(t.n, 'location.origin')).trim() === 'https://chatgpt.com') break }
  tab = await findTab(CONV)
}
if (!tab) { console.log('TAB_MISSING'); process.exit(2) }
await activateTab(tab.n)
await sleep(1200)
const origin = String(await jsInTab(tab.n, 'location.origin')).trim()
console.log('tab #' + tab.n + ' origin=' + origin)

// A) 打桩 + 完整指针序列点击「下载文件」
await jsInTab(tab.n, `(function(){
  window.__cap = []
  var of = window.fetch; window.fetch = function(a){ try{ window.__cap.push('FETCH '+String(typeof a==='string'?a:(a&&a.url))) }catch(e){}; return of.apply(this, arguments) }
  var oo = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function(m,u){ try{ window.__cap.push('XHR '+u) }catch(e){}; return oo.apply(this, arguments) }
  var oc = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function(){ try{ window.__cap.push('ANCHOR '+this.href) }catch(e){}; return oc.apply(this, arguments) }
  return 'patched'
})()`)
const clicked = String(await jsInTab(tab.n, `(function(){
  var bs=[].slice.call(document.querySelectorAll('button')).filter(function(b){return /下载文件|Download file/.test(b.getAttribute('aria-label')||'')})
  if(!bs.length) return 'no-button'
  var b=bs[bs.length-1], r=b.getBoundingClientRect()
  var o={bubbles:true,cancelable:true,composed:true,clientX:r.left+r.width/2,clientY:r.top+r.height/2,button:0,buttons:1,pointerId:1,pointerType:'mouse',isPrimary:true}
  ;['pointerover','pointerenter','pointerdown','mousedown','pointerup','mouseup','click'].forEach(function(t){ b.dispatchEvent(t.indexOf('pointer')===0?new PointerEvent(t,o):new MouseEvent(t,o)) })
  return 'dispatched'
})()`)).trim()
await sleep(2500)
const cap = String(await jsInTab(tab.n, 'JSON.stringify(window.__cap||[])')).trim()
out.downloadClick = { clicked, captured: cap }
rec('R7a', '打桩后合成点击下载 → 捕获不到任何请求', 'clicked=' + clicked + ' captured=' + cap, (cap === '[]' || cap === '') ? 'CONFIRMED' : 'REFUTED')

// B) 预览面板 → performance 里的 estuary URL
let urls = JSON.parse(String(await jsInTab(tab.n, 'JSON.stringify(performance.getEntriesByType("resource").filter(function(e){return e.name.indexOf("/backend-api/estuary/content?id=file_")>=0}).map(function(e){return e.name}))')).trim())
out.estuaryBeforeClick = urls.length
if (!urls.length) {
  await jsInTab(tab.n, 'JSON.stringify((function(){var bs=[].slice.call(document.querySelectorAll("button")).filter(function(b){return /的预览|preview/i.test(b.getAttribute("aria-label")||"")});if(bs.length)bs[bs.length-1].click();return bs.length})())')
  for (let i = 0; i < 10; i++) {
    await sleep(1500)
    urls = JSON.parse(String(await jsInTab(tab.n, 'JSON.stringify(performance.getEntriesByType("resource").filter(function(e){return e.name.indexOf("/backend-api/estuary/content?id=file_")>=0}).map(function(e){return e.name}))')).trim())
    if (urls.length) break
  }
}
out.estuaryUrls = urls.map((u) => u.replace(/sig=[^&]+/, 'sig=<REDACTED>'))
rec('R7b', '打开预览后 performance 出现 estuary 签名 URL', 'count=' + urls.length + ' 例=' + (urls[0] ? urls[0].slice(0, 80) : ''), urls.length ? 'CONFIRMED' : 'REFUTED')

// C) 页面内 fetch 真实字节 + 页数（max /Count）
if (urls.length) {
  const u = urls[urls.length - 1]
  const meta = await execAsync(tab.n, `(async () => {
    const r = await fetch(${JSON.stringify(u)}, { credentials: 'include' })
    const b = await r.arrayBuffer()
    const u8 = new Uint8Array(b)
    const head = new TextDecoder().decode(u8.slice(0, 5))
    // 把前 512KB 文本化找 /Count（足够覆盖交叉引用前的页树；不够就靠 Node 侧再算）
    const txt = new TextDecoder('latin1').decode(u8.slice(0, Math.min(u8.length, 700000)))
    const counts = []
    const re = /\\/Count\\s+(\\d+)/g
    let m
    while ((m = re.exec(txt))) counts.push(Number(m[1]))
    return { status: r.status, type: r.headers.get('content-type'), bytes: b.byteLength, head, counts: counts.slice(0, 12), maxCount: counts.length ? Math.max.apply(null, counts) : 0 }
  })()`, { tries: 240, gap: 500 })
  out.fetch = meta
  rec('R7c', '页面内 fetch 得到真实 PDF 字节', JSON.stringify({ status: meta.status, type: meta.type, bytes: meta.bytes, head: meta.head }), meta.head === '%PDF-' ? 'CONFIRMED' : 'REFUTED')
  const undercount = meta.counts.length > 1 && meta.counts[0] !== meta.maxCount
  rec('R7d', '页数以 max(/Count) 为准（首匹配会少算）', 'counts=' + JSON.stringify(meta.counts) + ' max=' + meta.maxCount, undercount ? 'CONFIRMED' : (meta.counts.length > 1 ? 'NO_UNDERCOUNT_OBSERVED' : 'INCONCLUSIVE'))
}
fs.writeFileSync(path.join(root, 'inventory', 'recheck-artifact.json'), JSON.stringify(out, null, 1))
