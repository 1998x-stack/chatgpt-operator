// probes/apimap.mjs — 从前端包抽取后端 API 契约（端点清单 + sandbox 处理上下文）
import fs from 'node:fs'
import path from 'node:path'
import { execAsync, findTab } from '../../core/src/chrome.mjs'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const tab = await findTab(process.argv[2])
const which = process.argv[3] || 'scan'
const js = fs.readFileSync(path.join(root, 'probes/_' + which + '.js.txt'), 'utf8')
const r = await execAsync(tab.n, js, { tries: 240, gap: 500 })
fs.writeFileSync(path.join(root, 'inventory', 'apimap-' + which + '.json'), JSON.stringify(r, null, 1))
if (which === 'scan') {
  console.log('scripts=' + r.scriptCount + ' endpoints=' + r.endpointCount)
  console.log(r.endpoints.map(([e, c]) => c + '  ' + e).join('\n').slice(0, 3500))
  console.log('--- sandbox ctx ---')
  console.log((r.sandboxCtx || []).join('\n---\n').slice(0, 1500))
} else {
  console.log(JSON.stringify(r, null, 1).slice(0, 3000))
}
