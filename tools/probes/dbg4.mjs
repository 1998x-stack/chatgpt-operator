import { findTab, jsInTab, execAsync } from '../../core/src/chrome.mjs'
import { stateJs } from '../../core/src/operator.mjs'
const tab = await findTab(process.argv[2] || 'chatgpt.com/c/')
const js = stateJs('6b235d7d-31dc-83ea-af80-a10062e55302')
console.log('js length=' + js.length)
console.log(js.slice(0, 400))
try { const r = await execAsync(tab.n, js, { tries: 40, gap: 500 }); console.log('OK running=' + r.running + ' n=' + r.msgCount + ' model=' + r.model) }
catch (e) { console.log('ERR ' + e.message) }
