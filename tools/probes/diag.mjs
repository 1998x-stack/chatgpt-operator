import { jsInTab, execAsync, tabs } from '../../core/src/chrome.mjs'
const tb = await tabs()
console.log(tb.list.filter((x) => x.url.includes('chatgpt')).map((x) => x.n + ' ' + x.url.slice(0, 95)).join('\n'))
const recent = tb.list.find((x) => /chatgpt\.com\/c\//.test(x.url) && x.url !== '')
const tab = process.argv[2] === 'recent' && recent ? recent : tb.list.find((x) => x.url.includes('chatgpt.com') && !x.url.includes('/c/')) || recent
console.log('\ninspect #' + tab.n + ' ' + tab.url)
console.log('--- body tail ---')
console.log(String(await jsInTab(tab.n, 'document.body.innerText.slice(-700)')).trim().slice(0, 900))
console.log('--- conv fetch ---')
try {
  const r = await execAsync(tab.n, `(async () => {
    const s = await fetch('/api/auth/session', { credentials: 'include' }).then(r => r.json())
    const id = location.pathname.split('/c/').pop().split('?')[0]
    const res = await fetch('/backend-api/conversation/' + id, { headers: { Authorization: 'Bearer ' + s.accessToken } })
    const txt = await res.text()
    return { id, http: res.status, ct: res.headers.get('content-type'), bytes: txt.length, head: txt.slice(0, 160) }
  })()`, { tries: 60, gap: 500 })
  console.log(JSON.stringify(r, null, 1))
} catch (e) { console.log('ERR ' + e.message) }
