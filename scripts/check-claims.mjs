#!/usr/bin/env node
// scripts/check-claims.mjs — every documented claim is asserted against this tree.
// A claim that cannot be asserted in code belongs in docs/08-verification.md as "unverified".
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const read = (p) => { try { return fs.readFileSync(path.join(ROOT, p), 'utf8') } catch { return '' } }
const has = (p) => fs.existsSync(path.join(ROOT, p))

const readme = read('README.md'), agents = read('AGENTS.md'), docs = read('docs/00-README.md')
const concepts = read('docs/01-concepts.md'), channel = read('docs/02-channel.md')
const oracle = read('docs/03-oracle.md'), artifact = read('docs/04-artifact.md')
const windows = read('docs/05-windows.md'), study = read('docs/06-case-study.md')
const runbook = read('docs/07-runbook.md'), verify = read('docs/08-verification.md')

const checks = [
  // ── structure ──
  ['README exists and states the three contracts', /control plane/i.test(readme) && /oracle/i.test(readme) && /artifact/i.test(readme)],
  ['README declares macOS + Chrome + no CDP', /macOS/i.test(readme) && /no CDP/i.test(readme)],
  ['README carries the operational-risk section', /terms of service|Rate limits apply/i.test(readme)],
  ['AGENTS.md has exactly 12 non-negotiables', (agents.match(/^\d+\. \*\*/gm) || []).length === 12],
  ['AGENTS.md failure taxonomy covers 429 and channel stall', /RATE_LIMITED/.test(agents) && /CHANNEL_STALL/.test(agents)],
  ['docs map lists all eight documents', ['01-concepts','02-channel','03-oracle','04-artifact','05-windows','06-case-study','07-runbook','08-verification'].every((d) => docs.includes(d))],
  ['LICENSE is MIT', /MIT License/.test(read('LICENSE'))],

  // ── contracts are stated where they belong ──
  ['concepts define the five words', ['Turn','Drift','Oracle gap','Artifact contract','Slot'].every((k) => concepts.includes(k))],
  ['channel doc names the single-channel constraint', /single channel/i.test(channel)],
  ['channel doc forbids visibility as a cause', /Do not wait for\s+visibility/i.test(channel.replace(/\n/g, ' '))],
  ['oracle doc requires "added this turn"', /added this turn/i.test(oracle)],
  ['oracle doc requires finish_details', /finish_details/.test(oracle)],
  ['artifact doc forbids "last estuary URL"', /the last estuary URL/i.test(artifact)],
  ['artifact doc requires max(/Count)', /maximum|max\(\/Count\)/i.test(artifact)],
  ['windows doc states one monitoring loop', /One monitoring loop/i.test(windows)],
  ['windows doc separates 429 from channel faults', /429 instead/.test(windows)],
  ['windows doc states hard clocks', /Hard clocks/i.test(windows)],

  // ── honesty requirements ──
  ['case study reports failures, not only wins', /What went wrong/i.test(study)],
  ['verification ledger marks at least one claim unverified', /unverified/i.test(verify)],
  ['verification ledger records at least one refutation', /refuted/i.test(verify)],
  ['runbook has an escalation rule', /Escalation rule/i.test(runbook)],

  // ── safety rails in prose ──
  ['docs forbid copying cookies / opening a debug port', /never copy|no cookie copying/i.test(readme + agents)],
  ['cleanup scoped to your own project id', /your.{0,4}(project id|own)/i.test(windows + runbook)],

  // ── no leaked secrets ──
  ['no email addresses in tracked docs', !/[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test([readme, agents, concepts, channel, oracle, artifact, windows, study, runbook, verify].join('\n'))],
  ['no bearer tokens in tracked docs', !/eyJ[A-Za-z0-9_-]{10,}/.test([readme, agents, windows, study].join('\n'))],
  ['no absolute user paths in docs', !/\/Users\/[a-z]/i.test([readme, agents, channel, oracle, artifact, windows, study, runbook, verify].join('\n'))],

  // ── examples exist and are runnable in principle ──
  ['layout status is disclosed as partially implemented', /Partially implemented/i.test(docs) && /flat modules/i.test(docs)],
  ['README repeats the same disclosure', /Implementation status/i.test(readme)],
  ['examples present', has('examples/01-pdf-report/README.md') && has('examples/02-batch-windows/README.md') && has('examples/03-branch-gate/README.md')],
]

let bad = 0
for (const [name, ok] of checks) { console.log((ok ? '✅ ' : '❌ ') + name); if (!ok) bad++ }
console.log('\n核验 ' + checks.length + ' 条，未落地 ' + bad)
process.exit(bad ? 1 : 0)