// lib/batch.mjs — 批量编排：状态机 + 原子账本 + 失败分类（纯逻辑，可离线单测）
// 由 2026-12-17 的可靠性评审驱动重写：4 个 P0 全部在这里落地。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

export const DEFAULT_POLICY = {
  concurrency: 1,
  perItemTimeoutSec: 900,
  maxTotalSec: 2700,
  gapMs: 45000,
  maxAttempts: 2,
  backoffMs: [60000, 180000],
  rateLimitBackoffMs: [30000, 300000, 2700000],
  minPages: 4,   // 代码默认宽松；job.json 生产值 6，verify 读 job.json
  minBytes: 20000,
  superviseEvery: 10,
  maxTabs: 40,
}

/** 失败类（唯一枚举，日志/账本/测试共用） */
export const FAILURE = {
  NETWORK_DOWN: { retryable: true, kind: 'net' },
  RATE_LIMITED: { retryable: true, kind: 'rate' },
  AUTH_EXPIRED: { retryable: true, kind: 'auth' },
  UPSTREAM: { retryable: true, kind: 'http' },
  TIMEOUT: { retryable: true, kind: 'timeout' },
  TURN_ERROR: { retryable: true, kind: 'turn' },
  INSERT_FAILED: { retryable: true, kind: 'control' },
  SEND_UNCONFIRMED: { retryable: true, kind: 'control' },
  TAB_GONE: { retryable: true, kind: 'tab' },
  CHANNEL_STALL: { retryable: true, kind: 'channel' },   // AppleScript/页面卡住 ≠ 断网：换 tab 重试，不要冷却
  ARTIFACT_SHAPE: { retryable: true, kind: 'artifact' },
  // 产物面的具体失败都必须有名有姓，否则会被折叠成 UNKNOWN（真实跑踩到）
  ESTUARY_NO_PREVIEW_BUTTON: { retryable: true, kind: 'artifact' },
  ESTUARY_NOT_PDF: { retryable: true, kind: 'artifact' },
  ESTUARY_AMBIGUOUS: { retryable: true, kind: 'artifact' },
  ESTUARY_NONE_AFTER_PREVIEW: { retryable: true, kind: 'artifact' },
  CHUNK_SHORT: { retryable: true, kind: 'artifact' },
  ARTIFACT_SIZE_MISMATCH: { retryable: true, kind: 'artifact' },
  PAGE_GATE: { retryable: false, kind: 'gate' },
  UNKNOWN: { retryable: true, kind: 'unknown' },
}
export const classify = (err) => {
  const raw = String(err || '').trim()
  const key = raw.toUpperCase().replace(/[^A-Z_]/g, '_')
  for (const k of Object.keys(FAILURE)) if (key.includes(k)) return { error: k, ...FAILURE[k], raw }
  // 未知错误保留原文（否则日志里只剩 UNKNOWN，等于把现场毁掉）
  return { error: raw ? 'UNKNOWN:' + raw.slice(0, 60) : 'UNKNOWN', ...FAILURE.UNKNOWN, raw }
}

export const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 16)

/** 通用 JSON 读写（prompts meta 等非账本文件用）；账本请用 loadManifest/saveManifest */
export const readJson = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')) } catch (e) { if (e.code === 'ENOENT') return d; throw e } }
export const writeJson = (p, v) => { fs.mkdirSync(path.dirname(p), { recursive: true }); const t = p + '.tmp'; fs.writeFileSync(t, JSON.stringify(v, null, 1)); fs.renameSync(t, p) }

/* ───────────── 账本：原子写 + 坏账本拒绝启动 ───────────── */

export function loadManifest(manifestPath) {
  if (!fs.existsSync(manifestPath)) return { items: [], createdAt: new Date().toISOString() }
  const raw = fs.readFileSync(manifestPath, 'utf8')
  try {
    const m = JSON.parse(raw)
    if (!m || !Array.isArray(m.items)) throw new Error('缺 items 数组')
    return m
  } catch (e) {
    // 绝不以空账本兜底：那会让整批重发
    const err = new Error('MANIFEST_CORRUPT: ' + manifestPath + ' :: ' + e.message + '（备份在 ' + manifestPath + '.bak）')
    err.code = 'MANIFEST_CORRUPT'
    throw err
  }
}

export function saveManifest(manifestPath, m) {
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true })
  const tmp = manifestPath + '.tmp'
  const body = JSON.stringify(m, null, 1)
  const fd = fs.openSync(tmp, 'w')
  try { fs.writeFileSync(fd, body); fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
  if (fs.existsSync(manifestPath)) { try { fs.copyFileSync(manifestPath, manifestPath + '.bak') } catch {} }
  fs.renameSync(tmp, manifestPath)   // 原子替换
}

/* ───────────── 选择与状态机（纯函数） ───────────── */

const RESELECTABLE = new Set(['pending', 'error', 'timeout', 'paused', 'network-down', 'rate-limited', 'blocked'])

export function selectPending(items, manifest, { limit = 0 } = {}) {
  const byId = new Map((manifest.items || []).map((i) => [i.id, i]))
  const picked = []
  const skipped = []
  for (const it of items) {
    const m = byId.get(it.id)
    if (!m) { picked.push({ ...it, attempt: 1 }); continue }
    if (m.verdict === 'done' || m.verdict === 'give-up') { skipped.push({ id: it.id, why: m.verdict }); continue }
    // paused / rate-limited / blocked 必须可重选，否则一次抖动就把这条永久丢掉（P0）
    if (RESELECTABLE.has(m.verdict) || m.verdict === undefined) { picked.push({ ...it, attempt: (m.attempts || 0) + 1 }); continue }
    skipped.push({ id: it.id, why: 'unknown-verdict:' + m.verdict })
  }
  return { picked: limit ? picked.slice(0, limit) : picked, skipped }
}

export function nextAction(entry, ctx = {}) {
  const c = { ...DEFAULT_POLICY, ...ctx }
  const e = entry || {}
  if (!e.id) return { action: 'fail', reason: 'no-id' }
  if (e.verdict === 'done') return { action: 'done', reason: 'already-done' }
  if (e.verdict === 'give-up') return { action: 'give-up', reason: 'attempts-exhausted' }
  if (!e.convId) return { action: 'send', reason: 'no-conversation-yet' }
  if (!e.turnDoneAt) {
    const last = classify(e.lastError || e.oracleError)   // oracleError 是旧字段名，保留兼容
    if (last.error === 'RATE_LIMITED') return { action: 'pause', reason: 'rate-limited' }
    if (last.error === 'NETWORK_DOWN') return { action: 'pause', reason: 'network-down' }
    if (last.error === 'AUTH_EXPIRED') return { action: 'pause', reason: 'auth-expired' }
    const elapsed = e.startedAt ? (Date.now() - new Date(e.startedAt).getTime()) / 1000 : 0
    if (elapsed > (e.maxTotalSec || c.maxTotalSec)) return { action: 'timeout', reason: 'exceeded ' + (e.maxTotalSec || c.maxTotalSec) + 's' }
    return { action: 'wait', reason: 'turn-not-finished' }
  }
  if (!e.artifact) return { action: 'artifact', reason: 'no-artifact-yet' }
  if (!e.artifact.isPdf) return { action: 'retry-artifact', reason: 'not-a-pdf' }
  if ((e.artifact.pages || 0) < c.minPages) return { action: 'retry-artifact', reason: 'pages<' + c.minPages }
  if ((e.artifact.bytes || 0) < c.minBytes) return { action: 'retry-artifact', reason: 'bytes<' + c.minBytes }
  return { action: 'done', reason: 'verified' }
}

export function backoffFor(attempt, policy = DEFAULT_POLICY) {
  const arr = policy.backoffMs || DEFAULT_POLICY.backoffMs
  return arr[Math.min(Math.max(attempt - 1, 0), arr.length - 1)]
}
export function rateLimitBackoffFor(n, policy = DEFAULT_POLICY) {
  const arr = policy.rateLimitBackoffMs || DEFAULT_POLICY.rateLimitBackoffMs
  return arr[Math.min(Math.max(n - 1, 0), arr.length - 1)]
}

export function summarize(manifest) {
  const items = manifest.items || []
  const by = {}
  for (const i of items) by[i.verdict || 'pending'] = (by[i.verdict || 'pending'] || 0) + 1
  const durations = items.map((i) => i.timing && i.timing.totalMs).filter((x) => typeof x === 'number').sort((a, b) => a - b)
  const pct = (p) => (durations.length ? durations[Math.min(durations.length - 1, Math.floor(durations.length * p))] : null)
  return { total: items.length, ...by, p50Ms: pct(0.5), p90Ms: pct(0.9) }
}

/* ───────────── 运行器 ───────────── */

export async function runBatch({ items, manifestPath, policy = {}, driver, hooks = {}, sleepFn = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now() }) {
  const pol = { ...DEFAULT_POLICY, ...policy }
  const manifest = loadManifest(manifestPath)      // 坏账本直接抛 MANIFEST_CORRUPT
  manifest.items = manifest.items || []
  const save = () => { manifest.heartbeatAt = new Date().toISOString(); saveManifest(manifestPath, manifest) }
  // 单实例闸门：两个终端同时跑 = 同一批发两遍
  const lockPath = manifestPath + '.lock'
  try {
    fs.writeFileSync(lockPath, String(process.pid), { flag: 'wx' })
  } catch (e) {
    const ageMin = (Date.now() - fs.statSync(lockPath).mtimeMs) / 60000
    if (ageMin < 360) { const err = new Error('LOCKED: 已有实例在跑（pid ' + fs.readFileSync(lockPath, 'utf8').trim() + '，' + Math.round(ageMin) + ' 分钟前）'); err.code = 'LOCKED'; throw err }
    fs.writeFileSync(lockPath, String(process.pid))
  }
  process.once('exit', () => { try { fs.unlinkSync(lockPath) } catch {} })
  const emit = (e) => { if (hooks.onEvent) hooks.onEvent(e); else console.log(JSON.stringify(e)) }
  const find = (id) => manifest.items.find((i) => i.id === id)

  // 冷却期必须先守约（进程被杀过，重启也不能立刻再撞限流）
  if (manifest.cooldownUntil && new Date(manifest.cooldownUntil).getTime() > now()) {
    emit({ phase: 'cooldown', until: manifest.cooldownUntil })
    return { stopped: true, paused: true, reason: 'cooldown', summary: summarize(manifest) }
  }

  const pre = await driver.preflight()
  if (!pre.ok) { emit({ phase: 'preflight', ok: false, reason: pre.reason || 'failed' }); return { stopped: true, paused: true, reason: 'preflight', summary: summarize(manifest) } }

  const { picked, skipped } = selectPending(items, manifest, { limit: pol.limit || 0 })
  emit({ phase: 'plan', picked: picked.length, skipped: skipped.length, policy: pol })

  let paused = false, pausedReason = null, consecutiveFailures = 0, processed = 0

  outer:
  for (let idx = 0; idx < picked.length; idx++) {
    const it = picked[idx]
    let entry = find(it.id)
    if (!entry) { entry = { id: it.id, title: it.title, attempts: 0, verdict: 'pending' }; manifest.items.push(entry) }

    // 发送前先记账：即使进程在 send 期间被杀，也知道"这条已经动过"
    entry.sendStartedAt = new Date().toISOString()
    entry.promptSha = it.promptSha || null
    save()

    const t0 = now()
    for (let round = 1; round <= pol.maxAttempts; round++) {
      entry.verdict = 'pending'
      save()
      emit({ phase: 'item-start', id: it.id, attempt: (entry.attempts || 0) + 1 })
      let gateFailure = null
      const tRound = now()
      try {
        if (!entry.convId) {
          entry.attempts = (entry.attempts || 0) + 1    // 只有真发出去才算一次尝试
          const sent = await driver.send(it)
          if (!sent || !sent.convId) throw new Error('SEND_UNCONFIRMED')
          entry.convId = sent.convId
          entry.href = sent.href
          entry.via = sent.via
          entry.sentAt = new Date().toISOString()
          entry.sendStartedAt = null
          save()
          emit({ phase: 'sent', id: it.id, convId: entry.convId, via: entry.via, attempt: entry.attempts })
        }
        if (!entry.turnDoneAt) {
          const w = await driver.waitTurn(entry.convId, { timeoutSec: pol.perItemTimeoutSec, maxTotalSec: pol.maxTotalSec })
          if (!w || !w.done) {
            const cls = classify(w && w.error)
            if (cls.kind === 'channel') {
              // 换一次控制页再试同一轮，不升级成整批暂停、不写冷却
              entry.lastError = cls.error
              save()
              emit({ phase: 'channel-retry', id: it.id, detail: (w && w.detail) || cls.error })
              throw new Error('CHANNEL_STALL')
            }
            if (cls.kind === 'rate' || cls.kind === 'net' || cls.kind === 'auth') {
              const wait = w.retryAfterMs || rateLimitBackoffFor(entry.attempts, pol)
              manifest.cooldownUntil = new Date(now() + wait).toISOString()
              entry.verdict = cls.kind === 'rate' ? 'rate-limited' : (cls.kind === 'net' ? 'paused' : 'blocked')
              entry.lastError = cls.error
              save()
              emit({ phase: 'paused', id: it.id, reason: cls.error, cooldownUntil: manifest.cooldownUntil })
              paused = true; pausedReason = cls.error
              break outer
            }
            entry.lastError = cls.error
            throw new Error(cls.error)
          }
          entry.turnDoneAt = new Date().toISOString()
          entry.lastError = null
          const ln = w.state && w.state.last && w.state.last[w.state.last.length - 1]
          entry.lastRecipient = (ln && ln.recipient) || null
          entry.timing = { ...(entry.timing || {}), waitMs: now() - tRound }
          save()
          emit({ phase: 'turn-done', id: it.id, waitSec: Math.round((now() - tRound) / 1000) })
        }
        // 每轮都强制重取产物：页数不达标时复用旧字节是死循环（P1）
        const a = await driver.artifact(entry.convId, it.id, { force: true })
        entry.artifact = { isPdf: !!a.isPdf, pages: a.pages || 0, bytes: a.bytes || 0, file: a.file || null }
        entry.timing = { ...(entry.timing || {}), artifactMs: now() - tRound }
        save()
        emit({ phase: 'artifact', id: it.id, pages: entry.artifact.pages, bytes: entry.artifact.bytes })

        const act = nextAction(entry, pol)
        entry.lastAction = act
        if (act.action === 'done') {
          entry.verdict = 'done'
          entry.timing = { ...(entry.timing || {}), totalMs: now() - t0 }
          save()
          emit({ phase: 'item-end', id: it.id, verdict: 'done', totalSec: Math.round((now() - t0) / 1000) })
          consecutiveFailures = 0
          break
        }
        if (act.action === 'give-up') { entry.verdict = 'give-up'; save(); emit({ phase: 'give-up', id: it.id }); break }
        gateFailure = act
        throw new Error(act.action === 'retry-artifact' ? 'ARTIFACT_SHAPE' : 'UNKNOWN')
      } catch (e) {
        const cls = classify(e.message)
        entry.lastError = String(e.message || e).slice(0, 300)
        consecutiveFailures++
        const terminal = cls.error === 'SEND_UNVERIFIED'   // 不确定是否已发出 → 交人工，绝不自动重发
        // 用"轮次"判耗尽：attempts 只记发送次数，质量门重试不该被它挡住
        const exhausted = terminal || round >= pol.maxAttempts
        entry.verdict = terminal ? 'blocked' : (exhausted ? 'give-up' : 'error')
        save()
        emit({ phase: 'item-error', id: it.id, attempts: entry.attempts, error: cls.error, gate: gateFailure ? gateFailure.reason : null, exhausted })
        if (exhausted) { emit({ phase: 'give-up', id: it.id }); break }
        await sleepFn(backoffFor(Math.max(1, entry.attempts || 1), pol))
      }
    }

    processed++
    // 监督：定期重跑 preflight（睡眠/关窗/Chrome 重启后通道可能已经不可用）
    if (pol.superviseEvery && processed % pol.superviseEvery === 0) {
      const p2 = await driver.preflight()
      emit({ phase: 'supervise', ok: p2.ok, at: processed })
      if (!p2.ok) { paused = true; pausedReason = 'supervise-preflight'; break }
    }
    if (idx < picked.length - 1) await sleepFn(pol.gapMs)
  }
  save()
  return { stopped: paused, paused, reason: pausedReason, consecutiveFailures, summary: summarize(manifest) }
}