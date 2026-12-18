// probes/recheck-oracle.mjs — R6 重做版：先断言前置条件，再采样，再判定
import fs from 'node:fs'
import path from 'node:path'
import { jsInTab, execAsync, tabs, findTab, activateTab, isFrontmost, trustedKey, sleep, openTab } from '../../core/src/chrome.mjs'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const SEL = '.ProseMirror[contenteditable="true"], #prompt-textarea'
const out = { pre: {}, samples: [], verdicts: {} }

// 0) 前置：找一个新聊天 tab（没有就开一个）
let tb = await tabs()
let chat = tb.list.find((x) => /^https:\/\/chatgpt\.com\/?(\?.*)?$/.test(x.url)) || tb.list.find((x) => x.url.includes('chatgpt.com') && !x.url.includes('/c/'))
if (!chat) { const t = await openTab('https://chatgpt.com/'); chat = t }
await activateTab(chat.n)
const tok = await execAsync(chat.n, `(async () => { const s = await fetch('/api/auth/session', { credentials: 'include' }).then(r => r.json()); return !!s.accessToken })()`, { tries: 40, gap: 400 })
out.pre = { tab: chat.n, url: chat.url, hasToken: tok, composer: String(await jsInTab(chat.n, 'document.querySelectorAll("' + SEL + '").length')).trim(), front: await isFrontmost() }
console.log('pre: ' + JSON.stringify(out.pre))
if (!tok) { console.log('❌ 无 accessToken，中止'); process.exit(1) }

// 1) 写入 + 发送
const ins = await execAsync(chat.n, `(async () => {
  const ce = document.querySelector('${SEL}')
  if (!ce) return { ok: false }
  ce.focus(); document.execCommand('selectAll', false, null); document.execCommand('delete', false, null)
  await new Promise(r => setTimeout(r, 300))
  document.execCommand('insertText', false, '只回答两个字：好的')
  await new Promise(r => setTimeout(r, 600))
  return { ok: true, len: (ce.innerText || '').length }
})()`, { tries: 40, gap: 300 })
console.log('insert: ' + JSON.stringify(ins))
let via = 'enter'
if (await isFrontmost()) await trustedKey(36); else via = 'none'
await sleep(1000)
let comp = Number(String(await jsInTab(chat.n, '(document.querySelector("' + SEL + '")||{innerText:""}).innerText.length')).trim())
if (comp > 0) {
  const clicked = String(await jsInTab(chat.n, 'JSON.stringify((function(){var b=[].slice.call(document.querySelectorAll("button")).filter(function(x){var l=x.getAttribute("aria-label")||"";return /^(发送|Send)/.test(l)&&!x.disabled&&x.offsetParent!==null})[0];if(b){b.click();return true}return false})())')).trim()
  via = 'button:' + clicked
}
// 2) 等 convId 出现
let convId = ''
for (let i = 0; i < 20; i++) {
  await sleep(600)
  const href = String(await jsInTab(chat.n, 'location.href')).trim()
  if (href.includes('/c/')) { convId = href.split('/c/').pop().split('?')[0]; break }
}
console.log('send via=' + via + ' convId=' + convId)
if (!convId) { console.log('❌ 没有拿到 convId，中止'); process.exit(2) }
out.convId = convId

// 3) 采样
for (let i = 0; i < 30; i++) {
  const api = await execAsync(chat.n, `(async () => {
    const s = await fetch('/api/auth/session', { credentials: 'include' }).then(r => r.json())
    const id = ${JSON.stringify(convId)}
    const list = await fetch('/backend-api/conversations?offset=0&limit=6&order=updated', { headers: { Authorization: 'Bearer ' + s.accessToken } }).then(r => r.json())
    const row = (list.items || []).find(i => i.id === id) || {}
    const conv = await fetch('/backend-api/conversation/' + id, { headers: { Authorization: 'Bearer ' + s.accessToken } }).then(r => r.json())
    const msgs = conv && conv.mapping ? Object.values(conv.mapping).map(m => m && m.message).filter(Boolean) : []
    const last = msgs[msgs.length - 1]
    return { async: row.async_status, n: msgs.length, status: last && last.status, end: last && last.end_turn, rec: last && last.recipient, complete: !!(last && last.metadata && last.metadata.is_complete) }
  })()`, { tries: 60, gap: 400 })
  out.samples.push({ t: +(i * 1.5).toFixed(1), ...api })
  console.log(JSON.stringify({ t: +(i * 1.5).toFixed(1), ...api }))
  if (api.end === true && i > 2) break
  await sleep(1500)
}

const s = out.samples
out.verdicts.gap = s.some((x) => x.n === 0)
out.verdicts.running = s.some((x) => x.status === 'in_progress')
out.verdicts.async3 = s.some((x) => x.async === 3)
out.verdicts.asyncSeen = [...new Set(s.map((x) => x.async))]
out.verdicts.finished = s.some((x) => x.end === true)
out.verdicts.sequence = s.map((x) => x.n + ':' + x.status + ':' + x.async).join(' → ')
fs.writeFileSync(path.join(root, 'inventory', 'recheck-oracle.json'), JSON.stringify(out, null, 1))
console.log('\nverdicts: ' + JSON.stringify(out.verdicts))
