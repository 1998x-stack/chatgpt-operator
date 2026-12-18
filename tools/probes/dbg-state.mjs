import { tabs, jsInTab, execAsync } from '../../core/src/chrome.mjs'
const t = await tabs()
const tab = t.list.find((x) => x.url.includes('chatgpt.com/c/'))
const js = `(async () => {
  const log = []
  const s = await fetch('/api/auth/session', { credentials: 'include' }).then(r => r.json())
  log.push('token:' + !!s.accessToken)
  const res = await fetch('/backend-api/conversation/6b235d7d-31dc-83ea-af80-a10062e55302', { headers: { Authorization: 'Bearer ' + s.accessToken } })
  log.push('http:' + res.status)
  const c = await res.json()
  log.push('json:' + Object.keys(c).length)
  const msgs = (c.mapping ? Object.values(c.mapping) : []).map(m => m && m.message).filter(Boolean)
  log.push('msgs:' + msgs.length)
  const last = msgs[msgs.length - 1]
  const text = last && last.content && (last.content.parts || []).join('\n')
  log.push('text:' + (text ? text.length : 0))
  return { log, running: msgs.some(m => m.status === 'in_progress'), text: String(text || '').slice(-300) }
})()`
try {
  const r = await execAsync(tab.n, js, { tries: 60, gap: 500 })
  console.log(JSON.stringify(r, null, 1).slice(0, 1500))
} catch (e) {
  console.log('ERR ' + e.message)
  console.log('slot dump: ' + String(await jsInTab(tab.n, 'JSON.stringify(Object.keys(window).filter(function(k){return k.indexOf("__v_")===0}))')).trim())
}
