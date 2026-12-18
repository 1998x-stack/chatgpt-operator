// lib/artifact.mjs — 产物面：从 sandbox 产物取回真实字节
// 关键事实（实测）：下载由 Service Worker 发出，页面 fetch 打桩看不到；
// 打开预览面板后，浏览器自己请求 /backend-api/estuary/content?id=file_...，可从 performance 资源里读到。
// 评审后加固：只认"点击之后新增"的候选，且必须唯一；分块解码长度必须校验。
import fs from 'node:fs'
import path from 'node:path'
import { jsInTab, execAsync, sleep } from './chrome.mjs'

const LIST_ESTUARY = 'JSON.stringify(performance.getEntriesByType("resource").map(function(e){return e.name}).filter(function(n){return n.indexOf("/backend-api/estuary/content?id=file_")>=0}))'
const CLICK_PREVIEW = 'JSON.stringify((function(){var bs=[].slice.call(document.querySelectorAll("button")).filter(function(b){return /的预览|preview/i.test(b.getAttribute("aria-label")||"")});if(!bs.length)return{ok:false};bs[bs.length-1].click();return{ok:true,n:bs.length}})())'

const listUrls = async (n) => JSON.parse(String(await jsInTab(n, LIST_ESTUARY)).trim() || '[]')

/**
 * 取"本次点击新增的" estuary URL。
 * 不能简单取最后一条：复用 tab 时 performance 里残留上一轮的 URL，会下载到别的文件（评审 P0）。
 */
export async function discoverFileUrls(n, { forceClick = false } = {}) {
  const before = new Set(await listUrls(n))
  if (!forceClick && before.size) {
    // 未强制刷新时也要求"能唯一确定"：只有恰好一条历史候选才敢用
    const only = [...before]
    if (only.length === 1) return only
  }
  const click = JSON.parse(String(await jsInTab(n, CLICK_PREVIEW)).trim() || '{}')
  if (!click.ok) throw new Error('ESTUARY_NO_PREVIEW_BUTTON')
  let fresh = []
  for (let i = 0; i < 20; i++) {
    await sleep(800)
    const now = await listUrls(n)
    fresh = now.filter((u) => !before.has(u))
    if (fresh.length) break
  }
  const uniq = [...new Set(fresh)]
  if (uniq.length === 0) throw new Error('ESTUARY_NONE_AFTER_PREVIEW')
  if (uniq.length > 1) throw new Error('ESTUARY_AMBIGUOUS:' + uniq.length)   // 宁可报错也不猜
  return uniq
}

/** 在页面内把 URL 读成 ArrayBuffer 并缓存，返回字节数 + content-type */
export async function bufferInPage(n, url) {
  const js = `(async () => {
    window.__ab = null
    const res = await fetch(${JSON.stringify(url)}, { credentials: 'include' })
    if (!res.ok) return { ok: false, status: res.status }
    window.__ab = await res.arrayBuffer()
    return { ok: true, bytes: window.__ab.byteLength, type: res.headers.get('content-type') || '' }
  })()`
  return execAsync(n, js, { tries: 600, gap: 500 })
}

export async function readChunk(n, offset, len) {
  const js = `(() => {
    const u8 = new Uint8Array(window.__ab, ${offset}, ${len})
    let s = ''
    const step = 8192
    for (let i = 0; i < u8.length; i += step) s += String.fromCharCode.apply(null, u8.subarray(i, i + step))
    return btoa(s)
  })()`
  return String(await jsInTab(n, js, 180000)).trim()
}

/** 完整下载：候选必须是 PDF；分块长度逐一校验；只扫头尾算页数（避免整份 latin1 复制） */
export async function saveArtifact(n, outPath, { chunk = 512 * 1024, requirePdf = true } = {}) {
  const urls = await discoverFileUrls(n, { forceClick: true })
  const url = urls[0]
  const meta = await bufferInPage(n, url)
  if (!meta.ok) throw new Error('ESTUARY_FETCH_FAILED_' + meta.status)
  if (requirePdf && !/application\/pdf/i.test(meta.type)) throw new Error('ESTUARY_NOT_PDF:' + meta.type)

  fs.mkdirSync(path.dirname(outPath), { recursive: true })
  const fd = fs.openSync(outPath + '.part', 'w')
  let written = 0
  try {
    for (let off = 0; off < meta.bytes; off += chunk) {
      const want = Math.min(chunk, meta.bytes - off)
      const b64 = await readChunk(n, off, want)
      const part = Buffer.from(b64, 'base64')
      if (part.length !== want) throw new Error('CHUNK_SHORT off=' + off + ' want=' + want + ' got=' + part.length)
      fs.writeSync(fd, part)
      written += part.length
    }
  } finally { fs.closeSync(fd) }
  if (written !== meta.bytes) throw new Error('ARTIFACT_SIZE_MISMATCH ' + written + ' != ' + meta.bytes)
  fs.renameSync(outPath + '.part', outPath)

  // 只读头 8 字节 + 全文件扫 /Count（分块读，避免一次 latin1 复制整份）
  const head = Buffer.alloc(8)
  const rfd = fs.openSync(outPath, 'r'); fs.readSync(rfd, head, 0, 8, 0); fs.closeSync(rfd)
  const isPdf = head.slice(0, 5).toString('latin1') === '%PDF-'
  const buf = fs.readFileSync(outPath)
  const counts = [...buf.toString('latin1').matchAll(/\/Count\s+(\d+)/g)].map((m) => Number(m[1]))
  const pages = counts.length ? Math.max(...counts) : 0
  return { file: outPath, bytes: written, pages, isPdf, url, contentType: meta.type, pageCounts: counts }
}
