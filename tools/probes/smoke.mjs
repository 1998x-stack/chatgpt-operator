// probes/smoke.mjs — 操作员库的自检：列出会话、读一个会话的权威状态
import { findTab, tabs } from '../../core/src/chrome.mjs'
import { listChats, conversationState } from '../../core/src/operator.mjs'
const t = await tabs()
const tab = t.list.find((x) => x.url.includes('chatgpt.com/c/'))
console.log('control tab #' + tab.n)
const l = await listChats(tab.n, { limit: 8 })
console.log('total=' + l.total)
for (const i of l.items) console.log('  ' + (i.gizmo ? 'P' : ' ') + ' async=' + i.asyncStatus + ' ' + i.id.slice(0, 8) + ' ' + (i.title || '').slice(0, 24))
const s = await conversationState(tab.n, '6b235d7d-31dc-83ea-af80-a10062e55302')
console.log('state: running=' + s.running + ' msgs=' + s.msgCount + ' model=' + s.model + ' effort=' + s.thinkingEffort + ' title=' + s.title)
console.log('lastAssistant chars=' + s.lastAssistantText.length)
