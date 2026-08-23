import OpenAI from 'openai'
import type {
  FunctionTool,
  Response,
  ResponseFunctionToolCall,
  ResponseInputItem,
} from 'openai/resources/responses/responses'
import { AgentObserver } from './agent-observer.ts'
import { detectLoop } from './detect-loop.ts'
import type { RunUpdate } from './run-updates.ts'
import type { FileEdit, LoopSignal } from './types.ts'
import { WorkspaceTools } from './workspace-tools.ts'

const DEFAULT_MODEL = 'gpt-5.6'
const MAX_TOOL_ROUNDS = 20

const SYSTEM_INSTRUCTIONS = [
  'You are a coding agent operating inside a disposable demo workspace.',
  'Use only the provided file tools to inspect or edit files.',
  'Never claim to have changed a file unless write_file succeeded.',
  'Do not request shell access, network access, or files outside the workspace.',
].join(' ')

const agentTools: FunctionTool[] = [
  {
    type: 'function',
    name: 'list_files',
    description: 'List all regular files in the disposable demo workspace.',
    strict: true,
    parameters: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
  },
  {
    type: 'function',
    name: 'read_file',
    description: 'Read a UTF-8 file using a relative path inside the demo workspace.',
    strict: true,
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative path inside the demo workspace.' },
      },
      required: ['path'],
      additionalProperties: false,
    },
  },
  {
    type: 'function',
    name: 'write_file',
    description:
      'Write complete UTF-8 content to a relative path inside the demo workspace.',
    strict: true,
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative path inside the demo workspace.' },
        content: { type: 'string', description: 'Complete replacement file content.' },
      },
      required: ['path', 'content'],
      additionalProperties: false,
    },
  },
]

export type RunAgentOptions = {
  prompt: string
  workspaceRoot: string
  model?: string
  onUpdate?: (update: RunUpdate) => void
  client?: OpenAI
}

export type AgentRunResult = {
  trace: FileEdit[]
  signal: LoopSignal | null
  outputText: string
}

/**
 * Runs OpenAI Responses function calls against a sandboxed workspace. The
 * model requests tools; it never receives direct filesystem access.
 */
export async function runOpenAIAgent({
  prompt,
  workspaceRoot,
  model = DEFAULT_MODEL,
  onUpdate,
  client,
}: RunAgentOptions): Promise<AgentRunResult> {
  if (!prompt.trim()) {
    throw new Error('A prompt is required to run the agent.')
  }

  const openai = client ?? new OpenAI()
  const workspace = new WorkspaceTools(workspaceRoot)
  const observer = new AgentObserver(workspaceRoot)
  let loopAlreadyEmitted = false
  const emitUpdate = (update: RunUpdate): void => {
    if (update.type === 'loop_detected') {
      if (loopAlreadyEmitted) {
        return
      }
      loopAlreadyEmitted = true
    }
    onUpdate?.(update)
  }
  let response = await openai.responses.create({
    model,
    instructions: SYSTEM_INSTRUCTIONS,
    input: prompt,
    tools: agentTools,
    tool_choice: 'auto',
    parallel_tool_calls: false,
  })

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    assertCompletedResponse(response)
    const functionCalls = response.output.filter(isFunctionCall)

    if (functionCalls.length === 0) {
      const signal = detectLoop(observer.trace)
      const complete: RunUpdate = {
        type: 'run_complete',
        trace: observer.trace,
        signal,
      }
      emitUpdate(complete)

      return {
        trace: observer.trace,
        signal,
        outputText: response.output_text,
      }
    }

    const outputs: ResponseInputItem[] = []

    for (const call of functionCalls) {
      const output = await executeToolCall(call, workspace, observer, emitUpdate)
      outputs.push({
        type: 'function_call_output',
        call_id: call.call_id,
        output: JSON.stringify(output),
      })
    }

    response = await openai.responses.create({
      model,
      instructions: SYSTEM_INSTRUCTIONS,
      previous_response_id: response.id,
      input: outputs,
      tools: agentTools,
      tool_choice: 'auto',
      parallel_tool_calls: false,
    })
  }

  throw new Error(`Agent exceeded the ${MAX_TOOL_ROUNDS}-round tool limit.`)
}

async function executeToolCall(
  call: ResponseFunctionToolCall,
  workspace: WorkspaceTools,
  observer: AgentObserver,
  onUpdate?: (update: RunUpdate) => void,
): Promise<Record<string, unknown>> {
  try {
    const args = parseArguments(call.arguments)

    switch (call.name) {
      case 'list_files':
        assertExactKeys(args, [])
        return { ok: true, files: await workspace.listFiles() }
      case 'read_file': {
        assertExactKeys(args, ['path'])
        const file = await workspace.readFile(readString(args, 'path'))
        return { ok: true, ...file }
      }
      case 'write_file': {
        assertExactKeys(args, ['path', 'content'])
        const write = await workspace.writeFile(
          readString(args, 'path'),
          readString(args, 'content'),
        )
        const update = await observer.recordSuccessfulWrite(write.path)
        onUpdate?.({ type: 'file_edit', edit: update.edit, trace: update.trace })

        if (update.signal) {
          onUpdate?.({
            type: 'loop_detected',
            signal: update.signal,
            trace: update.trace,
          })
        }

        return {
          ok: true,
          ...write,
          loopDetected: update.signal !== null,
        }
      }
      default:
        return { ok: false, error: `Unknown tool: ${call.name}` }
    }
  } catch (error: unknown) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Tool execution failed.',
    }
  }
}

function isFunctionCall(item: Response['output'][number]): item is ResponseFunctionToolCall {
  return item.type === 'function_call'
}

function parseArguments(argumentsJson: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(argumentsJson)
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Tool arguments must be a JSON object.')
  }
  return parsed as Record<string, unknown>
}

function assertExactKeys(args: Record<string, unknown>, allowed: string[]): void {
  const unexpected = Object.keys(args).filter((key) => !allowed.includes(key))
  const missing = allowed.filter((key) => !(key in args))

  if (unexpected.length || missing.length) {
    throw new Error('Tool arguments do not match the required schema.')
  }
}

function readString(args: Record<string, unknown>, key: string): string {
  const value = args[key]
  if (typeof value !== 'string') {
    throw new Error(`${key} must be a string.`)
  }
  return value
}

function assertCompletedResponse(response: Response): void {
  if (response.status === 'completed') {
    return
  }

  const detail =
    response.error?.message ?? response.incomplete_details?.reason ?? response.status
  throw new Error(`OpenAI response did not complete: ${detail}`)
}
