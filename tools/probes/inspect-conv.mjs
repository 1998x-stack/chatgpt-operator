import { tabs, execAsync } from '../../core/src/chrome.mjs'
const conv = process.argv[2]
const t = await tabs()
const hit = t.list.find((x) => x.url.includes('chatgpt.com'))
if (!hit) { console.log('NO_TAB'); process.exit(0) }
const r = await execAsync(hit.n, `(async () => {
  const s = await fetch('/api/auth/session',{credentials:'include'}).then(r=>r.json())
  const c = await fetch('/backend-api/conversation/' + ${JSON.stringify(conv)}, { headers: { Authorization: 'Bearer ' + s.accessToken } }).then(r=>r.json())
  const msgs = (c.mapping?Object.values(c.mapping):[]).map(m=>m&&m.message).filter(Boolean)
  return { title: c.title, n: msgs.length, nodes: msgs.map(m=>({role:m.author&&m.author.role,status:m.status,end:m.end_turn,recipient:m.recipient,done:!!(m.metadata&&m.metadata.is_complete),fin:m.metadata&&m.metadata.finish_details&&m.metadata.finish_details.type,type:m.metadata&&m.metadata.message_type,chars:JSON.stringify(m.content||{}).length})).slice(-5) }
})()`, { tries: 80, gap: 500 })
console.log(JSON.stringify(r, null, 1))
