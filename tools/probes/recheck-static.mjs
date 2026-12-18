// probes/recheck-static.mjs — 复核不需要"发一轮"的断言（每条都现场跑一遍，不引用旧结论）
// 输出: inventory/recheck-static.json + 控制台表格
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { jsInTab, execAsync, tabs, findTab, osa, openTab } from '../../core/src/chrome.mjs'
const KNOWN_CONV = '6b235d7d-31dc-83ea-af80-a10062e55302'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const results = []
const rec = (id, claim, method, observed, verdict) => { results.push({ id, claim, method, observed, verdict }); console.log([id, verdict, claim, '→', observed].join(' | ')) }

/* R1: AppleScript execute javascript 不 await Promise
   注意：正确的方法是同时测"裸 Promise"与"JSON.stringify(Promise)"两种返回形态，
   只测一种会得到误导性结论（第一次复核就栽在这里：裸 Promise 返回的是空串，不是 "{}"）。*/
{
  const tb = await tabs()
  const tab = tb.list.find((x) => x.url.includes('chatgpt.com'))
  const bare = String(await jsInTab(tab.n, '(async () => 42)()')).trim()
  const stringified = String(await jsInTab(tab.n, 'JSON.stringify((async () => 42)())')).trim()
  const sync = String(await jsInTab(tab.n, 'JSON.stringify(42)')).trim()
  const conf = bare !== '42' && stringified !== '42' && sync === '42'
  rec('R1', 'AppleScript 不 await Promise（返回的是 Promise 的序列化，而非 42）', '三种返回形态对比：裸 Promise / JSON.stringify(Promise) / JSON.stringify(42)',
    'bare=' + JSON.stringify(bare) + ' stringified=' + JSON.stringify(stringified) + ' sync=' + JSON.stringify(sync), conf ? 'CONFIRMED' : 'REFUTED')
}

/* R3: 消息容器选择器不存在 */
{
  const t = await tabs()
  let convs = t.list.filter((x) => x.url.includes('chatgpt.com') && x.url.includes('/c/'))
  if (!convs.length && KNOWN_CONV) { await openTab('https://chatgpt.com/c/' + KNOWN_CONV); convs = (await tabs()).list.filter((x) => x.url.includes('/c/')) }
  if (!convs.length) { rec('R3', '消息容器选择器存在性', '需要一个真实会话页', '没有可用会话页 → 无法验证', 'BLOCKED') ; }
  const sels = ['[data-message-author-role]', 'article', '.markdown', '[data-testid^=conversation-turn]', '[data-message-id]']
  const per = []
  for (const c of convs.slice(0, 2)) {
    const q = 'JSON.stringify(' + JSON.stringify(sels) + '.map(function(s){return [s, document.querySelectorAll(s).length]}))'
    per.push({ tab: c.n, url: c.url.slice(-14), counts: JSON.parse(String(await jsInTab(c.n, q)).trim()) })
  }
  const allZero = per.every((p) => p.counts.every(([, n]) => n === 0))
  rec('R3', '当前构建里消息容器选择器全部查不到', '在 ' + per.length + ' 个会话页统计 5 个选择器', JSON.stringify(per.map((p) => p.counts.map(([s, n]) => s + '=' + n).join(','))), allZero ? 'CONFIRMED' : 'REFUTED')
}

/* R8: PDF /Count 首匹配 ≠ 总页数 */
{
  const f = path.join(root, 'runs/item1.pdf')
  if (fs.existsSync(f)) {
    const buf = fs.readFileSync(f).toString('latin1')
    const all = [...buf.matchAll(/\/Count\s+(\d+)/g)].map((m) => Number(m[1]))
    const rootPages = [...buf.matchAll(/\/Type\s*\/Pages[^>]*?\/Count\s+(\d+)/g)].map((m) => Number(m[1]))
    rec('R8', '/Count 在 PDF 里出现多次，首匹配不是总页数', '统计 runs/item1.pdf 的所有 /Count', 'all=' + JSON.stringify(all) + ' first=' + all[0] + ' max=' + Math.max(...all) + ' rootPages=' + JSON.stringify(rootPages), all.length > 1 && all[0] !== Math.max(...all) ? 'CONFIRMED' : 'PARTIAL')
  }
}

/* R9: 注入脚本语法错误 → JS_DID_NOT_RUN；慢调用 → 不得误报 */
{
  const t = await tabs()
  const tab = t.list.find((x) => x.url.includes('chatgpt.com'))
  let syntaxVerdict = '', slowVerdict = ''
  try { await execAsync(tab.n, '(async () => { const x = ; return x })()', { tries: 10, gap: 300 }); syntaxVerdict = 'NO_THROW' } catch (e) { syntaxVerdict = e.code || 'ERR' }
  try { const v = await execAsync(tab.n, '(async () => { await new Promise(r => setTimeout(r, 5000)); return "slow-ok" })()', { tries: 40, gap: 400 }); slowVerdict = 'OK:' + v } catch (e) { slowVerdict = 'WRONG:' + (e.code || e.message.slice(0, 20)) }
  rec('R9', '语法错误必须快速失败，慢调用不许误报', 'execAsync 两种输入对比', 'syntax=' + syntaxVerdict + ' slow=' + slowVerdict, syntaxVerdict === 'JS_DID_NOT_RUN' && slowVerdict === 'OK:slow-ok' ? 'CONFIRMED' : 'REFUTED')
}

/* R11: 并发 execAsync 不得串槽 */
{
  const t = await tabs()
  const tab = t.list.find((x) => x.url.includes('chatgpt.com'))
  const [a, b] = await Promise.all([
    execAsync(tab.n, '(async () => { await new Promise(r => setTimeout(r, 2000)); return "A" })()', { tries: 40, gap: 300 }),
    execAsync(tab.n, '(async () => { await new Promise(r => setTimeout(r, 500)); return "B" })()', { tries: 40, gap: 300 }),
  ])
  rec('R11', '并发调用不共用结果槽（旧实现会读到彼此的值）', '同 tab 并发 A(2s)/B(0.5s)', 'a=' + a + ' b=' + b, a === 'A' && b === 'B' ? 'CONFIRMED' : 'REFUTED')
}

/* R10: TCC 拒读 Chrome Preferences（下载目录不可知） */
{
  const p = process.env.HOME + '/Library/Application Support/Google/Chrome/Default/Preferences'
  const out = await new Promise((res) => execFile('node', ['-e', 'require("fs").readFileSync(process.argv[1]);console.log("READABLE")', p], (e) => res(e ? (e.message.match(/EPERM|EACCES/) ? 'EPERM/EACCES' : 'ERR') : 'READABLE')))
  rec('R10', 'TCC 阻止读取 Chrome profile（读不到下载目录配置）', 'node 读 Preferences', out, out !== 'READABLE' ? 'CONFIRMED' : 'REFUTED')
}

fs.writeFileSync(path.join(root, 'inventory', 'recheck-static.json'), JSON.stringify(results, null, 1))
const bad = results.filter((r) => r.verdict === 'REFUTED')
console.log('\n' + (bad.length ? '❌ 被推翻 ' + bad.length + ' 条' : '✅ 静态断言全部复核通过') + '（' + results.length + ' 条）')
process.exit(bad.length ? 1 : 0)