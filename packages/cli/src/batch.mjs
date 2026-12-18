// probes/batch.mjs — 批量驱动：preflight 闸门 → 逐条 send/wait/artifact → 断言验收
// 用法:
//   node probes/batch.mjs --plan            # 只算计划，不碰浏览器（可离线跑）
//   node probes/batch.mjs --limit=2         # 真跑两条
//   node probes/batch.mjs                   # 跑完 job.json 里 policy.limit 之外的剩余条目
import fs from 'node:fs'
import path from 'node:path'
import { runBatch, selectPending, readJson, summarize, writeJson } from '../../core/src/batch.mjs'
import { openProject, typeIntoComposer, submit, conversationState, waitTurn, saveArtifact, domState, adoptConversation } from '../../core/src/operator.mjs'
import { findTab, openTab, activateTab, closeTab, setTabUrl, jsInTab, sleep, tabs } from '../../core/src/chrome.mjs'

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const argv = process.argv.slice(2)
const flag = (k, d) => { const i = argv.indexOf('--' + k); if (i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--')) return argv[i + 1]; const h = argv.find((a) => a.startsWith('--' + k + '=')); return h ? h.slice(k.length + 3) : d }
const job = readJson(path.join(root, 'job.json'))
if (!job) { console.log('缺少 job.json'); process.exit(2) }
const planOnly = argv.includes('--plan')
const policy = { ...job.policy, limit: Number(flag('limit', job.policy.limit || 0)) }
const manifestPath = path.join(root, job.manifest)

// 条目来自 prompts 目录：文件名 = <id>.txt，首行注释里的标题用 meta 文件补（缺则用 id）
const promptsDir = path.join(root, job.promptsDir)
const items = fs.existsSync(promptsDir)
  ? fs.readdirSync(promptsDir).filter((f) => f.endsWith('.txt')).map((f) => {
      const id = f.replace(/\.txt$/, '')
      const meta = readJson(path.join(promptsDir, id + '.meta.json'), {})
      return { id, title: meta.title || id, promptFile: path.join(promptsDir, f) }
    })
  : []
console.log('条目 ' + items.length + ' 个，manifest: ' + path.relative(root, manifestPath))

if (planOnly) {
  const manifest = readJson(manifestPath, { items: [] })
  const { picked, skipped } = selectPending(items, manifest, { limit: policy.limit })
  console.log('计划执行 ' + picked.length + ' 条，跳过 ' + skipped.length + ' 条')
  for (const p of picked) console.log('  → ' + p.id + ' (attempt ' + p.attempt + ')')
  for (const s of skipped) console.log('  ⏭ ' + s.id + ' (' + s.why + ')')
  console.log('当前状态: ' + JSON.stringify(summarize(manifest || { items: [] })))
  process.exit(0)
}

// ---------- 真实驱动 ----------
// 评审后加固：① 固定复用同一个"发送 tab"（避免 278 条开出 278 个 tab）
//            ② 发送未确认时先"认领孤儿会话"，认不到才报 SEND_UNVERIFIED（终态，不自动重发）
//            ③ done 判据带基线（要求本回合新增 assistant 节点）
//            ④ 产物强制重取；自己开的 tab 用完关掉
const baselines = new Map()
let sender = null

async function ensureSenderTab() {
  const t = await tabs()
  const cur = sender ? t.list.find((x) => x.n === sender.n && x.win === sender.win) : null
  if (cur) {
    if (!cur.url.startsWith(job.projectUrl)) { await setTabUrl(cur, job.projectUrl); await sleep(3000) }
    return { ...cur, url: job.projectUrl }
  }
  const hit = t.list.find((x) => x.url === job.projectUrl) || t.list.find((x) => x.url.startsWith(job.projectUrl))
  if (hit) { sender = hit; await activateTab(hit.n); return hit }
  const opened = await openProject(job.projectUrl)
  sender = opened
  return opened
}

const driver = {
  async preflight() {
    try {
      const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 5000)
      await fetch('https://chatgpt.com/api/auth/session', { signal: ctl.signal }); clearTimeout(timer)
    } catch (e) { return { ok: false, reason: 'network-down' } }
    try {
      const tab = await ensureSenderTab()
      const okComposer = String(await jsInTab(tab.n, 'String(document.querySelectorAll(\'.ProseMirror[contenteditable="true"], #prompt-textarea\').length)')).trim() === '1'
      const tabsNow = (await tabs()).list.length
      if (tabsNow > (job.policy.maxTabs || 40)) console.log('WARN tab 数量 ' + tabsNow + ' 超过上限，建议清理自建 tab')
      return { ok: okComposer, reason: okComposer ? null : 'composer-missing' }
    } catch (e) { return { ok: false, reason: 'control-tab: ' + String(e.message).slice(0, 60) } }
  },

  async send(item) {
    const text = fs.readFileSync(item.promptFile, 'utf8')
    const tab = await ensureSenderTab()
    const sentEpoch = Date.now()
    const ins = await typeIntoComposer(tab.n, text)
    if (!ins.ok) { const e = new Error('INSERT_FAILED'); e.code = 'INSERT_FAILED'; throw e }
    const via = (await submit(tab.n)).via
    let convId = ''
    for (let i = 0; i < 30; i++) {
      await sleep(600)
      const s = await domState(tab.n)
      if (s.composer < 40 && /\/c\//.test(s.href)) {
        const raw = decodeURIComponent(s.href.split('/c/').pop().split('?')[0])
        if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) { convId = raw; break }
      }
    }
    if (!convId) {
      // 已发送但无法确认 → 先认领，宁可认错也不重发
      const adopted = await adoptConversation(tab.n, { sinceMs: sentEpoch, gizmoId: (job.projectUrl.match(/g-p-[0-9a-f]+/) || [])[0] || null }).catch(() => null)
      if (adopted) { convId = adopted.id; console.log('  ↻ 认领孤儿会话 ' + convId.slice(0, 8)) }
      else { const e = new Error('SEND_UNVERIFIED'); e.code = 'SEND_UNVERIFIED'; throw e }
    }
    // 基线：记录发出瞬间的消息数/末条 id，供 waitTurn 判定"本回合新增"
    try {
      const base0 = await conversationState(tab.n, convId)
      if (base0 && base0.ok) baselines.set(convId, { msgCount: base0.msgCount, lastId: (base0.last && base0.last[base0.last.length - 1] || {}).id || null })
    } catch (e) { /* 基线拿不到就退化为不计基线 */ }
    return { convId, href: 'https://chatgpt.com/c/' + convId, via, sentEpoch }
  },

  async waitTurn(convId, { timeoutSec, maxTotalSec }) {
    const tab = await ensureSenderTab()
    return waitTurn(tab.n, convId, { timeoutSec, maxTotalSec, baseline: baselines.get(convId) || null,
      onTick: ({ elapsed, running, msgCount, lastAssistantText, failure, state }) => {
        const ln = state && state.last && state.last[state.last.length - 1]
        const phase = failure || (running ? 'running' : (ln && ln.role === 'tool' ? 'tool:' + (ln.recipient || '?') : (ln ? (ln.role + (ln.end ? '/end' : '')) : 'idle')))
        console.log(new Date().toISOString().slice(11, 19) + ' heartbeat conv=' + convId.slice(-6) + ' ' + elapsed + 's ' + phase + ' msgs=' + msgCount + ' chars=' + (lastAssistantText || '').length)
      } })
  },

  async artifact(convId, id) {
    let tab = await findTab(convId)
    let created = null
    if (!tab) { created = await openTab('https://chatgpt.com/c/' + convId); await activateTab(created.n); for (let i = 0; i < 15; i++) { await sleep(1200); if (String(await jsInTab(created.n, 'document.readyState')).trim() === 'complete') break } tab = await findTab(convId) }
    if (!tab) throw new Error('TAB_GONE')
    try {
      const r = await saveArtifact(tab.n, path.join(root, job.runsDir, id + '.pdf'))
      return { isPdf: r.isPdf, pages: r.pages, bytes: r.bytes, file: path.relative(root, r.file) }
    } finally { if (created) await closeTab(created) }
  },
}

const res = await runBatch({
  items, manifestPath, policy, driver,
  hooks: { onEvent: (e) => console.log(new Date().toISOString().slice(11, 19) + ' ' + JSON.stringify(e)) },
})
console.log('\n结果: ' + JSON.stringify(res, null, 1))
const bad = (res.summary.error || 0) + (res.summary['give-up'] || 0) + (res.summary.blocked || 0)
// 只要有未完成/被放弃的条目，就不能返回 0（否则 CI 与人都看不到失败）
process.exit(res.stopped ? 3 : (bad > 0 ? 1 : 0))