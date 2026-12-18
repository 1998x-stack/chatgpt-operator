import { tabs, findTab, jsInTab } from '../../core/src/chrome.mjs'
const t = await tabs()
console.log('tabs=' + t.list.length + ' urls=' + JSON.stringify(t.list.map((x) => x.url.slice(0, 52))))
const id = process.argv[2]
const hit = t.list.find((x) => x.url.includes('chatgpt.com'))
if (!hit) { console.log('没有 chatgpt 标签页（批量驱动的 control tab 可能已被关闭）'); process.exit(0) }
const raw = String(await jsInTab(hit.n, `(function(){
  var out = { note: 'sync probe only' }
  try {
    out.estuary = performance.getEntriesByType('resource').filter(function(e){return e.name.indexOf('/backend-api/estuary/content?id=file_')>=0}).length
  } catch (e) { out.err = String(e) }
  out.bodyLen = document.body.innerText.length
  out.tail = document.body.innerText.slice(-120)
  return JSON.stringify(out)
})()`)).trim()
console.log(JSON.stringify(JSON.parse(raw), null, 1).slice(0, 700))
