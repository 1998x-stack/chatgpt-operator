import { jsInTab, findTab, sleep } from '../../core/src/chrome.mjs'
const tab = await findTab('g-p-6b2356162c9c81919685d1490b6ce0e6/project')
if (!tab) { console.log('no landing tab'); process.exit(0) }
for (let i = 0; i < 6; i++) {
  const s = JSON.parse(String(await jsInTab(tab.n, 'JSON.stringify({ready:document.readyState,body:document.body.innerText.length,ce:document.querySelectorAll("[contenteditable=true]").length,btns:document.querySelectorAll("button").length,href:location.href})')).trim())
  console.log(i + ' ' + JSON.stringify(s))
  if (s.ce > 0) break
  await sleep(2000)
}
