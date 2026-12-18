// probes/preflight.mjs — 自检：通道/前台/登录态/控制 tab（<5s 给结论）
import { jsInTab, execAsync, tabs, osa, isFrontmost, openTab } from '../../core/src/chrome.mjs'
const PROJECT = process.env.CHATGPT_PROJECT || 'https://chatgpt.com/g/g-p-6b2356162c9c81919685d1490b6ce0e6/project'
const t0 = Date.now()
const out = []
const ok = (k, v, note = '') => { out.push([k, v ? '✅' : '❌', note]) }

// 0) 网络水位：独立于浏览器判断 chatgpt.com 是否可达（不带 cookie，401 也算可达）
let net = 'unknown'
try {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), 5000)
  const r = await fetch('https://chatgpt.com/api/auth/session', { signal: ctl.signal })
  clearTimeout(timer)
  net = 'up(http ' + r.status + ')'
} catch (e) { net = 'DOWN(' + (e.name === 'AbortError' ? 'timeout>5s' : e.message.slice(0, 40)) + ')' }
const netOk = net.startsWith('up')
ok('chatgpt.com 可达', netOk, net)

let appOn = false
try { appOn = String(await osa(['-e', 'tell application "System Events" to return (exists process "Google Chrome")'])).trim() === 'true' } catch {}
ok('Chrome 进程', appOn)

const t = await tabs()
ok('窗口可读', t.list.length > 0, 'tabs=' + t.list.length + ' active=#' + (t.active ? t.active.n : '-') + (t.multiWindow ? ' (多窗口)' : ''))

let jsOk = false, jsErr = ''
try { jsOk = String(await jsInTab(1, '1+1')).trim() === '2' } catch (e) { jsErr = e.message.slice(0, 60) }
ok('JS-from-AppleScript', jsOk, jsErr)

const chatTabs = t.list.filter((x) => x.url.startsWith('https://chatgpt.com'))
ok('chatgpt.com 标签页', chatTabs.length > 0, chatTabs.length + ' 个')

const control = chatTabs[0] || null
let login = null, token = null
if (control && jsOk) {
  try {
    login = await execAsync(control.n, `(async () => {
      const s = await fetch('/api/auth/session', { credentials: 'include' }).then(r => r.json())
      return { hasToken: !!s.accessToken, email: (s.user && s.user.email) || null }
    })()`, { tries: netOk ? 40 : 6, gap: 300 })
  } catch (e) { login = { err: e.code || e.message.slice(0, 40) } }
}
if (!netOk) out.push(['登录态', '⏸', '网络不可达，无法判断（不是登录问题）'])
else ok('登录态', !!(login && login.hasToken), login && login.hasToken ? String(login.email || '') : (login && login.err) || '未取到')

let projectTab = chatTabs.find((x) => x.url.startsWith(PROJECT))
if (!projectTab && jsOk) { try { projectTab = await openTab(PROJECT) } catch {} }
ok('项目页可达', !!projectTab, projectTab ? '#' + projectTab.n : '')

const front = await isFrontmost()
out.push(['Chrome 前台', front ? '✅' : '⚠️', front ? '真实 Enter 可用' : '将回退到按钮点击'])

console.log('== chatgpt-operator 自检 ==')
for (const [k, v, n] of out) console.log(k.padEnd(22) + v + '  ' + n)
console.log('耗时 ' + ((Date.now() - t0) / 1000).toFixed(1) + 's')
const fatal = out.filter(([, v]) => v === '❌')
if (!netOk) { console.log('\n⛔ 网络不可达：先恢复网络/VPN，再谈通道与登录态。这时的"登录 ❌"是假象。'); process.exit(2) }
if (fatal.length) { console.log('\n下一步：先解决上面的 ❌（通道/登录态/项目页）再动手'); process.exit(1) }
console.log('\n下一步：node probes/send.mjs --prompt-file <file> --project <url>')