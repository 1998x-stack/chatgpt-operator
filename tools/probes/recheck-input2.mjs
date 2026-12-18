// probes/recheck-input2.mjs — R2 尺寸扫描（找到 paste 的真实行为边界）+ R5 修正版（真正的后台 tab）
import fs from 'node:fs'
import path from 'node:path'
import { jsInTab, execAsync, tabs, activateTab, sleep, osa } from '../../core/src/chrome.mjs'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const results = []
const rec = (id, claim, method, observed, verdict) => { results.push({ id, claim, method, observed, verdict }); console.log([id, verdict, claim, '→', observed].join(' | ')) }
const SEL = '.ProseMirror[contenteditable="true"], #prompt-textarea'

/* ---------- R2 尺寸扫描 ---------- */
{
  const tb = await tabs()
  const tab = tb.list.find((x) => x.url.includes('chatgpt.com') && x.url.includes('/c/'))
  await activateTab(tab.n)
  const sizes = [2000, 9600, 15000, 30000]
  const rows = []
  for (const n of sizes) {
    const text = '样本正文，用于测量粘贴通道的完整性与边界。'.repeat(Math.ceil(n / 21)).slice(0, n)
    for (const mode of ['paste', 'insertText']) {
      const r = await execAsync(tab.n, `(async () => {
        const text = ${JSON.stringify(text)}
        const ce = document.querySelector('${SEL}')
        ce.focus(); document.execCommand('selectAll', false, null); document.execCommand('delete', false, null)
        await new Promise(r => setTimeout(r, 400))
        let dispatched
        if ('${mode}' === 'paste') { const dt = new DataTransfer(); dt.setData('text/plain', text); dispatched = ce.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })) }
        else dispatched = document.execCommand('insertText', false, text)
        let last = -1, len = 0, stable = 0
        for (let i = 0; i < 20; i++) { await new Promise(r => setTimeout(r, 250)); len = (ce.innerText || '').length; stable = len === last ? stable + 1 : 0; last = len; if (stable >= 2) break }
        ce.focus(); document.execCommand('selectAll', false, null); document.execCommand('delete', false, null)
        await new Promise(r => setTimeout(r, 300))
        return { want: text.length, got: len, ratio: +(len / text.length).toFixed(2), dispatched }
      })()`, { tries: 120, gap: 400 })
      rows.push({ size: n, mode, ...r })
      console.log('  size=' + n + ' ' + mode + ' → got=' + r.got + ' ratio=' + r.ratio)
    }
  }
  const pasteOk = rows.filter((x) => x.mode === 'paste' && x.ratio >= 0.85).map((x) => x.size)
  const pasteFail = rows.filter((x) => x.mode === 'paste' && x.ratio < 0.85).map((x) => x.size)
  const insertAll = rows.filter((x) => x.mode === 'insertText').every((x) => x.ratio >= 0.85 && x.ratio <= 1.6)
  rec('R2', 'paste 通道不是"一律失效"，而是有尺寸边界；insertText 全尺寸稳定',
    '2k/9.6k/15k/30k × {paste, insertText} 四档对照',
    'paste 成功尺寸=' + JSON.stringify(pasteOk) + ' paste 失败尺寸=' + JSON.stringify(pasteFail) + ' insertText 全档合格=' + insertAll,
    pasteFail.length && pasteOk.length && insertAll ? 'CORRECTED' : (insertAll ? 'CONFIRMED-INSERT' : 'REFUTED'))
}

/* ---------- R5 修正版：制造一个真正的后台 tab ---------- */
{
  const m1 = '?probe=' + Math.random().toString(36).slice(2, 8)
  const m2 = '?decoy=' + Math.random().toString(36).slice(2, 8)
  // 先开一个空白诱饵 tab（成为 active），再在它后面开 chatgpt tab → 后者一定是 hidden
  await osa(['-e', `tell application "Google Chrome" to tell front window
make new tab at end of tabs with properties {URL:"about:blank${m2}"}
return count of tabs
end tell`])
  await sleep(800)
  await osa(['-e', `tell application "Google Chrome" to tell front window
make new tab at end of tabs with properties {URL:"https://chatgpt.com/${m1}"}
set active tab index to ${(await tabs()).list.find((x) => x.url.includes(m2)).n}
return count of tabs
end tell`])
  await sleep(600)
  const tb = await tabs()
  const ours = tb.list.find((x) => x.url.includes(m1))
  const samples = []
  for (let i = 0; i < 6; i++) {
    await sleep(1500)
    samples.push(JSON.parse(String(await jsInTab(ours.n, 'JSON.stringify({ready:document.readyState,ce:document.querySelectorAll("[contenteditable=true]").length,vis:document.visibilityState})')).trim()))
  }
  const hiddenAll = samples.every((s) => s.vis === 'hidden')
  const stuck = samples.every((s) => s.ready !== 'complete' || s.ce === 0)
  await activateTab(ours.n)
  let afterActivate = null
  for (let i = 0; i < 15; i++) {
    await sleep(1200)
    const s = JSON.parse(String(await jsInTab(ours.n, 'JSON.stringify({ready:document.readyState,ce:document.querySelectorAll("[contenteditable=true]").length,vis:document.visibilityState})')).trim())
    if (s.ready === 'complete' && s.ce > 0) { afterActivate = { step: i, sec: +(1.2 * (i + 1)).toFixed(1), ...s }; break }
  }
  rec('R5', 'hidden 的新 tab 不 hydrate；激活后才完成',
    '先开诱饵 tab 抢占 active，再开 chatgpt tab（保证 hidden），6×1.5s 采样后激活',
    'hidden=' + hiddenAll + ' bg=' + JSON.stringify(samples.map((s) => s.ready + '/' + s.ce)) + ' afterActivate=' + JSON.stringify(afterActivate),
    hiddenAll && stuck && afterActivate ? 'CONFIRMED' : (!hiddenAll ? 'METHOD_INVALID(未造成 hidden)' : 'REFUTED'))
  // 清理自己开的两个 tab
  for (const m of [m1, m2]) {
    const cur = await tabs()
    const mine = cur.list.find((x) => x.url.includes(m))
    if (mine) await osa(['-e', `tell application "Google Chrome" to tell front window to close tab ${mine.n}`]).catch(() => {})
  }
}

fs.writeFileSync(path.join(root, 'inventory', 'recheck-input2.json'), JSON.stringify(results, null, 1))
