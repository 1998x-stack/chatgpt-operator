import { findTab, jsInTab } from '../../core/src/chrome.mjs'
const tab = await findTab(process.argv[2] || 'chatgpt.com/c/')
console.log('tab #' + tab.n + ' ' + tab.url.slice(0, 70))
const INSTRUMENTED = `window.__steps = [];
(async () => {
  const S = (m) => { window.__steps.push(m + ' @' + Date.now() % 100000) }
  S('start')
  const s = await fetch('/api/auth/session', { credentials: 'include' }).then(r => r.json())
  S('token ' + !!s.accessToken)
  const res = await fetch('/backend-api/conversation/6b235d7d-31dc-83ea-af80-a10062e55302', { headers: { Authorization: 'Bearer ' + s.accessToken } })
  S('http ' + res.status)
  const c = await res.json()
  S('json keys ' + Object.keys(c).length)
  const msgs = (c.mapping ? Object.values(c.mapping) : []).map(m => m && m.message).filter(Boolean)
  S('msgs ' + msgs.length)
  const nodes = msgs.map(m => ({ id: m.id, role: m.author && m.author.role, status: m.status, end: m.end_turn }))
  S('nodes')
  const last = msgs[msgs.length - 1]
  const txt = String((last && last.content && (last.content.parts || []).join('\\n')) || '').slice(-8000)
  S('text ' + txt.length)
  window.__out = { ok: 1, running: nodes.some(function (x) { return x.status === 'in_progress' }), n: msgs.length, tail: txt.slice(-150) }
  S('done')
})().catch(e => { window.__steps.push('ERR ' + e.message) })
'started'`
console.log('inject: ' + String(await jsInTab(tab.n, INSTRUMENTED)).trim())
for (let i = 0; i < 12; i++) {
  await new Promise(r => setTimeout(r, 1500))
  const steps = String(await jsInTab(tab.n, 'JSON.stringify(window.__steps||[])')).trim()
  const out = String(await jsInTab(tab.n, 'JSON.stringify(window.__out||null)')).trim()
  console.log(i + ' steps=' + steps.slice(0, 300) + ' out=' + out.slice(0, 200))
  if (out !== 'null') break
}
