import { findTab, execAsync, tabs } from '../../core/src/chrome.mjs'
const conv = process.argv[2]
let t = await tabs()
let hit = t.list.find((x) => x.url.includes('chatgpt.com'))
if (!hit) { console.log('NO_CHATGPT_TAB'); process.exit(0) }
const r = await execAsync(hit.n, `(async () => {
  const s = await fetch('/api/auth/session',{credentials:'include'}).then(r=>r.json())
  const c = await fetch('/backend-api/conversation/' + ${JSON.stringify(conv)}, { headers: { Authorization: 'Bearer ' + s.accessToken } }).then(r=>r.json())
  const msgs = (c.mapping?Object.values(c.mapping):[]).map(m=>m&&m.message).filter(Boolean)
  const asst = msgs.filter(m=>m.author&&m.author.role==='assistant').pop()||{}
  const parts = (asst.content&&asst.content.parts)||[]
  const text = parts.map(p=>typeof p==='string'?p:'').join('\n')
  return { title: c.title, len: text.length, tail: text.slice(-2200), tools: msgs.filter(m=>m.author&&m.author.role==='tool').length }
})()`, { tries: 120, gap: 500 })
console.log('title:', r.title, '| assistant chars:', r.len, '| tool msgs:', r.tools)
console.log('--- 交付消息尾部 ---')
console.log(r.tail)
