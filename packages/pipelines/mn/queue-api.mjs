// probes/mn/queue-api.mjs — 用 GitHub API 生成批次队列（不依赖本地 git，绕开本地仓库损坏）
// 用法: node probes/mn/queue-api.mjs [--size 10] [--out runs/mn-queue.json]
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')
const argv = process.argv.slice(2)
const flag = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d }
const REPO = flag('repo', '1998x-stack/math-notes')
const size = Number(flag('size', 10))
const out = path.resolve(root, flag('out', 'runs/mn-queue.json'))

const lsRemote = execFileSync('git', ['ls-remote', `https://github.com/${REPO}.git`, 'refs/heads/main'], { encoding: 'utf8' }).trim().split(/\s+/)[0]
const sha = flag('sha', lsRemote)
const api = async (u) => { const r = await fetch(u, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'chatgpt-operator' } }); if (!r.ok) throw new Error(u + ' → ' + r.status); return r.json() }
const tree = await api(`https://api.github.com/repos/${REPO}/git/trees/${sha}?recursive=1`)
if (tree.truncated) console.log('⚠️ GitHub 返回 truncated=true，文件列表可能不完整')
const files = (tree.tree || []).filter((t) => t.type === 'blob' && /^notes\/.+\/note\.html$/.test(t.path)).map((t) => t.path)

const topics = new Map()
for (const f of files) {
  const p = f.split('/')
  const [, level, grade, chapter, topic, locale, platform] = p
  if (!topics.has(topic)) topics.set(topic, { topic, chapterKey: `${level}/${grade}/${chapter}`, files: [] })
  topics.get(topic).files.push({ path: f, locale, platform })
}
const slugify = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 38)
const ordered = [...topics.values()].sort((a, b) => (a.chapterKey + a.topic).localeCompare(b.chapterKey + b.topic))
const batches = []
for (let i = 0, n = 1; i < ordered.length; i += size, n++) {
  const chunk = ordered.slice(i, i + size)
  const chapters = [...new Set(chunk.map((t) => t.chapterKey))]
  const firstChap = chapters[0].split('/').slice(-1)[0]
  const slug = (slugify(firstChap) || 'batch') + (chapters.length > 1 ? '-mix' : '')
  const idx = String(n).padStart(2, '0')
  batches.push({
    batchId: slug + '-' + idx, chapterTitle: firstChap + (chapters.length > 1 ? ' (+' + (chapters.length - 1) + ' 章)' : ''),
    chapters, branch: 'opt/' + slug + '-' + idx,
    topics: chunk.map((t) => t.topic),
    expected: chunk.flatMap((t) => t.files.map((f) => f.path)).sort(),
  })
}
const plan = { generatedAt: new Date().toISOString(), ref: 'origin/main', refSha: sha, size, repo: REPO,
  totals: { files: files.length, topics: topics.size, chapters: new Set([...topics.values()].map((t) => t.chapterKey)).size, batches: batches.length }, batches }
fs.mkdirSync(path.dirname(out), { recursive: true })
fs.writeFileSync(out, JSON.stringify(plan, null, 1))
console.log(JSON.stringify(plan.totals, null, 1))
const b = batches[0]
console.log('batch1:', b.batchId, '|', b.branch, '| topics', b.topics.length, '| files', b.expected.length)