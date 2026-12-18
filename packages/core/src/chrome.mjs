// lib/chrome.mjs — Chrome 通道原语（复用用户已登录窗口；绝不重启浏览器）
// 设计约束（来自 zhihu-archive-playbook 的 14 条摩擦）：
//   ① 按 URL 定位 tab：序号会因新开/关闭而漂移
//   ② 只操作我们打开的 tab 或调用方指定的 tab；不动用户的其它页面
//   ③ AppleScript 不能 await Promise → 统一 window.__v + 轮询（execAsync）
//   ④ 真实键盘事件（System Events）需要 Chrome 前台；否则退化为页面内合成事件
import { execFile } from 'node:child_process'

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// 最近若干次 tabs() 快照：序号失效时把「序号」翻回「URL」，再按 URL 重解析。
// 必须保留历史：漂移后新的 tabs() 已经不再包含旧序号，只看最新快照会查不到（实测踩到）。
let snapshotHistory = []
let lastWindowId = null   // 我们正在操作的那个窗口（tab 序号只在窗口内有意义）
const rememberSnapshot = (s) => { snapshotHistory.push(s); if (snapshotHistory.length > 8) snapshotHistory.shift() }
const urlForIndex = (n, win = null) => {
  for (let i = snapshotHistory.length - 1; i >= 0; i--) {
    const cands = snapshotHistory[i].list.filter((x) => x.n === Number(n) && (win === null || x.win === win))
    if (cands.length === 1) return cands[0].url
    if (cands.length > 1) return null   // 跨窗口有歧义 → 宁可放弃
  }
  return null
}
const isDeadIndex = (msg) => /Invalid index|-1719|Can.t get tab/i.test(String(msg))

export function osa(args, timeoutMs = 120000) {
  return new Promise((res, rej) => {
    execFile('osascript', args, { timeout: timeoutMs, maxBuffer: 256 * 1024 * 1024 }, (e, so, se) => {
      if (e) return rej(new Error(String(se || e.message).trim().slice(0, 300)))
      res(String(so))
    })
  })
}

/** 在指定 tab 执行 JS（同步返回；Promise 请用 execAsync）
 *  序号失效（tab 被关闭/重排）时：用最近快照把序号翻回 URL，再按 URL 重解析重试一次。 */
export function jsInTab(n, js, timeoutMs = 120000) {
  return jsInTabRaw(n, js, timeoutMs).catch(async (e) => {
    if (!isDeadIndex(e.message)) {
      if (!/Application isn.t running|-600|not running/i.test(e.message)) throw e
      await sleep(800)   // 窗口短暂不可用（切换/最小化/重排）：重试一次
      return jsInTabRaw(n, js, timeoutMs)
    }
    const url = urlForIndex(n, lastWindowId)
    if (!url) { const err = new Error('TAB_GONE: #' + n + ' 且无快照可复原'); err.code = 'TAB_GONE'; throw err }
    const fresh = await tabs()
    const exact = fresh.list.filter((x) => x.url === url)
    const hit = exact.length === 1 ? exact[0] : null   // 只接受唯一精确匹配
    if (!hit) { const err = new Error('TAB_GONE/AMBIGUOUS: ' + url.slice(0, 80)); err.code = 'TAB_GONE'; throw err }
    lastWindowId = hit.win
    return jsInTabRaw(hit.n, js, timeoutMs)
  })
}

function jsInTabRaw(n, js, timeoutMs = 120000) {
  const win = lastWindowId
  const target = win ? `tab ${n} of window id ${win}` : `tab ${n} of front window`
  return osa(['-e', 'on run argv', '-e', 'set js to item 2 of argv',
    '-e', `tell application "Google Chrome" to return execute ${target} javascript js`,
    '-e', 'end run', String(n), js], timeoutMs).catch((e) => {
    // 记着的窗口可能已经被关掉 → 回退到 front window 再试一次
    if (!win || !/window id|Invalid index|-1728|-1719/i.test(e.message)) throw e
    lastWindowId = null
    return osa(['-e', 'on run argv', '-e', 'set js to item 2 of argv',
      '-e', 'tell application "Google Chrome" to return execute tab 1 javascript js',
      '-e', 'end run', String(n), js], timeoutMs)
  })
}

/**
 * 异步 JS 求值：结果写进【每次调用唯一的全局槽】，再轮询取回。
 * 三个必须区分的状态（曾经把它们混成一个，导致误报与假超时）：
 *   raw === 'undefined' → 槽不存在 = 注入脚本压根没执行（多半语法错误）→ JS_DID_NOT_RUN
 *   raw === 'null'      → 槽在、结果还没写 = 正常进行中
 *   其他                 → 有结果
 */
export async function execAsync(n, js, { tries = 80, gap = 350, key = null } = {}) {
  const slot = key || '__v_' + Math.random().toString(36).slice(2, 10)
  await jsInTab(n, `window['${slot}'] = null; (async () => { try { window['${slot}'] = { ok: 1, v: await (${js}) } } catch (e) { window['${slot}'] = { ok: 0, e: String(e) } } })(); 'started'`)
  let pending = 0
  for (let i = 0; i < tries; i++) {
    await sleep(gap)
    const raw = String(await jsInTab(n, `String(JSON.stringify(window['${slot}']))`)).trim()
    if (raw === 'undefined') {
      const e = new Error('JS_DID_NOT_RUN：注入脚本未执行（多为语法错误，或目标 tab 正在导航）。slot=' + slot)
      e.code = 'JS_DID_NOT_RUN'
      throw e
    }
    if (raw === 'null') { pending++; continue }
    let o
    try { o = JSON.parse(raw) } catch { continue }
    await jsInTab(n, `delete window['${slot}']; 'ok'`).catch(() => {})
    if (o && o.ok) return o.v
    throw new Error(String((o && o.e) || 'unknown error').slice(0, 300))
  }
  const e = new Error('execAsync 超时（' + tries * gap + 'ms，pending=' + pending + '）slot=' + slot)
  e.code = 'TIMEOUT'
  throw e
}

export async function tabs() {
  const out = await osa(['-e', `tell application "Google Chrome"
set s to ""
set wi to 1
repeat with w in windows
  set wid to id of w
  repeat with i from 1 to count of tabs of w
    set s to s & wid & "\t" & i & "\t" & (URL of tab i of w) & "\n"
  end repeat
  set wi to wi + 1
end repeat
set fw to id of front window
set ati to active tab index of front window
return s & "ACTIVE=" & fw & ":" & ati
end tell`])
  const lines = String(out).split('\n').filter(Boolean)
  const actLine = lines.find((l) => l.startsWith('ACTIVE=')) || 'ACTIVE=0:0'
  const [activeWin, activeIdx] = actLine.slice(7).split(':').map(Number)
  const list = lines.filter((l) => !l.startsWith('ACTIVE=')).map((l) => {
    const [win, n, ...rest] = l.split('\t')
    return { win: Number(win), n: Number(n), url: rest.join('\t') }
  })
  const activeEntry = list.find((x) => x.win === activeWin && x.n === activeIdx) || null
  rememberSnapshot({ list, active: activeEntry, at: Date.now() })
  if (activeEntry) lastWindowId = activeEntry.win
  return { list, active: activeEntry, activeWin, activeIdx, multiWindow: new Set(list.map((x) => x.win)).size > 1 }
}

export const snapshot = () => snapshotHistory[snapshotHistory.length - 1] || { list: [], active: 0, at: 0 }

export async function findTab(substr) {
  const t = await tabs()
  const hit = t.list.find((x) => x.url.includes(substr)) || null
  if (hit) lastWindowId = hit.win   // 之后的 jsInTab(index) 就指向这个窗口
  return hit
}

export async function activateTab(n) {
  const t = await tabs()
  const entry = t.list.find((x) => x.n === Number(n) && (lastWindowId === null || x.win === lastWindowId)) || t.list.find((x) => x.n === Number(n))
  const win = entry ? entry.win : lastWindowId
  const idx = entry ? entry.n : Number(n)
  if (win) lastWindowId = win
  const isActive = t.active && t.active.n === idx && t.active.win === win
  if (!isActive) {
    try {
      await osa(['-e', `tell application "Google Chrome" to set active tab index of ${win ? `window id ${win}` : 'front window'} to ${idx}`])
    } catch (e) {
      if (!isDeadIndex(e.message)) throw e
      const url = urlForIndex(idx)
      const hit = url ? (await tabs()).list.find((x) => x.url === url) : null
      if (!hit) { const err = new Error('TAB_GONE(activate): #' + idx); err.code = 'TAB_GONE'; throw err }
      lastWindowId = hit.win
      await osa(['-e', `tell application "Google Chrome" to set active tab index of window id ${hit.win} to ${hit.n}`])
    }
  }
  await osa(['-e', 'tell application "Google Chrome" to activate']).catch(() => {})
  await sleep(500)
}

/** 打开（或复用）一个 url 以 prefix 开头的 tab；返回 {n,url,created} */
export async function openTab(url) {
  const t = await tabs()
  const hit = t.list.find((x) => x.url === url) || t.list.find((x) => x.url.startsWith(url))
  if (hit) { await activateTab(hit.n); return { ...hit, created: false } }
  await osa(['-e', `tell application "Google Chrome" to tell front window
make new tab at end of tabs with properties {URL:"${url}"}
set active tab index to count of tabs
return count of tabs
end tell`])
  await sleep(3500)
  const t2 = await tabs()
  const made = t2.list.filter((x) => x.url.startsWith(url.slice(0, 60))).pop()
  if (!made) throw new Error('新开 tab 失败')
  return { ...made, created: true }
}

/** 把一个 tab 导航到新 URL（用于复用同一个"发送 tab"，避免 tab 泄漏） */
export async function setTabUrl(entry, url) {
  await osa(['-e', `tell application "Google Chrome" to set URL of tab ${entry.n} of window id ${entry.win} to "${url}"`])
  await sleep(1200)
}

/** 关闭我们自己创建的 tab */
export async function closeTab(entry) {
  if (!entry || !entry.win) return false
  try { await osa(['-e', `tell application "Google Chrome" to close tab ${entry.n} of window id ${entry.win}`]); return true } catch { return false }
}

export async function isFrontmost(app = 'Google Chrome') {
  try {
    const name = String(await osa(['-e', 'tell application "System Events" to return name of first application process whose frontmost is true'])).trim()
    return name === app
  } catch { return false }
}

/** 真实按键（可信手势）。本函数**不校验**前台/激活态：调用方必须先 activateTab + 确认 isFrontmost() */
export async function trustedKey(code) {
  await osa(['-e', `tell application "System Events" to key code ${code}`])
}