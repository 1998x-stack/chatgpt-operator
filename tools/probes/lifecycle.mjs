// probes/lifecycle.mjs — 一轮对话的生命周期采样：DOM 表面信号 vs 后端真实状态
// 用法: node probes/lifecycle.mjs "<prompt 文本>" [采样上限秒]
import fs from 'node:fs'
import path from 'node:path'
import { jsInTab, execAsync, findTab, activateTab, isFrontmost, trustedKey, sleep, tabs, openTab } from '../../core/src/chrome.mjs'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const prompt = process.argv[2] || '只回复两个字：收到'
const maxturns = Number(process.argv[3] || 90)

// 1) 找一个新聊天页（不是 /c/ 会话、不是项目页）
let t = await tabs()
let tab = t.list.find((x) => x.url === 'https://chatgpt.com/' || x.url === 'https://chatgpt.com')
if (!tab) tab = await openTab('https://chatgpt.com/')
console.log('using tab #' + tab.n)
await activateTab(tab.n)

// 2) 插入文本（ProseMirror 长文本只认 execCommand insertText；短文本同样适用）
const INS = `(async () => {
  const ce = document.querySelector('.ProseMirror[contenteditable="true"], #prompt-textarea')
  if (!ce) return { ok: false, err: 'no-composer' }
  ce.focus()
  document.execCommand('selectAll', false, null)
  document.execCommand('delete', false, null)
  await new Promise(r => setTimeout(r, 400))
  document.execCommand('insertText', false, ${JSON.stringify(prompt)})
  await new Promise(r => setTimeout(r, 800))
  return { ok: (ce.innerText || '').length > 0, len: (ce.innerText || '').length, href: location.href }
})()`
console.log('insert: ' + JSON.stringify(await execAsync(tab.n, INS, { tries: 60, gap: 300 })))

// 3) 真实 Enter 发送
if (await isFrontmost()) { await trustedKey(36) } else { console.log('Chrome 非前台，改用按钮点击') }
await sleep(1200)
const clickSend = `JSON.stringify((function(){var b=[].slice.call(document.querySelectorAll('button')).filter(function(x){return /^(发送|Send)/.test(x.getAttribute('aria-label')||'')&&!x.disabled})[0];if(!b)return{ok:false};b.click();return{ok:true}})())`
let st = JSON.parse(String(await jsInTab(tab.n, 'JSON.stringify({href:location.href,composer:(document.querySelector(".ProseMirror[contenteditable=true]")||{innerText:""}).innerText.length})')).trim())
console.log('after enter: ' + JSON.stringify(st))
if (st.composer > 0) console.log('click: ' + (await jsInTab(tab.n, clickSend)).trim())

// 4) 采样
const SAMPLE_DOM = 'JSON.stringify((function(){var bs=[].slice.call(document.querySelectorAll("button"));var stop=bs.filter(function(b){return /停止|Stop/.test(b.getAttribute("aria-label")||"")}).length;var send=bs.filter(function(b){return /^(发送|Send)/.test(b.getAttribute("aria-label")||"")}).length;var t=document.body.innerText;var net=performance.getEntriesByType("resource").filter(function(e){return e.name.indexOf("/backend-api/conversation")>=0});return {href:location.href,stop:stop,send:send,composer:(document.querySelector(".ProseMirror[contenteditable=true]")||{innerText:""}).innerText.length,spinner:document.querySelectorAll("[class*=animate-spin],[role=progressbar]").length,netCount:net.length,netLast:net.length?{dur:Math.round(net[net.length-1].duration),size:net[net.length-1].transferSize}:null,tail:t.slice(-90)}})())'
const SAMPLE_API = `(async () => {
  const s = await fetch('/api/auth/session', { credentials: 'include' }).then(r => r.json())
  const id = location.pathname.split('/c/').pop().split('?')[0]
  const res = await fetch('/backend-api/conversation/' + id, { headers: { Authorization: 'Bearer ' + s.accessToken } })
  const c = await res.json()
  const msgs = (c.mapping ? Object.values(c.mapping) : []).map(m => m && m.message).filter(Boolean)
  const last = msgs.slice(-4).map(m => ({ role: m.author && m.author.role, status: m.status, end: m.end_turn, recipient: m.recipient, done: m.metadata && m.metadata.is_complete, fin: m.metadata && m.metadata.finish_details && m.metadata.finish_details.type }))
  return { convStatus: c.status, n: msgs.length, last }
})()`

const samples = []
const t0 = Date.now()
for (let i = 0; i < maxturns; i++) {
  let dom = {}, api = {}
  try { dom = JSON.parse(String(await jsInTab(tab.n, SAMPLE_DOM)).trim()) } catch (e) { dom = { err: e.message } }
  try { api = await execAsync(tab.n, SAMPLE_API, { tries: 40, gap: 400 }) } catch (e) { api = { err: e.message } }
  const rec = { t: Math.round((Date.now() - t0) / 100) / 10, stop: dom.stop, send: dom.send, composer: dom.composer, spinner: dom.spinner, net: dom.netLast, convStatus: api.convStatus, n: api.n, last: api.last, tail: (dom.tail || '').replace(/\s+/g, ' ').slice(-60) }
  samples.push(rec)
  console.log(JSON.stringify(rec))
  const finished = api.last && api.last.length && api.last[api.last.length - 1].end === true
  if (finished && i > 2) break
  await sleep(1500)
}
fs.writeFileSync(path.join(root, 'inventory', 'turn-lifecycle.json'), JSON.stringify(samples, null, 1))
console.log('saved inventory/turn-lifecycle.json (' + samples.length + ' samples)')