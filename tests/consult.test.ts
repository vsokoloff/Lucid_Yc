import assert from 'node:assert/strict'
import test from 'node:test'

import { chartReply, readConsultQuestion, type ConsultChart } from '../src/consult.ts'

const loopingChart: ConsultChart = {
  caseId: 'LUCID-001',
  patient: 'Auth writer',
  status: 'critical',
  name: 'File-state loop',
  summary: 'auth.py returned to its exact turn-1 state at turn 3.',
  file: 'auth.py',
  evidence: [
    { turn: 1, file: 'auth.py', content: 'def get_user(id): return None', shortHash: 'ce9387' },
    { turn: 2, file: 'auth.py', content: 'def get_user(id): return Result.ok(None)', shortHash: '274b01' },
    { turn: 3, file: 'auth.py', content: 'def get_user(id): return None', shortHash: 'ce9387' },
  ],
}

test('chart replies stay tied to the filed diagnosis', () => {
  const reply = chartReply(loopingChart, 'Why is this a loop?')

  assert.match(reply, /File-state loop/)
  assert.match(reply, /turn 1/)
  assert.match(reply, /turn 3/)
  assert.match(reply, /SHA-256/)
  assert.match(reply, /Why is this a loop/)
  assert.doesNotMatch(reply, /sk-/)
})

test('consult questions must be present and reasonably short', () => {
  assert.equal(readConsultQuestion({}).ok, false)
  assert.equal(readConsultQuestion({ question: '   ' }).ok, false)
  assert.equal(readConsultQuestion({ question: 'Why did auth.py repeat?' }).ok, true)
})
