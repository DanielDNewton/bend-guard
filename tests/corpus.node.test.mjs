// Every call in tests/corpus/*.jsonl gets the answer that the case expects.
//
//   node --test tests/corpus.node.test.mjs
//   BG_POLICY=<compiled file> node --test --test-name-pattern=git tests/corpus.node.test.mjs
//
// One case per line:
//   name, tool, args
//   opts      what differs from the made-up project in lib/policy.mjs: cwds, root, home, state, rules
//   expect    "allow" or "deny"
//   reason    a part of the reason of a refusal
//   meaning   parts of what the checker reads in the call (showMeaning in lib/policy.mjs)
//   why       why this answer is right

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { load, call, showMeaning } from './lib/policy.mjs'

const DIR = new URL('./corpus/', import.meta.url)
const P = await load()

for (const file of fs.readdirSync(DIR)) {
  for (const line of fs.readFileSync(new URL(file, DIR), 'utf8').split(/\r?\n/).filter(Boolean)) {
    const c = JSON.parse(line)
    test(`${file.replace('.jsonl', '')}: ${c.name}`, () => {
      const asked = call(c.tool, c.args, c.opts)
      const verdict = P['Policy.decide'](asked)
      const meaning = showMeaning(P['Policy.meaning'](asked))
      const about = `${c.why}\n  ${JSON.stringify(c.args)} ${JSON.stringify(c.opts ?? {})}\n  ${meaning}\n  ${verdict.reason ?? ''}`
      assert.equal(verdict.$.toLowerCase(), c.expect, about)
      if (c.reason) assert.ok(verdict.reason.includes(c.reason), about)
      for (const part of c.meaning ?? []) assert.ok(meaning.toLowerCase().includes(part.toLowerCase()), `${part} is not in\n${about}`)
    })
  }
}
