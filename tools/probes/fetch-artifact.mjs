// probes/fetch-artifact.mjs — 取回一个会话的产物 PDF
import path from 'node:path'
import { findTab } from '../../core/src/chrome.mjs'
import { saveArtifact } from '../../core/src/artifact.mjs'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const [hrefPart, outName] = process.argv.slice(2)
const tab = await findTab(hrefPart)
if (!tab) { console.log('TAB_NOT_FOUND'); process.exit(1) }
const r = await saveArtifact(tab.n, path.join(root, 'runs', outName))
console.log(JSON.stringify(r, null, 1))
