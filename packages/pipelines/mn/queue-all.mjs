// probes/mn/queue-all.mjs — 从**工作区**枚举全部 notes（1071 topic），不依赖 git 索引
import fs from 'node:fs'
import path from 'node:path'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')
const argv = process.argv.slice(2)
const flag = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d }
const repo = flag('repo', process.env.NOTES_REPO || 'notes-repo')
const size = Number(flag('size', 10))
const out = path.resolve(root, flag('out', 'runs/mn-queue-all.json'))
const notesDir = path.join(repo, 'notes')
const files = []
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name === 'note.html') files.push(path.relative(repo, p)) } }
walk(notesDir)
const topics = new Map()
for (const f of files) {
  const p = f.split('/')
  const topic = p[p.length - 4], locale = p[p.length - 3], platform = p[p.length - 2]
  const chapterKey = p.slice(1, 4).join('/')
  if (!topics.has(topic)) topics.set(topic, { topic, chapterKey, chapterTitle: p[3], files: [] })
  topics.get(topic).files.push({ path: f, locale, platform })
}
const slugify = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 34)
const ordered = [...topics.values()].sort((a, b) => (a.chapterKey + a.topic).localeCompare(b.chapterKey + b.topic))
const batches = []
for (let i = 0, n = 1; i < ordered.length; i += size, n++) {
  const chunk = ordered.slice(i, i + size)
  const chapters = [...new Set(chunk.map((t) => t.chapterKey))]
  const slug = (slugify(chapters[0].split('/').slice(-1)[0]) || 'b') + (chapters.length > 1 ? '-mix' : '')
  const idx = String(n).padStart(3, '0')
  batches.push({ batchId: slug + '-' + idx, chapterTitle: chapters.map((c) => c.split('/').slice(-1)[0]).join(' + '), chapters,
    branch: 'opt/' + slug + '-' + idx, topics: chunk.map((t) => t.topic), expected: chunk.flatMap((t) => t.files.map((f) => f.path)).sort() })
}
const plan = { generatedAt: new Date().toISOString(), source: 'worktree', repo, refSha: 'worktree', size,
  totals: { files: files.length, topics: topics.size, chapters: new Set(ordered.map((t) => t.chapterKey)).size, batches: batches.length }, batches }
fs.mkdirSync(path.dirname(out), { recursive: true })
fs.writeFileSync(out, JSON.stringify(plan, null, 1))
console.log(JSON.stringify(plan.totals, null, 1))
console.log('batch1:', batches[0].batchId, batches[0].topics.length + 't/' + batches[0].expected.length + 'f')
