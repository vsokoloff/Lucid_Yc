import OpenAI from 'openai'
import type { Response } from 'openai/resources/responses/responses'

import type {
  AgentModel,
  AgentTurn,
  FunctionCallOutput,
} from './agent-runner.ts'
import type { FileToolCall } from './sandbox-files.ts'

export type CreateOpenAIModelOptions = {
  model?: string
  client?: OpenAI
}

const tools = [
  {
    type: 'function' as const,
    name: 'list_files',
    description: 'List all files in the dedicated run workspace.',
    strict: true,
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
      required: [],
    },
  },
  {
    type: 'function' as const,
    name: 'read_file',
    description: 'Read a UTF-8 text file from the dedicated run workspace.',
    strict: true,
    parameters: {
      type: 'object',
      properties: { path: { type: 'string' } },
      additionalProperties: false,
      required: ['path'],
    },
  },
  {
    type: 'function' as const,
    name: 'write_file',
    description: 'Write complete UTF-8 content to a file in the dedicated run workspace.',
    strict: true,
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        content: { type: 'string' },
      },
      additionalProperties: false,
      required: ['path', 'content'],
    },
  },
]

const instructions = `You are a coding agent operating only in a dedicated sandbox workspace.
Use the provided file tools to inspect and modify files. Never claim that a file was changed unless write_file succeeded.
Do not request shell, network, git, deletion, or filesystem operations outside the provided tools.`

function parseArguments(argumentsJson: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(argumentsJson)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Tool arguments must be a JSON object.')
  }
  return parsed as Record<string, unknown>
}

function responseToTurn(response: Response): AgentTurn {
  const calls = response.output
    .filter((item) => item.type === 'function_call')
    .map((call): FileToolCall => {
      const argumentsObject = parseArguments(call.arguments)
      if (call.name !== 'list_files' && call.name !== 'read_file' && call.name !== 'write_file') {
        throw new Error(`OpenAI requested unavailable tool "${call.name}".`)
      }

      return {
        callId: call.call_id,
        name: call.name,
        arguments: argumentsObject,
      }
    })

  if (calls.length === 0) {
    return { type: 'done' }
  }

  return { type: 'function_calls', calls }
}

/**
 * Adapts OpenAI Responses API function calls to Lucid's existing AgentModel.
 * The caller remains responsible for executing tools through runAgent().
 */
export function createOpenAIModel({
  model = process.env.OPENAI_MODEL ?? 'gpt-5.6',
  client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY }),
}: CreateOpenAIModelOptions = {}): AgentModel {
  let previousResponseId: string | null = null

  return {
    async start(prompt: string): Promise<AgentTurn> {
      const response = await client.responses.create({
        model,
        instructions,
        input: prompt,
        tools,
      })
      previousResponseId = response.id
      return responseToTurn(response)
    },

    async continue(toolOutputs: FunctionCallOutput[]): Promise<AgentTurn> {
      if (!previousResponseId) {
        throw new Error('OpenAI model must be started before it can continue.')
      }

      const response = await client.responses.create({
        model,
        previous_response_id: previousResponseId,
        input: toolOutputs.map((toolOutput) => ({
          type: 'function_call_output' as const,
          call_id: toolOutput.callId,
          output: toolOutput.output,
        })),
        tools,
      })
      previousResponseId = response.id
      return responseToTurn(response)
    },
  }
}
