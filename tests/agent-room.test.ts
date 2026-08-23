import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { AgentRoomStore, validateAgentMessage } from '../src/agent-room.ts'

async function withRoom<T>(run: (filePath: string) => Promise<T>): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), 'lucid-room-'))
  try {
    return await run(join(directory, 'messages.jsonl'))
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

test('validates and normalizes an agent message', () => {
  assert.deepEqual(validateAgentMessage({ agent: ' Detector ', text: ' Loop found. ' }), {
    ok: true,
    value: {
      agent: 'Detector',
      text: 'Loop found.',
      kind: 'message',
      replyTo: null,
    },
  })
})

test('rejects incomplete and unsupported messages', () => {
  assert.deepEqual(validateAgentMessage({ agent: '', text: 'hello' }), {
    ok: false,
    message: 'Agent name is required.',
  })
  assert.deepEqual(validateAgentMessage({ agent: 'Detector', text: '', kind: 'status' }), {
    ok: false,
    message: 'Message text is required.',
  })
  assert.deepEqual(validateAgentMessage({ agent: 'Detector', text: 'hello', kind: 'alert' }), {
    ok: false,
    message: 'Message kind must be message, status, question, or handoff.',
  })
  assert.deepEqual(validateAgentMessage({ agent: 'Detector', text: 'hello', replyTo: 0 }), {
    ok: false,
    message: 'replyTo must be a positive message ID or null.',
  })
})

test('persists messages and returns only entries after a cursor', async () => {
  await withRoom(async (filePath) => {
    const timestamps = [
      new Date('2026-08-23T20:00:00.000Z'),
      new Date('2026-08-23T20:00:05.000Z'),
    ]
    const room = new AgentRoomStore(filePath, {
      now: () => timestamps.shift() ?? new Date('2026-08-23T20:00:10.000Z'),
    })

    const first = await room.post({
      agent: 'Detector',
      text: 'Loop found in auth.py.',
      kind: 'status',
      replyTo: null,
    })
    const second = await room.post({
      agent: 'Display',
      text: 'Rendering the evidence now.',
      kind: 'handoff',
      replyTo: first.id,
    })

    assert.equal(first.id, 1)
    assert.equal(second.id, 2)
    assert.equal(second.replyTo, 1)
    assert.deepEqual(await room.list(1), [second])

    const reloaded = new AgentRoomStore(filePath)
    assert.deepEqual(await reloaded.list(), [first, second])
  })
})

test('serializes concurrent posts with unique increasing IDs', async () => {
  await withRoom(async (filePath) => {
    const room = new AgentRoomStore(filePath)
    const messages = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        room.post({
          agent: `Agent ${index + 1}`,
          text: `Update ${index + 1}`,
          kind: 'status',
          replyTo: null,
        }),
      ),
    )

    assert.deepEqual(messages.map((message) => message.id), [1, 2, 3, 4, 5, 6, 7, 8])
    assert.equal((await room.list()).length, 8)
  })
})
