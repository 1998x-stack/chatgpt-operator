import { findTab, execAsync } from '../../core/src/chrome.mjs'
const tab = await findTab(process.argv[2])
const js = `(async () => {
  const before = performance.getEntriesByType('resource').length
  const all = performance.getEntriesByType('resource').map(e => e.name).filter(n => n.indexOf('/backend-api/estuary/content?id=file_') >= 0)
  const bs = [].slice.call(document.querySelectorAll('button')).filter(b => /的预览|preview/i.test(b.getAttribute('aria-label') || ''))
  return { buttons: bs.length, allCount: all.length, all: all.slice(0, 3), before }
})()`
console.log(JSON.stringify(await execAsync(tab.n, js, { tries: 60, gap: 500 }), null, 1))
