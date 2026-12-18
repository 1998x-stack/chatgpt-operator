// probes/asyncstatus.mjs — 列表接口里的 async_status：不打开会话也能判断"是否在跑"?
import fs from 'node:fs'
import path from 'node:path'
import { jsInTab, execAsync, findTab, activateTab, isFrontmost, trustedKey, sleep, tabs } from '../../core/src/chrome.mjs'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')

// 1) 在 tab 6 发一个较长的请求
let t = await tabs()
const chat = t.list.find((x) => x.url.startsWith('https://chatgpt.com/') && !x.url.includes('/c/')) || t.list.find((x) => x.url.includes('chatgpt.com/c/'))
await activateTab(chat.n)
const INS = `(async () => {
  const ce = document.querySelector('.ProseMirror[contenteditable="true"], #prompt-textarea')
  ce.focus(); document.execCommand('selectAll', false, null); document.execCommand('delete', false, null)
  await new Promise(r => setTimeout(r, 300))
  document.execCommand('insertText', false, '用中文分五点、每点约120字，讲清楚 TCP 拥塞控制的四个阶段，并给出一个具体数值例子。')
  await new Promise(r => setTimeout(r, 600))
  return { len: (ce.innerText || '').length }
})()`
console.log('insert ' + JSON.stringify(await execAsync(chat.n, INS, { tries: 40, gap: 300 })))
if (await isFrontmost()) await trustedKey(36)
await sleep(900)
const click = 'JSON.stringify((function(){var b=[].slice.call(document.querySelectorAll("button")).filter(function(x){return /^(发送|Send)/.test(x.getAttribute("aria-label")||"")&&!x.disabled})[0];if(!b)return{ok:false};b.click();return{ok:true}})())'
const c = JSON.parse(String(await jsInTab(chat.n, click)).trim())
console.log('click ' + JSON.stringify(c))

// 2) 轮询列表接口，看 async_status
const LIST = `(async () => {
  const s = await fetch('/api/auth/session', { credentials: 'include' }).then(r => r.json())
  const j = await fetch('/backend-api/conversations?offset=0&limit=6&order=updated', { headers: { Authorization: 'Bearer ' + s.accessToken } }).then(r => r.json())
  const cur = location.pathname.split('/c/').pop().split('?')[0]
  return (j.items || []).map(i => ({ id: i.id.slice(0, 8), title: (i.title || '').slice(0, 12), async: i.async_status, isTmp: i.is_temporary_chat, latest: i.latest_assistant_turn_created_at, cur: i.id === cur }))
})()`
const rows = []
for (let i = 0; i < 22; i++) {
  let r
  try { r = await execAsync(chat.n, LIST, { tries: 40, gap: 400 }) } catch (e) { r = [{ err: e.message }] }
  rows.push({ t: i * 2, items: r })
  console.log(i * 2 + 's ' + JSON.stringify(r.slice(0, 3)))
  const cur = (r || []).find((x) => x.cur)
  if (cur && cur.async === null && i > 4) break
  await sleep(2000)
}
fs.writeFileSync(path.join(root, 'inventory', 'async-status.json'), JSON.stringify(rows, null, 1))
