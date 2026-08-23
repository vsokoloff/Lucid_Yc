import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { detectLoop } from '../src/detect-loop.ts'
import type { FileEdit } from '../src/types.ts'

const hash = (content: string): string =>
  createHash('sha256').update(content).digest('hex')

test('detects A -> B -> A for auth.py', () => {
  const edits: FileEdit[] = [
    { turn: 1, file: 'auth.py', content: 'A' },
    { turn: 2, file: 'auth.py', content: 'B' },
    { turn: 3, file: 'auth.py', content: 'A' },
  ]

  assert.deepEqual(detectLoop(edits), {
    detected: true,
    file: 'auth.py',
    firstSeenTurn: 1,
    repeatedAtTurn: 3,
    hash: hash('A'),
  })
})

test('does not detect A -> B -> C', () => {
  const edits: FileEdit[] = [
    { turn: 1, file: 'auth.py', content: 'A' },
    { turn: 2, file: 'auth.py', content: 'B' },
    { turn: 3, file: 'auth.py', content: 'C' },
  ]

  assert.equal(detectLoop(edits), null)
})

test('does not confuse equal content in different files', () => {
  const edits: FileEdit[] = [
    { turn: 1, file: 'auth.py', content: 'same state' },
    { turn: 2, file: 'users.py', content: 'same state' },
  ]

  assert.equal(detectLoop(edits), null)
})

test('reports the first and repeated turns for the first loop found', () => {
  const edits: FileEdit[] = [
    { turn: 4, file: 'auth.py', content: 'B' },
    { turn: 2, file: 'auth.py', content: 'A' },
    { turn: 6, file: 'auth.py', content: 'A' },
  ]

  const signal = detectLoop(edits)

  assert.ok(signal)
  assert.equal(signal.firstSeenTurn, 2)
  assert.equal(signal.repeatedAtTurn, 6)
  assert.equal(signal.hash, hash('A'))
})
