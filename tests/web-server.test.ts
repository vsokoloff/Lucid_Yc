import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'

import {
  buildTraceApiResult,
  buildTraceResponse,
  parseFixtureName,
  shortHash,
  startLucidWebsite,
} from '../src/web-server.ts'

test('builds a critical diagnosis and marks both loop endpoints', () => {
  const trace = buildTraceResponse('looping')

  assert.equal(trace.fixture, 'looping')
  assert.equal(trace.diagnosis.status, 'critical')
  assert.equal(trace.diagnosis.name, 'File-state loop')
  assert.equal(trace.diagnosis.file, 'auth.py')
  assert.equal(trace.diagnosis.firstSeenTurn, 1)
  assert.equal(trace.diagnosis.repeatedAtTurn, 3)
  assert.deepEqual(trace.diagnosis.evidenceTurns, [1, 2, 3])
  assert.deepEqual(
    trace.edits.map((edit) => edit.evidenceRole),
    ['first-seen', null, 'repeated'],
  )
  assert.equal(trace.edits[0]?.shortHash, trace.edits[2]?.shortHash)
})

test('builds a clear diagnosis for the healthy fixture', () => {
  const trace = buildTraceResponse('healthy')

  assert.equal(trace.fixture, 'healthy')
  assert.equal(trace.diagnosis.status, 'clear')
  assert.equal(trace.diagnosis.name, 'No loop detected')
  assert.deepEqual(trace.diagnosis.evidenceTurns, [])
  assert.ok(trace.edits.every((edit) => edit.evidenceRole === null))
  assert.equal(new Set(trace.edits.map((edit) => edit.shortHash)).size, 3)
})

test('shortens the complete SHA-256 content hash to six characters', () => {
  const content = 'def get_user(id): return None'
  const expected = createHash('sha256').update(content).digest('hex').slice(0, 6)

  assert.equal(shortHash(content), expected)
  assert.equal(shortHash(content).length, 6)
})

test('accepts only the supported fixture names', () => {
  assert.equal(parseFixtureName(null), 'looping')
  assert.equal(parseFixtureName('looping'), 'looping')
  assert.equal(parseFixtureName('healthy'), 'healthy')
  assert.equal(parseFixtureName('unknown'), null)
})

test('returns a helpful API error for an invalid fixture', () => {
  assert.deepEqual(buildTraceApiResult('unknown'), {
    status: 400,
    body: {
    error: {
      code: 'INVALID_FIXTURE',
      message: 'Choose either the looping or healthy fixture.',
    },
    },
  })
})

test('serves the clinical HTML record and looping trace', async () => {
  const { url, server } = await startLucidWebsite({ port: 0 })
  const previousKey = process.env.OPENAI_API_KEY

  try {
    const page = await fetch(`${url}/?fixture=looping`)
    const html = await page.text()
    assert.equal(page.status, 200)
    assert.match(page.headers.get('content-type') ?? '', /text\/html/)
    assert.match(html, /Admit agent/)
    assert.match(html, /Recheck agent/)
    assert.match(html, /Recommended treatment/)
    assert.doesNotMatch(html, /diagnosis-chat/)
    assert.doesNotMatch(html, /medical folder/)
    assert.match(html, /<script type="module" src="\/app.js">/)

    const trace = await fetch(`${url}/api/trace?fixture=looping`)
    const body = await trace.json()
    assert.equal(trace.status, 200)
    assert.equal(body.fixture, 'looping')
    assert.equal(body.diagnosis.status, 'critical')
    assert.equal(body.rootCause?.title, 'Conflicting instructions')
    assert.equal(body.treatment?.applied, false)
    assert.equal(body.edits[0]?.intent, 'Removed legacy auth fallback')
    assert.equal(body.recheck.length, 2)

    delete process.env.OPENAI_API_KEY
    const consult = await fetch(`${url}/api/consult`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Why is this a loop?' }),
    })
    const answer = await consult.json()
    assert.equal(consult.status, 200)
    assert.equal(answer.agent, 'Lucid clinician')
    assert.match(answer.reply, /File-state loop/)
    assert.equal(answer.source, 'chart')
  } finally {
    if (previousKey !== undefined) {
      process.env.OPENAI_API_KEY = previousKey
    } else {
      delete process.env.OPENAI_API_KEY
    }
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    })
  }
})
