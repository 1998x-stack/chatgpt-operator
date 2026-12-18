// probes/wait.mjs — 等一轮：权威源轮询 + 心跳
// 评审指出：会话 tab 被用户关掉时不该直接抛「控制 tab 不存在」，应先自己开一个（监控只需要任意 chatgpt 页面）
import { withControlTab, waitTurn, adoptConversation } from '../../core/src/operator.mjs'
import { findTab, openTab, sleep } from '../../core/src/chrome.mjs'

const argv = process.argv.slice(2)
const flag = (k, d) => { const i = argv.indexOf('--' + k); if (i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--')) return argv[i + 1]; const h = argv.find((a) => a.startsWith('--' + k + '=')); return h ? h.slice(k.length + 3) : d }
const convId = flag('conv', '')
const timeoutSec = Number(flag('timeout', 900))
const baselineMs = Number(flag('baseline-ms', 0))
if (!convId) { console.log('缺少 --conv'); process.exit(2) }

/** 无 chatgpt 页面时先开一个（监听不依赖会话 tab 是否还开着） */
async function ensureControlTab() {
  let hit = await findTab('chatgpt.com')
  if (hit) return hit
  console.log('没有 chatgpt 页面，新开一个用于监控…')
  const t = await openTab('https://chatgpt.com/c/' + convId)
  for (let i = 0; i < 15; i++) {
    await sleep(1200)
    hit = await findTab('chatgpt.com')
    if (hit) return hit
  }
  return null
}

const ctl = await ensureControlTab()
if (!ctl) { console.log('❌ 无法打开任何 chatgpt 页面：请检查网络与登录态（node probes/preflight.mjs）'); process.exit(3) }
console.log('控制 tab #' + ctl.n + ' ' + ctl.url.slice(0, 70))

const r = await withControlTab('chatgpt.com', async (tab) =>
  waitTurn(tab.n, convId, {
    timeoutSec,
    baseline: baselineMs ? { msgCount: 0, lastId: null } : null,
    onTick: ({ elapsed, running, msgCount, lastAssistantText, failure, state }) => {
      const ln = state && state.last && state.last[state.last.length - 1]
      const phase = failure || (running ? 'running' : (ln && ln.role === 'tool' ? 'tool:' + (ln.recipient || '?') : (ln ? ln.role : 'idle')))
      console.log([new Date().toISOString().slice(11, 19), elapsed + 's', phase, 'msgs=' + msgCount, 'chars=' + (lastAssistantText || '').length].join(' '))
    },
  }))
console.log(r.done ? '✅ 完成 ' + r.elapsed + 's' : '❌ ' + r.error + (r.retryAfterMs ? '（建议等 ' + Math.round(r.retryAfterMs / 1000) + 's）' : ''))
if (!r.done) process.exit(1)
const last = r.state.last && r.state.last[r.state.last.length - 1]
console.log('末条: ' + JSON.stringify(last))
