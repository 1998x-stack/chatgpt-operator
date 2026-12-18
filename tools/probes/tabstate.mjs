import { tabs, findTab, jsInTab } from '../../core/src/chrome.mjs'
const t = await tabs()
console.log(t.list.filter(x => /soulflare|chatgpt/.test(x.url)).map(x => x.n + ' ' + x.url.slice(0, 110)).join('\n'))
console.log('active=' + t.active)
const hit = await findTab(process.argv[2] || '6b235d7d-31dc')
if (hit) {
  console.log('href: ' + String(await jsInTab(hit.n, 'location.href')).trim())
  const cnt = String(await jsInTab(hit.n, 'performance.getEntriesByType("resource").filter(function(e){return e.name.indexOf("/backend-api/estuary/content?id=file_")>=0}).length')).trim()
  console.log('estuary entries: ' + cnt)
  const hasPreview = String(await jsInTab(hit.n, 'document.querySelectorAll("button").length')).trim()
  console.log('buttons: ' + hasPreview)
}
