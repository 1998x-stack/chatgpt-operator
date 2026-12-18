// probes/recheck-runtime.mjs — R6 运行态神谕 + R7 产物面，全部现场重测
import fs from 'node:fs'
import path from 'node:path'
import { jsInTab, execAsync, tabs, findTab, activateTab, isFrontmost, trustedKey, sleep, osa, openTab } from '../../core/src/chrome.mjs'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const results = []
const rec = (id, claim, method, observed, verdict) => { results.push({ id, claim, method, observed, verdict }); console.log([id, verdict, claim, '→', observed].join(' | ')) }
const SEL = '.ProseMirror[contenteditable="true"], #prompt-textarea'

/* ---------- R6: 发一轮，采样权威源 ---------- */
{
  const tb = await tabs()
  const chat = tb.list.find((x) => x.url === 'https://chatgpt.com/' || x.url.startsWith('https://chatgpt.com/?')) || tb.list.find((x) => x.url.includes('/c/'))
  await activateTab(chat.n)
  await execAsync(chat.n, `(async () => {
    const ce = document.querySelector('${SEL}')
    ce.focus(); document.execCommand('selectAll', false, null); document.execCommand('delete', false, null)
    await new Promise(r => setTimeout(r, 300))
    document.execCommand('insertText', false, '只回答两个字：好的')
    await new Promise(r => setTimeout(r, 600))
    return (ce.innerText || '').length
  })()`, { tries: 40, gap: 300 })
  if (await isFrontmost()) await trustedKey(36)
  await sleep(700)
  const st = JSON.parse(String(await jsInTab(chat.n, 'JSON.stringify({comp:(document.querySelector(".ProseMirror[contenteditable=true]")||{innerText:""}).innerText.length})')).trim())
  if (st.comp > 0) await jsInTab(chat.n, 'JSON.stringify((function(){var b=[].slice.call(document.querySelectorAll("button")).filter(function(x){return /^(发送|Send)/.test(x.getAttribute("aria-label")||"")&&!x.disabled&&x.offsetParent!==null})[0];if(b)b.click();return{ok:!!b}})())')
  await sleep(500)
  const href = String(await jsInTab(chat.n, 'location.href')).trim()
  const convId = href.includes('/c/') ? href.split('/c/').pop().split('?')[0] : ''
  const samples = []
  for (let i = 0; i < 26; i++) {
    let api = {}
    try {
      api = await execAsync(chat.n, `(async () => {
        const s = await fetch('/api/auth/session', { credentials: 'include' }).then(r => r.json())
        const id = ${JSON.stringify(convId)} || location.pathname.split('/c/').pop().split('?')[0]
        const list = await fetch('/backend-api/conversations?offset=0&limit=5&order=updated', { headers: { Authorization: 'Bearer ' + s.accessToken } }).then(r => r.json())
        const row = (list.items || []).find(i => i.id === id) || {}
        let conv = null
        try { conv = await fetch('/backend-api/conversation/' + id, { headers: { Authorization: 'Bearer ' + s.accessToken } }).then(r => r.json()) } catch (e) {}
        const msgs = conv && conv.mapping ? Object.values(conv.mapping).map(m => m && m.message).filter(Boolean) : []
        const last = msgs[msgs.length - 1]
        return { async: row.async_status, n: msgs.length, status: last && last.status, end: last && last.end_turn, rec: last && last.recipient }
      })()`, { tries: 40, gap: 400 })
    } catch (e) { api = { err: e.message.slice(0, 40) } }
    samples.push({ t: +(i * 1.5).toFixed(1), ...api })
    const done = api.end === true
    if (done && i > 3) break
    await sleep(1500)
  }
  const sawGap = samples.some((x) => x.n === 0)
  const sawRunning = samples.some((x) => x.status === 'in_progress' || x.async === 3)
  const finished = samples.some((x) => x.end === true)
  const asyncValues = [...new Set(samples.map((x) => x.async))]
  fs.writeFileSync(path.join(root, 'inventory', 'recheck-lifecycle.json'), JSON.stringify({ convId, samples }, null, 1))
  rec('R6a', '发出后存在"后端还没有消息"的 Oracle Gap（n=0）', '1.5s 步进采样 ' + samples.length + ' 次', 'sawN0=' + sawGap + ' 首样本=' + JSON.stringify(samples[0]), sawGap ? 'CONFIRMED' : 'NOT_OBSERVED')
  rec('R6b', '运行态可由 status=in_progress 或 async_status=3 观测', '同上', 'sawRunning=' + sawRunning + ' async 取值=' + JSON.stringify(asyncValues), sawRunning ? 'CONFIRMED' : 'NOT_OBSERVED')
  rec('R6c', '结束态是 end_turn=true', '同上', 'finished=' + finished + ' 末样本=' + JSON.stringify(samples[samples.length - 1]), finished ? 'CONFIRMED' : 'REFUTED')
}

/* ---------- R7: 产物面 A/B ---------- */
{
  const conv = '6b235d7d-31dc-83ea-af80-a10062e55302'
  let tab = await findTab(conv)
  if (!tab) {
    const opened = await openTab('https://chatgpt.com/c/' + conv)
    await activateTab(opened.n)
    for (let i = 0; i < 12; i++) { await sleep(1500); if (String(await jsInTab(opened.n, 'document.readyState')).trim() === 'complete') break }
    tab = await findTab(conv)
  }
  if (!tab) { rec('R7', '产物面', '需要会话 tab', 'TAB_MISSING', 'BLOCKED') }
  else {
    await activateTab(tab.n)
    // A: 打桩后点"下载文件"（合成点击 + PointerEvent）
    await jsInTab(tab.n, `(function(){
      window.__cap = []
      var of = window.fetch; window.fetch = function(a){ try{ window.__cap.push(String(typeof a==='string'?a:a&&a.url)) }catch(e){}; return of.apply(this, arguments) }
      var oo = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function(m,u){ try{ window.__cap.push(u) }catch(e){}; return oo.apply(this, arguments) }
      var oc = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function(){ try{ window.__cap.push('ANCHOR '+this.href) }catch(e){}; return oc.apply(this, arguments) }
      return 'patched'
    })()`)
    await jsInTab(tab.n, `(function(){
      var bs=[].slice.call(document.querySelectorAll('button')).filter(function(b){return /下载文件|Download file/.test(b.getAttribute('aria-label')||'')})
      if(!bs.length) return 'no-button'
      var b=bs[bs.length-1], r=b.getBoundingClientRect()
      var o={bubbles:true,cancelable:true,composed:true,clientX:r.left+r.width/2,clientY:r.top+r.height/2,button:0,buttons:1,pointerId:1,pointerType:'mouse',isPrimary:true}
      ;['pointerover','pointerenter','pointerdown','mousedown','pointerup','mouseup','click'].forEach(function(t){ b.dispatchEvent(t.indexOf('pointer')===0?new PointerEvent(t,o):new MouseEvent(t,o)) })
      return 'dispatched'
    })()`)
    await sleep(2500)
    const capA = String(await jsInTab(tab.n, 'JSON.stringify(window.__cap||[])')).trim()
    // B: 打开预览，看 performance 里是否出现 estuary 签名 URL
    const before = JSON.parse(String(await jsInTab(tab.n, 'JSON.stringify(performance.getEntriesByType("resource").filter(function(e){return e.name.indexOf("/backend-api/estuary/content?id=file_")>=0}).map(function(e){return e.name}))')).trim())
    if (!before.length) {
      await jsInTab(tab.n, `(function(){var bs=[].slice.call(document.querySelectorAll('button')).filter(function(b){return /的预览|preview/i.test(b.getAttribute('aria-label')||'')});if(bs.length)bs[bs.length-1].click();return bs.length})()`)
      await sleep(4000)
    }
    const urls = JSON.parse(String(await jsInTab(tab.n, 'JSON.stringify(performance.getEntriesByType("resource").filter(function(e){return e.name.indexOf("/backend-api/estuary/content?id=file_")>=0}).map(function(e){return e.name}))')).trim())
    let bytes = null
    if (urls.length) {
      bytes = await execAsync(tab.n, `(async () => {
        const r = await fetch(${JSON.stringify(urls[urls.length - 1])}, { credentials: 'include' })
        const b = await r.arrayBuffer()
        const head = new TextDecoder().decode(new Uint8Array(b.slice(0, 5)))
        return { status: r.status, type: r.headers.get('content-type'), size: b.byteLength, head }
      })()`, { tries: 200, gap: 500 })
    }
    rec('R7a', '打桩后合成点击下载：捕获不到任何请求（文件由 SW 取）', 'fetch/XHR/anchor 打桩 + 完整 PointerEvent 序列', 'captured=' + capA, (capA === '[]' || capA === '') ? 'CONFIRMED' : 'REFUTED(' + capA.slice(0, 80) + ')')
    rec('R7b', '打开预览后 performance 里出现 estuary 签名 URL', '性能资源条目过滤', 'urls=' + urls.length + ' 形如=' + (urls[0] ? urls[0].slice(0, 90) : ''), urls.length ? 'CONFIRMED' : 'REFUTED')
    rec('R7c', '页面内 fetch 该 URL 得到真实 PDF 字节', 'fetch → arrayBuffer → 读前 5 字节', JSON.stringify(bytes), bytes && bytes.head === '%PDF-' ? 'CONFIRMED' : 'REFUTED')
  }
}

fs.writeFileSync(path.join(root, 'inventory', 'recheck-runtime.json'), JSON.stringify(results, null, 1))
console.log('\n结果已写入 inventory/recheck-runtime.json / recheck-lifecycle.json')