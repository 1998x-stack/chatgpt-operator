// probes/listapi.mjs — 会话列表接口：能否不开会话就知道"哪些在跑"
import fs from 'node:fs'
import path from 'node:path'
import { execAsync, findTab } from '../../core/src/chrome.mjs'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const tab = await findTab(process.argv[2] || 'chatgpt.com/c/')
const js = fs.readFileSync(path.join(root, 'probes/_list.js.txt'), 'utf8')
const r = await execAsync(tab.n, js, { tries: 80, gap: 500 })
fs.writeFileSync(path.join(root, 'inventory', 'list-api.json'), JSON.stringify(r, null, 1))
console.log(JSON.stringify(r, null, 1).slice(0, 3000))
