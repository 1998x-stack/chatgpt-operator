// probes/mn/queue.mjs — 从 main 的 git 树生成批次队列（可复现、不猜）
// 用法: node probes/mn/queue.mjs [--repo DIR] [--size 10] [--chapter s2-c17] [--out runs/mn-queue.json]
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')
const argv = process.argv.slice(2)
const flag = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d }
const repo = flag('repo', process.env.NOTES_REPO || 'notes-repo')
const size = Number(flag('size', 10))
const onlyChapter = flag('chapter', '')
const out = path.resolve(root, flag('out', 'runs/mn-queue.json'))
const ref = flag('ref', 'origin/main')

const git = (...a) => execFileSync('git', ['-C', repo, '-c', 'core.quotePath=false', ...a], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
// git 分支名不许有空格/中文：slug 成 ASCII kebab
const slugify = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
git('fetch', '--quiet', 'origin', 'main')
const files = git('-c', 'core.quotePath=false', 'ls-tree', '-r', '--name-only', ref).split('\n').filter((f) => /^notes\/.+\/note\.html$/.test(f))

// notes/<level>/<grade>/<chapter>/<TOPIC>/<locale>/<platform>/note.html
const topics = new Map()
for (const f of files) {
  const p = f.split('/')
  const [, level, grade, chapter, topic, locale, platform] = p
  if (!topics.has(topic)) topics.set(topic, { topic, level, grade, chapter, chapterKey: `${level}/${grade}/${chapter}`, files: [] })
  topics.get(topic).files.push({ path: f, locale, platform })
}

const byChapter = new Map()
for (const t of topics.values()) {
  if (onlyChapter && !t.chapterKey.includes(onlyChapter)) continue
  if (!byChapter.has(t.chapterKey)) byChapter.set(t.chapterKey, [])
  byChapter.get(t.chapterKey).push(t)
}

// 顺序装填（允许跨章凑满 size）：保持同章 topic 尽量落在同一批
const ordered = [...byChapter].sort().flatMap(([k, list]) => list.sort((a, b) => a.topic.localeCompare(b.topic)))
const batches = []
for (let i = 0, n = 1; i < ordered.length; i += size, n++) {
  const chunk = ordered.slice(i, i + size)
  const chapters = [...new Set(chunk.map((t) => t.chapterKey))]
  const firstChap = chapters[0].split('/').slice(-1)[0]
  const slug = (slugify(firstChap) || slugify(chapters[0])) + (chapters.length > 1 ? '-mix' : '')
  const idx = String(n).padStart(2, '0')
  batches.push({
    batchId: slug + '-' + idx,
    chapterTitle: firstChap + (chapters.length > 1 ? ' (+' + (chapters.length - 1) + ' 章)' : ''),
    chapters,
    branch: 'opt/' + slug + '-' + idx,
    topics: chunk.map((t) => t.topic),
    expected: chunk.flatMap((t) => t.files.map((f) => f.path)).sort(),
  })
}

const refSha = git('rev-parse', ref).trim()   // 远端 main 正在被别人推送：必须钉住 SHA
const plan = {
  generatedAt: new Date().toISOString(), ref, refSha, size, repo,
  totals: { files: files.length, topics: topics.size, chapters: byChapter.size, batches: batches.length },
  batches,
}
fs.mkdirSync(path.dirname(out), { recursive: true })
fs.writeFileSync(out, JSON.stringify(plan, null, 1))
console.log(JSON.stringify(plan.totals, null, 1))
const b = batches[0]
console.log('首批:', b.batchId, '| branch', b.branch, '| topics', b.topics.length, '| files', b.expected.length)
console.log('→', path.relative(root, out))