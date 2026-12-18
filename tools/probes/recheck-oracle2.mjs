// probes/recheck-oracle2.mjs — R6 第三次：先证明"页面级降级"，再用全新 tab 采样
import fs from 'node:fs'
import path from 'node:path'
import { jsInTab, execAsync, tabs, activateTab, isFrontmost, trustedKey, sleep, osa, openTab } from '../../core/src/chrome.mjs'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const SEL = '.ProseMirror[contenteditable="true"], #prompt-textarea'
const report = {}
const log = (...a) => console.log(...a)

/* A) 降级页面的证据：同一段 fetch 在"卡住的会话页"和"新页面"上的行为 */
{
  const tb = await tabs()
  const suspects = tb.list.filter((x) => x.url.includes('chatgpt.com'))
  const rows = []
  for (const s of suspects) {
    let r
    const t0 = Date.now()
    try { r = await execAsync(s.n, `(async () => { const a = await Promise.race([fetch('/api/auth/session',{credentials:'include'}).then(r=>r.status), new Promise(res => setTimeout(() => res('TIMEOUT'), 4000))]); return a })()`, { tries: 14, gap: 500 }) } catch (e) { r = 'ERR:' + (e.code || e.message.slice(0, 30)) }
    rows.push({ tab: s.n, url: s.url.slice(-30), sessionFetch: r, ms: Date.now() - t0 })
  }
  report.degraded = rows
  log('A) 各 chatgpt 页面 /api/auth/session 响应：')
  for (const r of rows) log('   #' + r.tab + ' ' + String(r.sessionFetch).slice(0, 20) + ' ' + r.ms + 'ms  ' + r.url)
}

/* B) 全新 tab 上做 R6 */
{
  const t = await openTab('https://chatgpt.com/?fresh=' + Math.random().toString(36).slice(2, 7))
  await activateTab(t.n)
  await sleep(2500)
  const tok = await execAsync(t.n, `(async () => { const s = await fetch('/api/auth/session',{credentials:'include'}).then(r=>r.json()); return !!s.accessToken })()`, { tries: 40, gap: 400 })
  log('B) fresh tab #' + t.n + ' token=' + tok)
  const ins = await execAsync(t.n, `(async () => {
    const ce = document.querySelector('${SEL}')
    ce.focus(); document.execCommand('selectAll', false, null); document.execCommand('delete', false, null)
    await new Promise(r => setTimeout(r, 300)); document.execCommand('insertText', false, '只回答两个字：好的')
    await new Promise(r => setTimeout(r, 600)); return (ce.innerText || '').length
  })()`, { tries: 40, gap: 300 })
  log('   insert len=' + ins)
  let via = 'enter'
  if (await isFrontmost()) await trustedKey(36); else via = 'no-front'
  await sleep(1200)
  let comp = Number(String(await jsInTab(t.n, '(document.querySelector("' + SEL + '")||{innerText:""}).innerText.length')).trim())
  if (comp > 0) { await jsInTab(t.n, 'JSON.stringify((function(){var b=[].slice.call(document.querySelectorAll("button")).filter(function(x){var l=x.getAttribute("aria-label")||"";return /^(发送|Send)/.test(l)&&!x.disabled&&x.offsetParent!==null})[0];if(b)b.click();return !!b})())'); via += '+button' }
  let convId = ''
  for (let i = 0; i < 25; i++) { await sleep(500); const h = String(await jsInTab(t.n, 'location.href')).trim(); if (h.includes('/c/')) { convId = h.split('/c/').pop().split('?')[0]; break } }
  log('   via=' + via + ' convId=' + convId)
  report.fresh = { tab: t.n, via, convId, samples: [] }
  if (convId) {
    for (let i = 0; i < 24; i++) {
      let api
      try {
        api = await execAsync(t.n, `(async () => {
          const s = await fetch('/api/auth/session',{credentials:'include'}).then(r=>r.json())
          const list = await fetch('/backend-api/conversations?offset=0&limit=8&order=updated',{headers:{Authorization:'Bearer '+s.accessToken}}).then(r=>r.json())
          const row = (list.items||[]).find(i => i.id === ${JSON.stringify(convId)}) || {}
          const conv = await fetch('/backend-api/conversation/' + ${JSON.stringify(convId)},{headers:{Authorization:'Bearer '+s.accessToken}}).then(r=>r.json())
          const msgs = conv && conv.mapping ? Object.values(conv.mapping).map(m=>m&&m.message).filter(Boolean) : []
          const last = msgs[msgs.length-1]
          return { async: row.async_status, n: msgs.length, status: last && last.status, end: last && last.end_turn }
        })()`, { tries: 60, gap: 400 })
      } catch (e) { api = { err: e.code || e.message.slice(0, 24) } }
      report.fresh.samples.push({ t: +(i * 1.5).toFixed(1), ...api })
      log('   ' + JSON.stringify({ t: +(i * 1.5).toFixed(1), ...api }))
      if (api.end === true && i > 2) break
      await sleep(1500)
    }
  }
  // 关闭我们自己的 fresh tab
  const cur = await tabs()
  const mine = cur.list.find((x) => x.url.includes('fresh='))
  if (mine) await osa(['-e', `tell application "Google Chrome" to tell front window to close tab ${mine.n}`]).catch(() => {})
}
fs.writeFileSync(path.join(root, 'inventory', 'recheck-oracle2.json'), JSON.stringify(report, null, 1))
const s = report.fresh.samples || []
console.log('\nverdicts: gap=' + s.some((x) => x.n === 0) + ' running=' + s.some((x) => x.status === 'in_progress' || x.async === 3) + ' finished=' + s.some((x) => x.end === true) + ' async=' + JSON.stringify([...new Set(s.map((x) => x.async))]))
