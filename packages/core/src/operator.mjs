// lib/operator.mjs — ChatGPT 操作员：控制面 / 状态神谕 / 产物面
// 全部行为由实测结论驱动，对应的摩擦记录见 IMPROVEMENTS.md。
import fs from 'node:fs'
import path from 'node:path'
import { jsInTab, execAsync, findTab, tabs, activateTab, isFrontmost, trustedKey, sleep, openTab } from './chrome.mjs'
import { saveArtifact, discoverFileUrls } from './artifact.mjs'

/** 控制 tab 会被用户切走/关闭：每次操作前重新按 URL 解析，失败就重试 */
export async function withControlTab(urlPart, fn, { retries = 3 } = {}) {
  let lastErr = null
  for (let i = 0; i < retries; i++) {
    const tab = await findTab(urlPart)
    if (!tab) { lastErr = new Error('控制 tab 不存在：' + urlPart); await sleep(1500); continue }
    try { return await fn(tab) } catch (e) {
      lastErr = e
      if (!String(e.code === 'TAB_DRIFT' ? 'TAB_DRIFT' : e.message).includes('TAB_DRIFT')) throw e
      await sleep(1500)
    }
  }
  throw lastErr
}

export const COMPOSER = '.ProseMirror[contenteditable="true"], #prompt-textarea'

/* ───────────────────────── 控制面 ───────────────────────── */

/** 打开（或复用）项目落地页。
 *  hydrate 与"是否可见"无关（R5 复核已推翻旧结论）；只轮询 readyState + contenteditable 并设超时。 */
export async function openProject(projectUrl) {
  const tab = await openTab(projectUrl)
  const deadline = Date.now() + 30000
  let s = {}
  while (Date.now() < deadline) {
    await activateTab(tab.n)
    s = JSON.parse(String(await jsInTab(tab.n, 'JSON.stringify({ready:document.readyState,ce:document.querySelectorAll("[contenteditable=true]").length})')).trim())
    if (s.ready === 'complete' && s.ce > 0) return tab
    await sleep(1200)
  }
  throw new Error('项目页 30s 内未 hydrate（readyState=' + s.ready + ', contenteditable=' + s.ce + '）')
}

/**
 * 把文本写入输入框。
 * 只走 execCommand('insertText')：15KB 文本的合成 paste 事件实测无效；
 * 而"paste 后再 execCommand"会把同一段插两遍（ProseMirror 分帧落地）。
 */
export async function typeIntoComposer(n, text) {
  const js = `(async () => {
    const t = ${JSON.stringify(text)}
    const ce = document.querySelector('${COMPOSER}')
    if (!ce) return { ok: false, err: 'no-composer' }
    ce.focus()
    document.execCommand('selectAll', false, null)
    document.execCommand('delete', false, null)
    await new Promise(r => setTimeout(r, 500))
    const before = (ce.innerText || '').length
    const inserted = document.execCommand('insertText', false, t)
    let last = -1, len = 0, stable = 0
    for (let i = 0; i < 30; i++) {
      await new Promise(r => setTimeout(r, 300))
      len = (ce.innerText || '').length
      stable = len === last ? stable + 1 : 0
      last = len
      if (stable >= 2) break
    }
    return { ok: inserted && len >= t.length * 0.85 && len <= t.length * 1.6, inserted, before, want: t.length, got: len }
  })()`
  return execAsync(n, js, { tries: 120, gap: 400 })
}

/** 发送：优先真实 Enter（需要 Chrome 前台），否则点发送按钮；返回发送方式 */
export async function submit(n) {
  await activateTab(n)
  if (await isFrontmost()) {
    await trustedKey(36)
    await sleep(1500)
    const s = await domState(n)
    if (s.composer < 40 && /\/c\//.test(s.href)) return { via: 'enter' }
  }
  const r = JSON.parse(String(await jsInTab(n, `JSON.stringify((function(){
    var bs=[].slice.call(document.querySelectorAll('button')).filter(function(b){
      var l=(b.getAttribute('aria-label')||'')+(b.getAttribute('data-testid')||'')
      return /^(发送|Send)/.test(l.replace(/^\\s+/,'')) && b.offsetParent!==null && !b.disabled
    })
    if(!bs.length) return {ok:false}
    bs[bs.length-1].click()
    return {ok:true, aria:bs[bs.length-1].getAttribute('aria-label')}
  })())`)).trim())
  if (!r.ok) throw new Error('既没有真实 Enter 也没有可点的发送按钮')
  return { via: 'button', aria: r.aria }
}

/* ───────────────────────── 状态神谕 ───────────────────────── */

/** 纯 DOM 表面状态（只作代理信号，不能作为判断依据） */
export async function domState(n) {
  const js = 'JSON.stringify((function(){var bs=[].slice.call(document.querySelectorAll("button"));var L=function(b){return (b.getAttribute("aria-label")||"")+(b.getAttribute("data-testid")||"")};var ce=document.querySelector(".ProseMirror[contenteditable=true]");return {href:location.href,vis:document.visibilityState,stop:bs.filter(function(b){return /停止|Stop/.test(L(b))}).length,composer:ce?(ce.innerText||"").length:0,spinner:document.querySelectorAll("[class*=animate-spin],[role=progressbar]").length,body:document.body.innerText.length}})())'
  return JSON.parse(String(await jsInTab(n, js)).trim())
}

/**
 * 权威状态：直接问后端这条会话现在是什么样。
 * running 的判据是【消息节点的 status == 'in_progress'】，
 * 结束的判据是【最后一条 assistant 消息 end_turn=true && metadata.is_complete=true && finish_details.type=='stop'】。
 */
export function stateJs(convId) {
  return `(async () => {
    let s
    try {
      s = await fetch('/api/auth/session', { credentials: 'include' }).then(r => r.json())
    } catch (e) {
      return { ok: false, kind: 'network', detail: 'session fetch threw: ' + String(e).slice(0, 120) }
    }
    const id = ${JSON.stringify(String(convId || ''))} || location.pathname.split('/c/').pop().split('?')[0]
    let res
    try {
      res = await fetch('/backend-api/conversation/' + id, { headers: { Authorization: 'Bearer ' + s.accessToken } })
    } catch (e) {
      return { ok: false, kind: 'network', detail: 'conversation fetch threw: ' + String(e).slice(0, 120) }
    }
    if (!res.ok) {
      // 关键：HTTP 失败必须有类型，否则调用方会把 429 当成"还在跑"然后崩在字段读取上
      const ra = res.headers.get('retry-after')
      let snippet = ''
      try { snippet = (await res.text()).slice(0, 200) } catch (e) {}
      return { ok: false, kind: 'http', http: res.status, retryAfterMs: ra ? Number(ra) * 1000 : null, detail: snippet }
    }
    const c = await res.json()
    const msgs = (c.mapping ? Object.values(c.mapping) : []).map(m => m && m.message).filter(Boolean)
    const nodes = msgs.map(m => ({ id: m.id, role: m.author && m.author.role, status: m.status, end: m.end_turn, recipient: m.recipient, complete: !!(m.metadata && m.metadata.is_complete), finish: m.metadata && m.metadata.finish_details && m.metadata.finish_details.type, model: m.metadata && m.metadata.model_slug }))
    const lastAsst = msgs.filter(m => m.author && m.author.role === 'assistant').pop()
    const parts = (lastAsst && lastAsst.content && lastAsst.content.parts) || []
    const text = parts.map(p => (typeof p === 'string' ? p : '')).join('\\n')
    return {
      ok: true, id, title: c.title, convStatus: c.status, msgCount: msgs.length,
      running: nodes.some(x => x.status === 'in_progress'),
      errored: nodes.some(x => x.status === 'error'),
      last: nodes.slice(-3),
      lastAssistantText: text.slice(-8000),
      model: lastAsst && lastAsst.metadata && lastAsst.metadata.model_slug,
      thinkingEffort: lastAsst && lastAsst.metadata && lastAsst.metadata.thinking_effort
    }
  })()`
}

/** 重新加载 tab（网络/页面状态修复的第一步；不关不换） */
export async function reloadTab(n) {
  await osa(['-e', 'tell application "Google Chrome" to reload tab ' + n + (lastWindowId ? ' of window id ' + lastWindowId : ' of front window')])
  await sleep(2500)
}

export async function conversationState(n, convId) {
  return execAsync(n, stateJs(convId), { tries: 240, gap: 500 })
}

/** 把 HTTP/网络失败翻译成统一的失败类（单一实现，驱动与测试共用） */
export function classifyFailure(state) {
  if (!state) return { error: 'UNKNOWN', retryable: true, retryAfterMs: null }
  if (state.ok) return null
  if (state.kind === 'network') return { error: 'NETWORK_DOWN', retryable: true, retryAfterMs: null }
  const http = state.http || 0
  if (http === 429) return { error: 'RATE_LIMITED', retryable: true, retryAfterMs: state.retryAfterMs || null }
  if (http === 401 || http === 403) return { error: 'AUTH_EXPIRED', retryable: true, retryAfterMs: null }
  if (http >= 500) return { error: 'UPSTREAM', retryable: true, retryAfterMs: state.retryAfterMs || 30000 }
  return { error: 'HTTP_' + http, retryable: false, retryAfterMs: null }
}

/** 等一轮结束（心跳式轮询；authoritative，不依赖可见性）
 *  失败分类：网络断 / 429 限流 / 401 鉴权 / 5xx —— 都要能"等待"而不是"报错作废"。
 *  续期：只要 msgCount 或文本在长，就把 deadline 往后推（上限 maxTotalSec），
 *        避免"模型还在想但已过固定超时"被误杀。 */
export async function waitTurn(n, convId, { timeoutSec = 900, maxTotalSec = 2700, renewSec = 300, baseline = null, onTick } = {}) {
  const t0 = Date.now()
  let deadline = t0 + timeoutSec * 1000
  const hardDeadline = t0 + maxTotalSec * 1000
  let lastLen = -1
  let lastMsg = -1
  let rateHits = 0
  let netHits = 0
  while (Date.now() < deadline) {
    let s = null
    try { s = await conversationState(n, convId) } catch (e) {
      // 三态纪律：TAB_GONE / JS_DID_NOT_RUN 如实上报，不一律算"网络断"（评审指出会吞掉工装故障）
      const code = String(e.code || '')
      const msg = String(e.message || '')
      // 通道级故障（tab 没了 / 注入没跑 / AppleScript 超时）≠ 网络断：前者换 tab 重试即可
      const channel = code === 'TAB_GONE' || code === 'JS_DID_NOT_RUN' || code === 'TIMEOUT' || /execution error|AppleScript|timed out/i.test(msg)
      const err = channel ? 'CHANNEL_STALL' : 'NETWORK_DOWN'
      return { done: false, error: err, detail: (code || msg).slice(0, 120), elapsed: Math.round((Date.now() - t0) / 1000) }
    }
    const elapsed = Math.round((Date.now() - t0) / 1000)
    const fail = classifyFailure(s)
    if (fail) {
      if (fail.error === 'RATE_LIMITED' && rateHits < 12) {
        // 自己的轮询也会撞限流：按 Retry-After 退避后继续，不判本轮失败
        rateHits++
        const waitMs = Math.max(fail.retryAfterMs || 0, 30000)
        if (onTick) onTick({ elapsed, running: true, msgCount: lastMsg, lastAssistantText: '', failure: 'RATE_LIMITED(退避 ' + Math.round(waitMs / 1000) + 's, 第' + rateHits + '次)' })
        await sleep(waitMs)
        continue
      }
      if (fail.error === 'NETWORK_DOWN' && netHits < 3) {
        // 单次 fetch 失败多半是页面状态坏了，不是网断了：reload 后继续
        netHits++
        if (onTick) onTick({ elapsed, running: true, msgCount: lastMsg, lastAssistantText: '', failure: 'NETWORK(重载第' + netHits + '次)' })
        try { await reloadTab(n) } catch (e) {}
        await sleep(8000)
        continue
      }
      if (onTick) onTick({ elapsed, running: false, msgCount: 0, lastAssistantText: '', failure: fail.error })
      return { done: false, ...fail, elapsed, state: s }
    }
    if (onTick) onTick({ elapsed, running: s.running, msgCount: s.msgCount, lastAssistantText: s.lastAssistantText, state: s })
    const progressed = s.msgCount !== lastMsg || s.lastAssistantText.length !== lastLen
    if (progressed) { lastMsg = s.msgCount; lastLen = s.lastAssistantText.length; deadline = Math.min(hardDeadline, Math.max(deadline, Date.now() + renewSec * 1000)) }
    if (s.running) { await sleep(12000); continue }
    const last = s.last && s.last[s.last.length - 1]
    // 完成判据必须同时满足：本回合新增的 assistant 节点 + 正常收尾。
    // 只看 mapping 末节点会读到上一轮的"已完成"消息（评审 P1）。
    const isNew = !baseline || s.msgCount > (baseline.msgCount || 0) || (last && last.id !== baseline.lastId)
    const clean = last && last.role === 'assistant' && last.end === true && last.complete === true && last.finish === 'stop'
    if (isNew && clean) return { done: true, elapsed, state: s }
    if (s.errored) return { done: false, error: 'TURN_ERROR', elapsed, state: s }
    await sleep(9000)
  }
  return { done: false, error: 'TIMEOUT', elapsed: Math.round((Date.now() - t0) / 1000), state: await conversationState(n, convId).catch(() => null) }
}

/** 认领"已经发出去但没记下 convId"的孤儿会话（防重复发送） */
export async function adoptConversation(n, { sinceMs, gizmoId = null } = {}) {
  const l = await listChats(n, { limit: 12 })
  const cands = (l.items || []).filter((c) => {
    const ts = Date.parse(c.created || c.updated || 0) || 0
    const inWindow = !sinceMs || ts >= sinceMs - 5000
    const inProject = !gizmoId || c.gizmo === gizmoId
    return inWindow && inProject
  })
  return cands.length ? cands[0] : null
}

/* ───────────────────────── 会话清单 ───────────────────────── */

/** 会话列表（带 gizmo_id → 可筛出某个项目下的全部聊天） */
export async function listChats(n, { limit = 28, order = 'updated' } = {}) {
  const js = `(async () => {
    const s = await fetch('/api/auth/session', { credentials: 'include' }).then(r => r.json())
    const j = await fetch('/backend-api/conversations?offset=0&limit=${limit}&order=${order}', { headers: { Authorization: 'Bearer ' + s.accessToken } }).then(r => r.json())
    return { total: j.total, items: (j.items || []).map(i => ({ id: i.id, title: i.title, gizmo: i.gizmo_id, asyncStatus: i.async_status, updated: i.update_time, created: i.create_time, starred: i.is_starred, archived: i.is_archived })) }
  })()`
  return execAsync(n, js, { tries: 80, gap: 500 })
}

export { saveArtifact, discoverFileUrls }