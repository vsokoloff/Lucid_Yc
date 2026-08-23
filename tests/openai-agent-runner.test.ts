import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import OpenAI from 'openai'
import type { Response } from 'openai/resources/responses/responses'
import { runOpenAIAgent } from '../src/openai-agent-runner.ts'
import type { RunUpdate } from '../src/run-updates.ts'

type FunctionCall = {
  callId: string
  name: string
  arguments: Record<string, string>
}

function functionCallResponse(id: string, call: FunctionCall): Response {
  return {
    id,
    status: 'completed',
    output: [
      {
        type: 'function_call',
        call_id: call.callId,
        name: call.name,
        arguments: JSON.stringify(call.arguments),
      },
    ],
    output_text: '',
  } as unknown as Response
}

function completedResponse(id: string, outputText = 'Finished editing.'): Response {
  return {
    id,
    status: 'completed',
    output: [],
    output_text: outputText,
  } as unknown as Response
}

function mockClient(responses: Response[], requests: unknown[]): OpenAI {
  return {
    responses: {
      create: async (request: unknown): Promise<Response> => {
        requests.push(request)
        const response = responses.shift()
        assert.ok(response, 'mock received more API calls than expected')
        return response
      },
    },
  } as unknown as OpenAI
}

test('executes a validated write tool call and returns its function output', async () => {
  const workspaceRoot = await mkdtemp(join(tmpdir(), 'lucid-runner-'))
  const requests: unknown[] = []
  const client = mockClient(
    [
      functionCallResponse('response-1', {
        callId: 'call-1',
        name: 'write_file',
        arguments: { path: 'auth.py', content: 'state A' },
      }),
      completedResponse('response-2', 'Finished editing auth.py.'),
    ],
    requests,
  )
  const updates: RunUpdate[] = []

  try {
    const result = await runOpenAIAgent({
      prompt: 'Write state A to auth.py.',
      workspaceRoot,
      client,
      onUpdate: (update) => updates.push(update),
    })

    assert.equal(result.outputText, 'Finished editing auth.py.')
    assert.deepEqual(result.trace, [
      { turn: 1, file: 'auth.py', content: 'state A' },
    ])
    assert.deepEqual(updates.map((update) => update.type), [
      'file_edit',
      'run_complete',
    ])
    assert.equal(requests.length, 2)

    const continuation = requests[1] as {
      previous_response_id?: string
      input?: unknown
    }
    assert.equal(continuation.previous_response_id, 'response-1')
    assert.deepEqual(continuation.input, [
      {
        type: 'function_call_output',
        call_id: 'call-1',
        output: JSON.stringify({
          ok: true,
          path: 'auth.py',
          bytesWritten: 7,
          loopDetected: false,
        }),
      },
    ])
  } finally {
    await rm(workspaceRoot, { recursive: true, force: true })
  }
})

test('emits one loop_detected update for a run', async () => {
  const workspaceRoot = await mkdtemp(join(tmpdir(), 'lucid-loop-runner-'))
  const requests: unknown[] = []
  const client = mockClient(
    [
      functionCallResponse('response-1', {
        callId: 'call-1',
        name: 'write_file',
        arguments: { path: 'auth.py', content: 'state A' },
      }),
      functionCallResponse('response-2', {
        callId: 'call-2',
        name: 'write_file',
        arguments: { path: 'auth.py', content: 'state B' },
      }),
      functionCallResponse('response-3', {
        callId: 'call-3',
        name: 'write_file',
        arguments: { path: 'auth.py', content: 'state A' },
      }),
      functionCallResponse('response-4', {
        callId: 'call-4',
        name: 'write_file',
        arguments: { path: 'auth.py', content: 'state C' },
      }),
      completedResponse('response-5'),
    ],
    requests,
  )
  const updates: RunUpdate[] = []

  try {
    await runOpenAIAgent({
      prompt: 'Create a loop, then make one further edit.',
      workspaceRoot,
      client,
      onUpdate: (update) => updates.push(update),
    })

    assert.equal(
      updates.filter((update) => update.type === 'loop_detected').length,
      1,
    )
  } finally {
    await rm(workspaceRoot, { recursive: true, force: true })
  }
})

test('fails instead of completing when OpenAI returns an incomplete response', async () => {
  const workspaceRoot = await mkdtemp(join(tmpdir(), 'lucid-failed-runner-'))
  const requests: unknown[] = []
  const client = mockClient(
    [
      {
        id: 'response-failed',
        status: 'incomplete',
        incomplete_details: { reason: 'max_output_tokens' },
        output: [],
        output_text: '',
      } as unknown as Response,
    ],
    requests,
  )

  try {
    await assert.rejects(
      runOpenAIAgent({
        prompt: 'Write auth.py.',
        workspaceRoot,
        client,
      }),
      /OpenAI response did not complete/,
    )
  } finally {
    await rm(workspaceRoot, { recursive: true, force: true })
  }
})
