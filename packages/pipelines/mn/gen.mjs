// probes/mn/gen.mjs — 代际模式：每代开 N 窗，每窗领 K 批，到点关窗，下一代重开
import fs from 'node:fs'
import path from 'node:path'
import { openProject, typeIntoComposer, submit, domState, conversationState, reloadTab } from '../../core/src/operator.mjs'
import { closeTab, sleep } from '../../core/src/chrome.mjs'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')
const argv = process.argv.slice(2)
const flag = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d }
const PROJECT = flag('project', 'https://chatgpt.com/g/g-p-6b1125fb4b2081919988073db517ade1/project')
const SLOTS = Number(flag('slots', 5)), PER = Number(flag('per-slot', 2))
const MIN = Number(flag('minutes', 20)), GENS = Number(flag('gens', 1))
const queue = JSON.parse(fs.readFileSync(path.resolve(root, flag('queue', 'runs/mn-queue.json')), 'utf8'))
const ledPath = path.resolve(root, 'runs/mn-gen.json')
const led = fs.existsSync(ledPath) ? JSON.parse(fs.readFileSync(ledPath, 'utf8')) : { batches: {}, gens: [] }
const save = () => { led.heartbeatAt = new Date().toISOString(); fs.writeFileSync(ledPath, JSON.stringify(led, null, 1)) }
const log = (o) => console.log(new Date().toISOString().slice(11, 19) + ' ' + JSON.stringify(o))
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// 包 prompt：只给批次规格（分批/分支/topic 清单/文件数），路径由模型从仓库自行读取
function pkgPrompt(pkgs) {
  const lines = []
  lines.push('# 任务：本窗口负责 ' + pkgs.length + ' 个批次（每批 10 个 topic）')
  lines.push('')
  lines.push('仓库 1998x-stack/math-notes（main）。**逐个批次串行完成**，每批单独分支 + 单独 PR。')
  lines.push('每批包含 10 个 topic，每个 topic 有 6 个 note.html（zh-CN/en × wechat/xiaohongshu/douyin）。')
  lines.push('路径规则：notes/<level>/<grade>/<章>/<TOPIC-ID>/<locale>/<platform>/note.html，请用目录浏览确认实际路径。')
  lines.push('')
  lines.push('## 批次清单')
  pkgs.forEach((b, i) => {
    lines.push('')
    lines.push('### 批次 ' + (i + 1) + '：' + b.batchId)
    lines.push('- 分支：`' + b.branch + '`')
    lines.push('- 章：' + b.chapterTitle)
    lines.push('- topic（' + b.topics.length + ' 个，应产出 ' + b.expected.length + ' 个 note.html）：')
    lines.push(b.topics.map((t) => '  - ' + t).join('\n'))
  })
  lines.push('')
  lines.push('## 每个文件改什么')
  lines.push('1. 内容层：开头三句给「为什么值得看」；小标题分层；一段一件事；定义后紧跟具体例子；结尾一句可带走结论。')
  lines.push('2. 平台层：wechat 完整叙述重逻辑；xiaohongshu 短句多分段开头钩子；douyin 口语节奏快。')
  lines.push('3. 双语层：同 topic 的 zh-CN/en 内容等价、术语同一套译法；**在回答开头先写本批术语表**。')
  lines.push('4. 配图（PNG，必做）：每个 topic 每个平台目录 1–3 张 `png/fig-NN.png`，HTML 用 `<img src="png/fig-01.png" alt="…">` 引用并配一句图注；图是解释性示意图，不是装饰；不动已有 `card-NN.png`。')
  lines.push('')
  lines.push('## 硬约束')
  lines.push('- ❌ 不改 `<style>`、CSS 变量、字体、色板；❌ 不改品牌文案与页脚署名')
  lines.push('- ❌ MathML 仍是 MathML，不引入 KaTeX/MathJax/图片替代公式；❌ 不引入任何外部资源')
  lines.push('- ❌ 除 `png/fig-NN.png` 外不新建文件；不改 `data/` `schemas/` `tools/` `profiles.json`')
  lines.push('')
  lines.push('## 自检（每批提交前）')
  lines.push('逐文件确认：`<style>`/`<head>` 与改动前逐字节一致（用 diff，不凭记忆）；每个 `<img>` 指向的 fig 文件存在且 alt 非空；fig 序号连续；公式块数不减；无外部资源。')
  lines.push('')
  lines.push('## 交付格式（每批）')
  lines.push('- 分支见上；commit：`notes(opt): <batchId> refresh content & inline layout`')
  lines.push('- PR 标题：`notes(opt): <batchId> — 10 topics 优化`')
  lines.push('- PR 描述含：自检结果 / 术语表 / 机器块 `<!-- CHANGED-PATHS ... -->`（**只列真正改过的文件**，虚报即判失败）')
  lines.push('')
  lines.push('## 时间限制')
  lines.push('本窗口只有约 ' + MIN + ' 分钟。**按批次顺序推进，完成一批就提交并开 PR，再进下一批**。')
  lines.push('到时间未完成：不要交半成品，直接在回答里列出「已完成 / 未开始」的批次清单。')
  return lines.join('\n')
}

async function sendPrompt(label, text) {
  const tab = await openProject(PROJECT)
  for (let i = 0; i < 20; i++) { await sleep(1000); const st = await domState(tab.n).catch(() => null); if (st && st.composer >= 1) break }
  const ins = await typeIntoComposer(tab.n, text)
  if (!ins.ok) throw new Error('INSERT_FAILED')
  const via = (await submit(tab.n)).via
  let convId = ''
  for (let i = 0; i < 40; i++) {
    await sleep(700)
    const st = await domState(tab.n).catch(() => null); if (!st) continue
    const m = st.href.match(/\/c\/([^?]+)/); const raw = m ? decodeURIComponent(m[1]) : ''
    if (st.composer < 40 && UUID.test(raw)) { convId = raw; break }
  }
  if (!convId) throw new Error('SEND_UNVERIFIED')
  return { convId, tab: tab.n, win: tab.win, via }
}

async function gate(batch) {
  const r = await fetch('https://api.github.com/repos/1998x-stack/math-notes/compare/main...' + batch.branch, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'mn-gen' } })
  if (r.status !== 200) return { verdict: 'NOT_STARTED', status: r.status }
  const j = await r.json()
  const files = (j.files || []).map((f) => f.filename)
  const exp = new Set(batch.expected), figRe = /\/png\/fig-\d{2}\.png$/
  const covered = batch.expected.filter((p) => files.includes(p))
  const extra = files.filter((f) => !exp.has(f) && !figRe.test(f))
  return { verdict: extra.length ? 'BOUNDARY_VIOLATION' : (covered.length === batch.expected.length ? 'DONE' : (covered.length ? 'PARTIAL' : 'EMPTY')), covered: covered.length, expected: batch.expected.length, figPng: files.filter((f) => figRe.test(f)).length, missing: batch.expected.filter((p) => !files.includes(p)), extra: extra.slice(0, 5) }
}

const pendingAll = queue.batches.filter((b) => !['DONE'].includes((led.batches[b.batchId] || {}).verdict))
let cursor = 0
for (let g = 1; g <= GENS; g++) {
  const pkgs = []
  for (let s = 0; s < SLOTS; s++) { const list = []; for (let k = 0; k < PER && cursor < pendingAll.length; k++) list.push(pendingAll[cursor++]); if (list.length) pkgs.push({ slot: s + 1, batches: list }) }
  if (!pkgs.length) { log({ gen: g, phase: 'no-pending' }); break }
  log({ gen: g, phase: 'gen-start', windows: pkgs.length, minutes: MIN, batches: pkgs.reduce((a, p) => a + p.batches.length, 0) })
  led.gens.push({ gen: g, startedAt: new Date().toISOString(), windows: pkgs.length })
  const live = []
  for (const p of pkgs) {
    try {
      const r = await sendPrompt(p.slot, pkgPrompt(p.batches))
      for (const b of p.batches) led.batches[b.batchId] = { ...(led.batches[b.batchId] || {}), batchId: b.batchId, branch: b.branch, gen: g, slot: p.slot, convId: r.convId, sentAt: new Date().toISOString() }
      save(); live.push({ ...p, ...r, t0: Date.now() })
      log({ gen: g, slot: p.slot, phase: 'sent', conv: r.convId.slice(-6), batches: p.batches.map((b) => b.batchId) })
    } catch (e) { log({ gen: g, slot: p.slot, phase: 'send-failed', error: String(e.message).slice(0, 50) }) }
    await sleep(20000)
  }
  const deadline = Date.now() + MIN * 60000
  while (Date.now() < deadline && live.length) {
    await sleep(70000)
    for (const s of live) {
      try {
        const st = await conversationState(s.tab, s.convId)
        if (!st.ok) { log({ gen: g, slot: s.slot, phase: 'poll-fail', detail: st.http || st.kind || 'net' }); if (st.http === 429) await sleep(60000); continue }
        const last = st.last && st.last[st.last.length - 1]
        log({ gen: g, slot: s.slot, msgs: st.msgCount, running: st.running, rec: last && last.recipient, left: Math.round((deadline - Date.now()) / 60000) + 'm' })
      } catch (e) { log({ gen: g, slot: s.slot, phase: 'poll-err', e: String(e.code || e.message).slice(0, 40) }) }
      await sleep(2000)
    }
  }
  log({ gen: g, phase: 'gen-close', windows: live.length })
  for (const b of pendingAll.slice(0, cursor)) {
    const rec = led.batches[b.batchId]; if (!rec || ['DONE'].includes(rec.verdict)) continue
    const gg = await gate(b).catch(() => null)
    if (gg) { rec.gate = gg; rec.verdict = gg.verdict }
    save()
    if (gg) log({ gen: g, gate: b.batchId, verdict: gg.verdict, covered: gg.covered + '/' + gg.expected, fig: gg.figPng })
  }
  for (const s of live) { await closeTab({ n: s.tab, win: s.win }).catch(() => {}) }
  log({ gen: g, phase: 'closed', tabs: live.length })
}
log({ phase: 'all-done', gens: led.gens.length })