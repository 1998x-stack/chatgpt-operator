#!/usr/bin/env node
// Thin dispatcher: every command is a file in ../src, and none of them contain logic.
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const cmd = process.argv[2]
const known = ['preflight', 'send', 'wait', 'artifact', 'verify', 'batch']
if (!cmd || !known.includes(cmd)) {
  console.log('chatgpt-operator <command> [options]')
  console.log('  commands: ' + known.join(', '))
  process.exit(cmd ? 2 : 0)
}
const target = cmd === 'artifact' ? 'artifact-path.mjs' : cmd + '.mjs'
const r = spawnSync(process.execPath, [path.join(here, '../src', target), ...process.argv.slice(3)], { stdio: 'inherit' })
process.exit(r.status ?? 1)
