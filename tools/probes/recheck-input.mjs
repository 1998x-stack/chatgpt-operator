// probes/recheck-input.mjs — R2 输入通道 A/B/C 对照 + R5 后台 tab 的 hydrate 行为
// 纪律：只在草稿态测量，测完清空，绝不发送
import fs from 'node:fs'
import path from 'node:path'
import { jsInTab, execAsync, tabs, activateTab, sleep, osa } from '../../core/src/chrome.mjs'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const results = []
const rec = (id, claim, method, observed, verdict) => { results.push({ id, claim, method, observed, verdict }); console.log([id, verdict, claim, '→', observed].join(' | ')) }

const BIG = ('知乎回答正文样本段落，用于测量输入通道的完整性。'.repeat(20) + '\n').repeat(20) // ≈12KB 中文
const SEL = '.ProseMirror[contenteditable="true"], #prompt-textarea'

/* ---------- R2: 合成 paste vs execCommand insertText ---------- */
{
  const tb = await tabs()
  const tab = tb.list.find((x) => x.url.includes('chatgpt.com') && x.url.includes('/c/'))
  await activateTab(tab.n)
  const run = (mode) => execAsync(tab.n, `(async () => {
    const text = ${JSON.stringify(BIG)}
    const ce = document.querySelector('${SEL}')
    if (!ce) return { err: 'no-composer' }
    ce.focus()
    document.execCommand('selectAll', false, null); document.execCommand('delete', false, null)
    await new Promise(r => setTimeout(r, 500))
    let dispatched = null
    if ('${mode}' === 'paste') {
      const dt = new DataTransfer(); dt.setData('text/plain', text)
      dispatched = ce.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
    } else if ('${mode}' === 'insertText') {
      dispatched = document.execCommand('insertText', false, text)
    } else {
      // 混合：先 paste，300ms 后不管结果直接 execCommand（复刻当时的错误实现）
      const dt = new DataTransfer(); dt.setData('text/plain', text)
      ce.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
      await new Promise(r => setTimeout(r, 300))
      document.execCommand('insertText', false, text)
    }
    let last = -1, len = 0, stable = 0
    for (let i = 0; i < 25; i++) { await new Promise(r => setTimeout(r, 300)); len = (ce.innerText || '').length; stable = len === last ? stable + 1 : 0; last = len; if (stable >= 2) break }
    const out = { want: text.length, got: len, dispatched }
    ce.focus(); document.execCommand('selectAll', false, null); document.execCommand('delete', false, null)
    await new Promise(r => setTimeout(r, 400))
    out.cleared = (ce.innerText || '').length
    return out
  })()`, { tries: 120, gap: 400 })
  const paste = await run('paste')
  const insert = await run('insertText')
  const mixed = await run('mixed')
  rec('R2a', '12KB 文本的合成 paste 事件无效', '在真实输入框里只发 paste，测 innerText 长度', JSON.stringify(paste), paste.got < paste.want * 0.5 ? 'CONFIRMED' : 'REFUTED')
  rec('R2b', 'execCommand("insertText") 能一次插完整', '同上，只走 insertText', JSON.stringify(insert), insert.got >= insert.want * 0.85 && insert.got <= insert.want * 1.6 ? 'CONFIRMED' : 'REFUTED')
  rec('R2c', 'paste+insertText 混用会插入两份', '先 paste 再 300ms 后 insertText', JSON.stringify(mixed), mixed.got > insert.want * 1.6 ? 'CONFIRMED' : 'REFUTED')
}

/* ---------- R5: 后台新开 tab 何时才 hydrate ---------- */
{
  const marker = '?probe=' + Math.random().toString(36).slice(2, 8)
  const url = 'https://chatgpt.com/' + marker
  // 只建 tab、不激活（复刻"新开就干活"的错误）
  await osa(['-e', `tell application "Google Chrome" to tell front window
make new tab at end of tabs with properties {URL:"${url}"}
return count of tabs
end tell`])
  const tb = await tabs()
  const ours = tb.list.find((x) => x.url.includes(marker))
  const samples = []
  for (let i = 0; i < 6; i++) {
    await sleep(1500)
    const s = JSON.parse(String(await jsInTab(ours.n, 'JSON.stringify({ready:document.readyState,ce:document.querySelectorAll("[contenteditable=true]").length,vis:document.visibilityState})')).trim())
    samples.push(s)
  }
  const bgStuck = samples.every((s) => s.ready !== 'complete' || s.ce === 0)
  await activateTab(ours.n)
  let afterActivate = null
  for (let i = 0; i < 12; i++) {
    await sleep(1200)
    const s = JSON.parse(String(await jsInTab(ours.n, 'JSON.stringify({ready:document.readyState,ce:document.querySelectorAll("[contenteditable=true]").length,vis:document.visibilityState})')).trim())
    if (s.ready === 'complete' && s.ce > 0) { afterActivate = { i, ...s }; break }
  }
  rec('R5', '后台新建 tab 不会 hydrate，激活后才完成', '6×1.5s 后台采样 → 激活后 1.2s 步进',
    'bg=' + JSON.stringify(samples.map((s) => s.ready + '/' + s.ce + '/' + s.vis)) + ' afterActivate=' + JSON.stringify(afterActivate),
    bgStuck && afterActivate ? 'CONFIRMED' : (bgStuck ? 'CONFIRMED(still-loading)' : 'REFUTED'))
  // 清理我们自己的 tab
  const cur = await tabs()
  const mine = cur.list.find((x) => x.url.includes(marker))
  if (mine) await osa(['-e', `tell application "Google Chrome" to tell front window to close tab ${mine.n}`])
}

fs.writeFileSync(path.join(root, 'inventory', 'recheck-input.json'), JSON.stringify(results, null, 1))
console.log('\n' + (results.some((r) => r.verdict === 'REFUTED') ? '❌ 有断言被推翻' : '✅ 输入通道与 hydrate 断言复核通过'))
