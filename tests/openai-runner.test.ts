import assert from 'node:assert/strict'
import test from 'node:test'

import type OpenAI from 'openai'
import type { Response } from 'openai/resources/responses/responses'

import { createOpenAIModel } from '../src/openai-runner.ts'

test('adapts OpenAI function calls to Lucid AgentModel turns', async () => {
  const requests: unknown[] = []
  const responses: Response[] = [
    {
      id: 'resp_first',
      output: [
        {
          type: 'function_call',
          call_id: 'call_write',
          name: 'write_file',
          arguments: JSON.stringify({ path: 'auth.py', content: 'state A' }),
        },
      ],
    } as unknown as Response,
    {
      id: 'resp_done',
      output: [],
    } as unknown as Response,
  ]

  const client = {
    responses: {
      async create(request: unknown): Promise<Response> {
        requests.push(request)
        const response = responses.shift()
        if (!response) {
          throw new Error('Unexpected OpenAI request.')
        }
        return response
      },
    },
  } as unknown as OpenAI

  const model = createOpenAIModel({ client, model: 'test-model' })
  const firstTurn = await model.start('Restore auth.py to its first state.')

  assert.deepEqual(firstTurn, {
    type: 'function_calls',
    calls: [
      {
        callId: 'call_write',
        name: 'write_file',
        arguments: { path: 'auth.py', content: 'state A' },
      },
    ],
  })

  const finalTurn = await model.continue([
    { callId: 'call_write', output: 'Wrote auth.py' },
  ])

  assert.deepEqual(finalTurn, { type: 'done' })
  assert.deepEqual(requests[1], {
    model: 'test-model',
    previous_response_id: 'resp_first',
    input: [
      {
        type: 'function_call_output',
        call_id: 'call_write',
        output: 'Wrote auth.py',
      },
    ],
    tools: (requests[0] as { tools: unknown }).tools,
  })
})
