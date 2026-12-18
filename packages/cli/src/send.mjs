// probes/send.mjs — 送一轮：写入 → 校验长度 → Enter/按钮 → 断言已发出
import fs from 'node:fs'
import path from 'node:path'
import { openProject, typeIntoComposer, submit, domState } from '../../core/src/operator.mjs'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const argv = process.argv.slice(2)
const flag = (k, d) => { const i = argv.indexOf('--' + k); if (i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--')) return argv[i + 1]; const h = argv.find((a) => a.startsWith('--' + k + '=')); return h ? h.slice(k.length + 3) : d }
const projectUrl = flag('project', 'https://chatgpt.com/g/g-p-6b2356162c9c81919685d1490b6ce0e6/project')
const promptFile = flag('prompt-file', '')
const text = promptFile ? fs.readFileSync(path.resolve(root, promptFile), 'utf8') : flag('text', '')
if (!text) { console.log('缺少 --prompt-file 或 --text'); process.exit(2) }
console.log('prompt ' + text.length + ' 字')

const tab = await openProject(projectUrl)
console.log('tab #' + tab.n)
const ins = await typeIntoComposer(tab.n, text)
console.log('insert ' + JSON.stringify(ins))
if (!ins.ok) { console.log('❌ 插入未达长度判据，中止（不发送半成品）'); process.exit(3) }

const before = await domState(tab.n)
const s = await submit(tab.n)
console.log('submit ' + JSON.stringify(s))
// 项目作用域会话先给 local-chatgpt:<uuid> 的乐观 id，只有落到真 UUID 才算确认
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
let res = null, convId = '', optimistic = ''
for (let i = 0; i < 40; i++) {
  await new Promise((r) => setTimeout(r, 700))
  const st = await domState(tab.n)
  const m = st.href.match(/\/c\/([^?]+)/)
  const raw = m ? decodeURIComponent(m[1]) : ''
  if (st.composer < 40 && raw) {
    res = st
    if (UUID.test(raw)) { convId = raw; break }
    if (raw !== optimistic) { optimistic = raw; console.log('  等待真实 id（乐观 id: ' + raw.slice(0, 44) + '）') }
  }
}
if (!res) { console.log('❌ 未确认发出（composer=' + before.composer + '）'); process.exit(4) }
if (!convId) { console.log('❌ 已发送但拿不到真实会话 id（乐观 id: ' + optimistic.slice(0, 44) + '）→ 用 --conv 手工登记'); process.exit(5) }
console.log('✅ 已发出 conv=' + convId)
const manifest = path.join(root, 'runs', 'manifest.json')
const m = fs.existsSync(manifest) ? JSON.parse(fs.readFileSync(manifest, 'utf8')) : { items: [] }
m.items.push({ convId, href: res.href, promptChars: text.length, sentAt: new Date().toISOString(), via: s.via })
fs.writeFileSync(manifest, JSON.stringify(m, null, 1))
console.log('→ runs/manifest.json');