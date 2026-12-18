// probes/test-tab-drift.mjs — 证明「序号失效自愈」有效：
// 先制造一次真实的序号漂移（关掉目标前面的 tab），再对比"漂移后该序号指向谁"与"jsInTab 实际拿到谁"。
import { jsInTab, tabs, osa, sleep } from '../../core/src/chrome.mjs'
const m2 = '?decoy=' + Math.random().toString(36).slice(2, 8)
const m1 = '?target=' + Math.random().toString(36).slice(2, 8)
const close = async (marker) => { const t = await tabs(); const hit = t.list.find((x) => x.url.includes(marker)); if (hit) await osa(['-e', `tell application "Google Chrome" to tell front window to close tab ${hit.n}`]).catch(() => {}); await sleep(600) }

// 1) 先开诱饵，再开目标 → 目标序号 = 诱饵+1
await osa(['-e', `tell application "Google Chrome" to tell front window
make new tab at end of tabs with properties {URL:"about:blank${m2}"}
return count of tabs
end tell`])
await sleep(700)
await osa(['-e', `tell application "Google Chrome" to tell front window
make new tab at end of tabs with properties {URL:"https://chatgpt.com/${m1}"}
return count of tabs
end tell`])
await sleep(2500)

let t = await tabs()
const target = t.list.find((x) => x.url.includes(m1))
const nOld = target.n
console.log('目标 tab 初始序号 #' + nOld + ' → ' + target.url.slice(0, 60))
const before = String(await jsInTab(nOld, 'location.href')).trim()
console.log('漂移前 jsInTab(#' + nOld + ') = ' + before.slice(0, 70))

// 2) 关掉目标前面的诱饵 → 所有后续序号前移
await close(m2)
t = await tabs()
const nowAtOldIndex = t.list.find((x) => x.n === nOld)
console.log('漂移后：原序号 #' + nOld + ' 现在指向 → ' + (nowAtOldIndex ? nowAtOldIndex.url.slice(0, 60) : '(不存在)'))
const movedTo = t.list.find((x) => x.url.includes(m1))
console.log('目标真实序号已变成 #' + (movedTo ? movedTo.n : '?'))

// 3) 仍然用「旧序号」调用 → 自愈应当拿回目标页
let after = ''
try { after = String(await jsInTab(nOld, 'location.href')).trim() } catch (e) { after = 'ERR ' + e.message }
const ok = after.includes(m1)
console.log('漂移后 jsInTab(#' + nOld + ') = ' + after.slice(0, 70))
console.log(ok ? '✅ 自愈成功：旧序号仍拿到目标页' : '❌ 自愈失败：拿到了 ' + after)
await close(m1)
process.exit(ok ? 0 : 1)
