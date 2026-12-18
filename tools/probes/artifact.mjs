// probes/artifact.mjs — 探索产物平面：PointerEvent 序列 / 前端包里的下载契约
import fs from 'node:fs'
import path from 'node:path'
import { jsInTab, execAsync, findTab } from '../../core/src/chrome.mjs'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const tab = await findTab(process.argv[2])
if (!tab) { console.log('TAB_NOT_FOUND'); process.exit(1) }
console.log('pointer-seq:', (await jsInTab(tab.n, fs.readFileSync(path.join(root, 'probes/_ptr.js.txt'), 'utf8'))).trim())
await new Promise(r => setTimeout(r, 2500))
console.log('captured:', (await jsInTab(tab.n, 'JSON.stringify(window.__cap||[])')).trim())
const b = await execAsync(tab.n, fs.readFileSync(path.join(root, 'probes/_bundle.js.txt'), 'utf8'), { tries: 200, gap: 500 })
console.log('bundles:', JSON.stringify(b, null, 1).slice(0, 3000))
