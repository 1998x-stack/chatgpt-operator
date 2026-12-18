// probes/menus.mjs — 打开一个菜单/弹层，把它里面的条目结构化导出（组件级分析的最小单位）
// 用法: node probes/menus.mjs <href片段> "<触发按钮 aria-label 正则>" <输出名>
import fs from 'node:fs'
import path from 'node:path'
import { jsInTab, findTab, sleep } from '../../core/src/chrome.mjs'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const [hrefPart, trigger, outName] = process.argv.slice(2)
const tab = await findTab(hrefPart)
if (!tab) { console.log('TAB_NOT_FOUND'); process.exit(1) }
const PRE = `JSON.stringify((function(){return [].slice.call(document.querySelectorAll('[role="menu"],[role="dialog"],[role="listbox"]')).map(function(m){return m.getAttribute('role')+':'+(m.getAttribute('aria-label')||m.textContent.slice(0,20))})})())`
const preIds = JSON.parse(String(await jsInTab(tab.n, PRE)).trim() || '[]')
const open = `JSON.stringify((function(){
  var re = new RegExp(${JSON.stringify(trigger)})
  var bs=[].slice.call(document.querySelectorAll('button,[role="button"]')).filter(function(b){return re.test(b.getAttribute('aria-label')||'')})
  if(!bs.length) return {ok:false, n:0}
  var b=bs[bs.length-1]; b.click(); return {ok:true, n:bs.length, aria:b.getAttribute('aria-label')}
})())`
console.log('open: ' + String(await jsInTab(tab.n, open)).trim())
await sleep(1200)
const dump = `JSON.stringify((function(){
  var all=[].slice.call(document.querySelectorAll('[role="menu"],[role="dialog"],[role="listbox"]'))
  var pre = ${JSON.stringify('__PRE__')}
  var menus = all.filter(function(m){ return pre.indexOf(m.getAttribute('role')+':'+(m.getAttribute('aria-label')||m.textContent.slice(0,20))) < 0 })
  var out = menus.map(function(m){
    return {
      role: m.getAttribute('role'),
      label: m.getAttribute('aria-label') || (m.querySelector('[id]')||{}).id || '',
      items: [].slice.call(m.querySelectorAll('[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"],[role="option"],[role="tab"],button,a[href]')).map(function(e){
        var r = e.getBoundingClientRect()
        return { role: e.getAttribute('role'), aria: e.getAttribute('aria-label'), text: (e.textContent||'').trim().replace(/\s+/g,' ').slice(0,70),
                 state: { checked: e.getAttribute('aria-checked'), selected: e.getAttribute('aria-selected'), disabled: e.disabled === true },
                 rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] }
      })
    }
  })
  return { count: menus.length, menus: out }
})())`
const res = String(await jsInTab(tab.n, dump.replace('"__PRE__"', JSON.stringify(preIds)))).trim()
fs.writeFileSync(path.join(root, 'inventory', outName + '.json'), res)
const o = JSON.parse(res)
console.log('menus=' + o.count)
for (const m of o.menus) {
  console.log('  [' + m.role + '] ' + m.label + ' items=' + m.items.length)
  for (const it of m.items.slice(0, 24)) console.log('     - ' + (it.role || '') + ' | ' + (it.aria || '') + ' | ' + it.text)
}
// 关闭
await jsInTab(tab.n, 'document.body.click(); "closed"')