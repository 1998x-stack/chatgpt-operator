import { withControlTab, conversationState, listChats } from '../../core/src/operator.mjs'
const urlPart = process.argv[2] || 'chatgpt.com/c/'
const r = await withControlTab(urlPart, async (tab) => {
  const l = await listChats(tab.n, { limit: 5 })
  const s = await conversationState(tab.n, '6b235d7d-31dc-83ea-af80-a10062e55302')
  return { tab: tab.n, total: l.total, running: s.running, msgs: s.msgCount, model: s.model, effort: s.thinkingEffort, tail: s.lastAssistantText.slice(-120) }
})
console.log(JSON.stringify(r, null, 1))
