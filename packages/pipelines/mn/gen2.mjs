// probes/mn/gen2.mjs — 硬时钟窗口：发出后 20 分钟**整**关窗，立即开下一个；gate 异步不阻塞
import fs from 'node:fs'
import path from 'node:path'
import { openProject, typeIntoComposer, submit, domState, conversationState, reloadTab } from '../../core/src/operator.mjs'
import { closeTab, sleep } from '../../core/src/chrome.mjs'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')
const argv = process.argv.slice(2)
const flag = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d }
const PROJECT = flag('project', 'https://chatgpt.com/g/g-p-6b1125fb4b2081919988073db517ade1/project')
const SLOTS = Number(flag('slots', 5)), MIN = Number(flag('minutes', 20)), PER = Number(flag('per-slot', 2))
const queue = JSON.parse(fs.readFileSync(path.resolve(root, flag('queue', 'runs/mn-queue.json')), 'utf8'))
const ledPath = path.resolve(root, 'runs/mn-gen.json')
const led = fs.existsSync(ledPath) ? JSON.parse(fs.readFileSync(ledPath, 'utf8')) : { batches: {}, gens: [] }
const save = () => { led.heartbeatAt = new Date().toISOString(); fs.writeFileSync(ledPath, JSON.stringify(led, null, 1)) }
const log = (o) => console.log(new Date().toISOString().slice(11, 19) + ' ' + JSON.stringify(o))
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function pkgPrompt(pkgs) {
  const out = ['# 任务：本窗口负责 ' + pkgs.length + ' 个批次（每批 10 个 topic，6 文件/topic）', '', '仓库 1998x-stack/math-notes（main）。**逐批串行**，每批单独分支 + PR。']
  pkgs.forEach((b, i) => {
    out.push('', '### 批次 ' + (i + 1) + '：' + b.batchId, '- 分支：`' + b.branch + '`', '- topic（' + b.topics.length + '，应产出 ' + b.expected.length + ' 个 note.html）：')
    out.push(b.topics.map((t) => '- ' + t).join('\n'))
  })
  out.push('', '## 每个文件改什么', '1. 内容：开头三句给钩子；小标题分层；一段一件事；定义后跟例子；结尾一句结论。', '2. 平台：wechat 完整叙述；xiaohongshu 短句多分段开头钩子；douyin 口语节奏快。', '3. 双语：中英内容等价、术语同一套；回答开头先写术语表。', '4. 配图（必做）：每个平台目录 1–3 张 `png/fig-NN.png`，HTML 用 `<img src="png/fig-01.png" alt="…">` 引用并加图注；不动 `card-NN.png`。')
  out.push('', '## 硬约束', '- ❌ 不改 `<style>`/CSS/字体/色板；❌ 不改品牌文案与页脚', '- ❌ MathML 保持 MathML；❌ 不引入外部资源', '- ❌ 除 `png/fig-NN.png` 外不新建文件；不改 `data/` `schemas/` `tools/` `profiles.json`')
  out.push('', '## 自检（每批提交前）', '逐文件 diff 确认 `<style>`/`<head>` 未变；每个 `<img>` 指向的 fig 存在且 alt 非空；fig 序号连续；公式块数不减；无外部资源。')
  out.push('', '## 交付', '- commit：`notes(opt): <batchId> refresh content & inline layout`', '- PR 描述含自检结果 / 术语表 / 机器块 `<!-- CHANGED-PATHS ... -->`（**只列真正改过的文件**）')
  out.push('', '## 时间', '本窗口约 ' + MIN + ' 分钟。**完成一批就提交开 PR，再进下一批**；到点未完成不要交半成品，在回答里列出已完成/未开始。')
  return out.join('\n')
}

let sendChain = Promise.resolve()
const lock = (fn) => { const p = sendChain.then(fn, fn); sendChain = p.catch(() => {}); return p }
async function sendPrompt(text) {
  return lock(async () => {
    const tab = await openProject(PROJECT)
    let ok = false
    for (let i = 0; i < 90; i++) { await sleep(1000); const st = await domState(tab.n).catch(() => null); if (st && st.composer >= 1) { ok = true; break } }
    if (!ok) { try { await reloadTab(tab.n) } catch (e) {} for (let i = 0; i < 45; i++) { await sleep(1000); const st = await domState(tab.n).catch(() => null); if (st && st.composer >= 1) { ok = true; break } } }
    if (!ok) throw new Error('HYDRATE_TIMEOUT')
    const ins = await typeIntoComposer(tab.n, text)
    if (!ins.ok) throw new Error('INSERT_FAILED')
    const via = (await submit(tab.n)).via
    for (let i = 0; i < 40; i++) {
      await sleep(700)
      const st = await domState(tab.n).catch(() => null); if (!st) continue
      const m = st.href.match(/\/c\/([^?]+)/); const raw = m ? decodeURIComponent(m[1]) : ''
      if (st.composer < 40 && UUID.test(raw)) return { convId: raw, tab: tab.n, win: tab.win, via }
    }
    throw new Error('SEND_UNVERIFIED')
  })
}

async function gate(batch) {
  try {
    const r = await fetch('https://api.github.com/repos/1998x-stack/math-notes/compare/main...' + batch.branch, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'mn-gen2' } })
    if (r.status !== 200) return { verdict: 'NOT_STARTED', status: r.status }
    const j = await r.json()
    const files = (j.files || []).map((f) => f.filename)
    const exp = new Set(batch.expected), figRe = /\/png\/fig-\d{2}\.png$/
    const covered = batch.expected.filter((p) => files.includes(p))
    const extra = files.filter((f) => !exp.has(f) && !figRe.test(f))
    return { verdict: extra.length ? 'BOUNDARY_VIOLATION' : (covered.length === batch.expected.length ? 'DONE' : (covered.length ? 'PARTIAL' : 'EMPTY')), covered: covered.length, expected: batch.expected.length, figPng: files.filter((f) => figRe.test(f)).length }
  } catch (e) { return { verdict: 'GATE_ERROR', error: String(e.message).slice(0, 50) } }
}

const pending = queue.batches.filter((b) => !['DONE'].includes((led.batches[b.batchId] || {}).verdict))
let cursor = 0
const takePkg = () => { const p = []; while (p.length < PER && cursor < pending.length) p.push(pending[cursor++]); return p }
const live = []

async function monitor() {
  for (;;) { await sleep(60000); if (!live.length) { if (cursor >= pending.length) return; continue } for (const s of [...live]) { try { const st = await conversationState(s.tab, s.convId); log({ slot: s.slot, batch: s.batches[0].batchId, msgs: st.msgCount, running: st.running, left: Math.max(0, Math.round((s.deadline - Date.now()) / 1000)) + 's', http: st.http || '' }) } catch (e) { log({ slot: s.slot, phase: 'poll-err', e: String(e.code || e.message).slice(0, 40) }) } await sleep(1500) } }
}

async function window_(slot) {
  for (;;) {
    const pkgs = takePkg()
    if (!pkgs.length) return
    const batch = pkgs[0]
    const rec = led.batches[batch.batchId] || (led.batches[batch.batchId] = { batchId: batch.batchId, branch: batch.branch })
    rec.slot = slot; rec.startedAt = new Date().toISOString(); save()
    let sent, tries = 0, lastErr = ''
    while (!sent && tries < 3) {
      tries++
      try { sent = await sendPrompt(pkgPrompt(pkgs)) }
      catch (e) { lastErr = String(e.message).slice(0, 40); log({ slot, phase: 'send-retry', n: tries, e: lastErr }); if (tries < 3) await sleep([15000, 45000][tries - 1]) }
    }
    if (!sent) { log({ slot, phase: 'send-failed-final', e: lastErr }); for (const b of pkgs) { const r = led.batches[b.batchId] || (led.batches[b.batchId] = { batchId: b.batchId, branch: b.branch }); r.verdict = 'SEND_FAILED'; r.error = lastErr }; save(); await sleep(30000); continue }
    for (const b of pkgs) { const r = led.batches[b.batchId] || (led.batches[b.batchId] = { batchId: b.batchId, branch: b.branch }); r.convId = sent.convId; r.slot = slot; save() }
    const deadline = Date.now() + MIN * 60000
    const s = { slot, ...sent, pkgs, batches: pkgs, deadline }
    live.push(s)
    log({ slot, phase: 'window-open', conv: sent.convId.slice(-6), batches: pkgs.map((b) => b.batchId), closeAt: new Date(deadline).toISOString().slice(11, 19) })
    await sleep(Math.max(0, deadline - Date.now()))
    await sleep(25000)
    const i = live.indexOf(s); if (i >= 0) live.splice(i, 1)
    await closeTab({ n: sent.tab, win: sent.win }).catch(() => {})
    log({ slot, phase: 'window-closed', conv: sent.convId.slice(-6) })
    for (const b of pkgs) { gate(b).then((g) => { const r = led.batches[b.batchId]; r.gate = g; r.verdict = g.verdict; save(); log({ batch: b.batchId, verdict: g.verdict, covered: g.covered + '/' + g.expected, fig: g.figPng }) }) }
  }
}

log({ phase: 'hard-clock-start', slots: SLOTS, minutes: MIN, perSlot: PER, pending: pending.length })
monitor()
await Promise.all(Array.from({ length: SLOTS }, (_, i) => window_(i + 1)))
log({ phase: 'queue-exhausted', pending: pending.length })