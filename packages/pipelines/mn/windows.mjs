// packages/pipelines/mn/windows.mjs — programmatic entry for the hard-clock window pool.
// The pool itself is gen2.mjs (a script with top-level orchestration); this module is the stable
// API surface so callers do not have to know that. It spawns the runner and streams its events.
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

/**
 * @param {object} o
 * @param {string} o.project    project URL (e.g. https://chatgpt.com/g/g-.../project)
 * @param {number} [o.slots=5]  conversations in flight
 * @param {number} [o.perSlot=1] work units handed to each window
 * @param {number} [o.minutes=20] hard deadline per window, from open time
 * @param {string} o.queue      path to the queue json
 * @param {(e:object)=>void} [o.onEvent]
 */
export function runWindows({ project, slots = 5, perSlot = 1, minutes = 20, queue, onEvent } = {}) {
  return new Promise((resolve, reject) => {
    const args = [path.join(here, 'gen2.mjs'), '--slots', String(slots), '--per-slot', String(perSlot), '--minutes', String(minutes)]
    if (queue) args.push('--queue', queue)
    if (project) args.push('--project', project)
    const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'inherit'] })
    let buf = ''
    child.stdout.on('data', (d) => {
      buf += d.toString()
      const lines = buf.split('\n'); buf = lines.pop() || ''
      for (const line of lines) {
        if (!line.trim()) continue
        try { onEvent ? onEvent(JSON.parse(line.replace(/^\S+\s+/, ''))) : process.stdout.write(line + '\n') } catch { process.stdout.write(line + '\n') }
      }
    })
    child.on('error', reject)
    child.on('exit', (code) => (code === 0 ? resolve({ code }) : reject(new Error('windows exited ' + code))))
  })
}
