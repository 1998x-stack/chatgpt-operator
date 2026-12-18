import { tabs, jsInTab } from '../../core/src/chrome.mjs'
import { execAsync } from '../../core/src/chrome.mjs'
const t = await tabs()
const tab = t.list.find((x) => x.url.includes('chatgpt.com/c/'))
console.log('tab #' + tab.n + ' ' + tab.url.slice(0, 60))
const t0 = Date.now()
const js = `(async () => {
  const s = await fetch('/api/auth/session', { credentials: 'include' }).then(r => r.json())
  const t1 = Date.now()
  const res = await fetch('/backend-api/conversation/6b235d7d-31dc-83ea-af80-a10062e55302', { headers: { Authorization: 'Bearer ' + s.accessToken } })
  const text = await res.text()
  return { status: res.status, bytes: text.length, fetchMs: Date.now() - t1 }
})()`
try {
  console.log(JSON.stringify(await execAsync(tab.n, js, { tries: 240, gap: 500 })))
} catch (e) { console.log('ERR ' + e.message) }
console.log('total ms=' + (Date.now() - t0))
