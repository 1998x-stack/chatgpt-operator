// probes/preview.mjs — 打开「文件预览」侧栏，看它到底请求了什么 URL（产物平面的钥匙）
import fs from 'node:fs'
import path from 'node:path'
import { execAsync, findTab } from '../../core/src/chrome.mjs'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const tab = await findTab(process.argv[2])
const js = fs.readFileSync(path.join(root, 'probes/_preview.js.txt'), 'utf8')
const r = await execAsync(tab.n, js, { tries: 80, gap: 500 })
console.log(JSON.stringify(r, null, 1).slice(0, 4000))
