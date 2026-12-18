// probes/mn/pool.mjs — P1 架构：发送串行 + **单循环监控** + 神谕判定后才门禁 + 增量账本
// 为什么单循环：AppleScript 是单通道，5 个并发轮询会互相踩踏（实测 22–33s 就报 CHANNEL_STALL）
import fs from 'node:fs'
import path from 'node:path'
import { openProject, typeIntoComposer, submit, domState, conversationState, reloadTab } from '../../core/src/operator.mjs'
import { findTab, sleep } from '../../core/src/chrome.mjs'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')
const argv = process.argv.slice(2)
const flag = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d }
const PROJECT = flag('project', 'https://chatgpt.com/g/g-p-6b1125fb4b2081919988073db517ade1/project')
const REPO = flag('repo', '1998x-stack/math-notes')
const SLOTS = Number(flag('slots', 5)), MAX = Number(flag('max-batches', 10))
const CYCLE = Number(flag('cycle', 40000)), WAIT = Number(flag('wait', 2700))
const queue = JSON.parse(fs.readFileSync(path.resolve(root, flag('queue', 'runs/mn-queue.json')), 'utf8'))
const ledPath = path.resolve(root, flag('ledger', 'runs/mn-pool.json'))
const led = fs.existsSync(ledPath) ? JSON.parse(fs.readFileSync(ledPath, 'utf8')) : { batches: {} }
const save = () => { led.heartbeatAt = new Date().toISOString(); fs.mkdirSync(path.dirname(ledPath), { recursive: true }); fs.writeFileSync(ledPath, JSON.stringify(led, null, 1)) }
const log = (o) => console.log(new Date().toISOString().slice(11, 19) + ' ' + JSON.stringify(o))
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const done = (b) => ['DONE'].includes(b.verdict)

const pending = queue.batches.filter((b) => !done(led.batches[b.batchId] || {}))
let cursor = 0
const takeBatch = () => (cursor < pending.length && cursor < MAX ? pending[cursor++] : null)
const slots = []

async function sendPrompt(batch) {
  const text = fs.readFileSync(path.resolve(root, 'prompts/math-notes/' + batch.batchId + '.md'), 'utf8')
  for (let attempt = 1; attempt <= 2; attempt++) {
    const tab = await openProject(PROJECT)
    let ready = false
    for (let i = 0; i < 20; i++) { await sleep(1000); const st = await domState(tab.n).catch(() => null); if (st && st.composer >= 1) { ready = true; break } }
    if (!ready) { log({ phase: 'tab-not-ready', batch: batch.batchId, attempt }); continue }
    const ins = await typeIntoComposer(tab.n, text)
    if (!ins.ok) { log({ phase: 'insert-retry', batch: batch.batchId, attempt, got: ins.got }); continue }
    const via = (await submit(tab.n)).via
    let convId = '', opt = ''
    for (let i = 0; i < 40; i++) {
      await sleep(700)
      const st = await domState(tab.n).catch(() => null); if (!st) continue
      const m = st.href.match(/\/c\/([^?]+)/); const raw = m ? decodeURIComponent(m[1]) : ''
      if (st.composer < 40 && raw) { if (UUID.test(raw)) { convId = raw; break } if (raw !== opt) opt = raw }
    }
    if (convId) return { convId, tab: tab.n, via }
  }
  throw new Error('SEND_FAILED')
}

async function gate(batch) {
  const r = await fetch('https://api.github.com/repos/' + REPO + '/compare/main...' + batch.branch, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'mn-pool' } })
  if (r.status !== 200) return { verdict: 'BRANCH_MISSING', status: r.status }
  const j = await r.json()
  const files = (j.files || []).map((f) => f.filename)
  const exp = new Set(batch.expected), figRe = /\/png\/fig-\d{2}\.png$/
  const covered = batch.expected.filter((p) => files.includes(p))
  const extra = files.filter((f) => !exp.has(f) && !figRe.test(f))
  return { verdict: extra.length ? 'BOUNDARY_VIOLATION' : (covered.length === batch.expected.length ? 'DONE' : (covered.length ? 'PARTIAL' : 'EMPTY')),
    covered: covered.length, expected: batch.expected.length, figPng: files.filter((f) => figRe.test(f)).length, missing: batch.expected.filter((p) => !files.includes(p)), extra: extra.slice(0, 5), commits: j.ahead_by || 0 }
}

async function fillIdle() {
  for (const s of slots) {
    if (s.batch || s.sending) continue
    const batch = takeBatch(); if (!batch) continue
    s.sending = true
    const rec = led.batches[batch.batchId] = { ...(led.batches[batch.batchId] || {}), batchId: batch.batchId, branch: batch.branch, slot: s.id, attempts: ((led.batches[batch.batchId] || {}).attempts || 0) + 1, startedAt: new Date().toISOString() }
    save(); log({ slot: s.id, phase: 'send', batch: batch.batchId, topics: batch.topics.length })
    try {
      const r = await sendPrompt(batch)
      rec.convId = r.convId; rec.via = r.via; rec.sentAt = new Date().toISOString(); save()
      s.batch = batch; s.convId = r.convId; s.tab = r.tab; s.t0 = Date.now(); s.chFail = 0
      log({ slot: s.id, phase: 'sent', batch: batch.batchId, conv: r.convId.slice(-6), via: r.via })
    } catch (e) { rec.verdict = 'SEND_FAILED'; rec.error = String(e.message).slice(0, 60); save(); log({ slot: s.id, phase: 'send-failed', batch: batch.batchId }) }
    s.sending = false
  }
}

async function pollSlot(s) {
  const r = { ok: true }
  let st = null
  try { st = await conversationState(s.tab, s.convId) } catch (e) { st = { ok: false, kind: 'channel', detail: String(e.code || e.message).slice(0, 60) } }
  const rec = led.batches[s.batch.batchId]
  if (!st.ok) {
    s.chFail = (s.chFail || 0) + 1
    log({ slot: s.id, phase: 'poll-fail', n: s.chFail, detail: st.detail || st.http || 'network' })
    if (s.chFail === 3) { try { await reloadTab(s.tab) } catch (e) {} }
    if (s.chFail >= 6) { rec.verdict = 'CHANNEL_GIVEUP'; rec.turn = { error: 'channel' }; save(); log({ slot: s.id, phase: 'slot-recycle', batch: s.batch.batchId }); s.batch = null; s.convId = null; s.tab = null }
    return
  }
  s.chFail = 0
  const last = st.last && st.last[st.last.length - 1]
  const isNew = st.msgCount > (s.baseMsg || 0)
  const clean = last && last.role === 'assistant' && last.end === true && last.complete === true && last.finish === 'stop'
  log({ slot: s.id, batch: s.batch.batchId, msgs: st.msgCount, running: st.running, rec: last && last.recipient, sec: Math.round((Date.now() - s.t0) / 1000) })
  if (!st.running && clean && isNew) {
    const sec = Math.round((Date.now() - s.t0) / 1000)
    rec.turn = { done: true, sec }; save()
    const g = await gate(s.batch); rec.gate = g; rec.verdict = g.verdict; rec.finishedAt = new Date().toISOString(); save()
    log({ slot: s.id, phase: 'gate', batch: s.batch.batchId, verdict: g.verdict, covered: g.covered + '/' + g.expected, fig: g.figPng })
    s.batch = null; s.convId = null; s.tab = null
    return
  }
  if ((Date.now() - s.t0) / 1000 > WAIT) { rec.verdict = 'TIMEOUT'; rec.turn = { done: false, error: 'timeout' }; save(); log({ slot: s.id, phase: 'timeout', batch: s.batch.batchId }); s.batch = null; s.convId = null; s.tab = null }
}

for (let i = 0; i < SLOTS; i++) slots.push({ id: i + 1, batch: null })
log({ phase: 'pool-start', slots: SLOTS, pending: pending.length, cap: MAX, cycleSec: CYCLE / 1000 })
let idleRounds = 0
while (true) {
  await fillIdle()
  const active = slots.filter((s) => s.batch)
  if (!active.length) { idleRounds++; if (idleRounds > 2) break; await sleep(3000); continue }
  idleRounds = 0
  for (const s of active) { await pollSlot(s); await sleep(1500) }
  await sleep(CYCLE)
}
const all = Object.values(led.batches)
log({ phase: 'pool-end', done: all.filter((b) => b.verdict === 'DONE').length, partial: all.filter((b) => b.verdict === 'PARTIAL').length, total: all.length })
