import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

import { healthyEdits, loopingEdits } from './demo-fixture.ts'
import { detectLoop } from './detect-loop.ts'
import {
  createSandboxTools,
  FILE_TOOLS,
  resolveWorkspacePath,
  type FileToolCall,
  type FileToolName,
} from './sandbox-files.ts'
import type { FileEdit, LoopSignal } from './types.ts'

export type RunUpdate =
  | { type: 'file_edit'; edit: FileEdit; trace: FileEdit[] }
  | { type: 'loop_detected'; signal: LoopSignal; trace: FileEdit[] }
  | { type: 'run_complete'; trace: FileEdit[]; signal: LoopSignal | null }

export type FunctionCallOutput = {
  callId: string
  output: string
}

export type AgentTurn =
  | { type: 'function_calls'; calls: FileToolCall[] }
  | { type: 'done' }

export type AgentModel = {
  start(prompt: string): Promise<AgentTurn>
  continue(toolOutputs: FunctionCallOutput[]): Promise<AgentTurn>
}

export type ObserverUpdate = {
  edit: FileEdit
  trace: FileEdit[]
  signal: LoopSignal | null
}

export type AgentObserver = {
  recordSuccessfulWrite(filePath: string): Promise<ObserverUpdate>
}

export type AgentRunner = {
  run(prompt?: string): AsyncIterable<RunUpdate>
}

export type DemoScenario = 'looping' | 'healthy'

export type RunApiErrorCode = 'INVALID_PROMPT' | 'RUN_FAILED'

export type RunApiResult =
  | { status: 200; body: { updates: RunUpdate[] } }
  | {
      status: 400 | 500
      body: {
        error: { code: RunApiErrorCode; message: string }
      }
    }

const KNOWN_TOOLS = new Set<string>(FILE_TOOLS)

function isFileToolName(name: string): name is FileToolName {
  return KNOWN_TOOLS.has(name)
}

export function createDiskObserver(workspaceRoot: string): AgentObserver {
  const workspace = resolve(workspaceRoot)
  const trace: FileEdit[] = []
  let nextTurn = 1

  return {
    async recordSuccessfulWrite(filePath: string): Promise<ObserverUpdate> {
      const absolutePath = resolveWorkspacePath(workspace, filePath)
      const content = await readFile(absolutePath, 'utf8')
      const edit: FileEdit = {
        turn: nextTurn,
        file: filePath,
        content,
      }
      nextTurn += 1
      trace.push(edit)
      return {
        edit,
        trace: [...trace],
        signal: detectLoop(trace),
      }
    },
  }
}

export function createScriptedModel(writes: Array<{ path: string; content: string }>): AgentModel {
  let index = 0

  const nextTurn = (): AgentTurn => {
    const write = writes[index]
    index += 1
    if (!write) {
      return { type: 'done' }
    }

    return {
      type: 'function_calls',
      calls: [
        {
          callId: `write_${index}`,
          name: 'write_file',
          arguments: { path: write.path, content: write.content },
        },
      ],
    }
  }

  return {
    async start() {
      return nextTurn()
    },
    async continue() {
      return nextTurn()
    },
  }
}

function writesForScenario(scenario: DemoScenario): Array<{ path: string; content: string }> {
  const edits = scenario === 'healthy' ? healthyEdits : loopingEdits
  return edits.map((edit) => ({ path: edit.file, content: edit.content }))
}

export async function* runAgent(options: {
  prompt: string
  model: AgentModel
  observer: AgentObserver
  workspace: string
}): AsyncGenerator<RunUpdate> {
  const tools = createSandboxTools(options.workspace)
  let turn = await options.model.start(options.prompt)
  let lastTrace: FileEdit[] = []
  let lastSignal: LoopSignal | null = null

  while (turn.type === 'function_calls') {
    const outputs: FunctionCallOutput[] = []

    for (const call of turn.calls) {
      if (!isFileToolName(call.name)) {
        outputs.push({
          callId: call.callId,
          output: `Unsupported tool: ${call.name}`,
        })
        continue
      }

      const result = await tools.execute(call)
      outputs.push({ callId: call.callId, output: result.output })

      if (result.kind !== 'write_success') {
        continue
      }

      const observed = await options.observer.recordSuccessfulWrite(result.relativePath)
      lastTrace = observed.trace
      lastSignal = observed.signal
      yield { type: 'file_edit', edit: observed.edit, trace: observed.trace }

      if (observed.signal) {
        yield { type: 'loop_detected', signal: observed.signal, trace: observed.trace }
      }
    }

    turn = await options.model.continue(outputs)
  }

  yield { type: 'run_complete', trace: lastTrace, signal: lastSignal }
}

export async function collectRunUpdates(
  run: AsyncIterable<RunUpdate>,
): Promise<RunUpdate[]> {
  const updates: RunUpdate[] = []
  for await (const update of run) {
    updates.push(update)
  }
  return updates
}

export function createDemoRunner(options: {
  workspace: string
  scenario?: DemoScenario
  observer?: AgentObserver
  model?: AgentModel
}): AgentRunner {
  const scenario = options.scenario ?? 'looping'
  const observer = options.observer ?? createDiskObserver(options.workspace)
  const model = options.model ?? createScriptedModel(writesForScenario(scenario))

  return {
    run(prompt = '') {
      return runAgent({
        prompt,
        model,
        observer,
        workspace: options.workspace,
      })
    },
  }
}

export async function buildRunApiResult(
  prompt: unknown,
  runner: AgentRunner,
): Promise<RunApiResult> {
  if (typeof prompt !== 'string' || prompt.trim() === '') {
    return {
      status: 400,
      body: {
        error: {
          code: 'INVALID_PROMPT',
          message: 'Provide a prompt string to start an agent run.',
        },
      },
    }
  }

  try {
    const updates = await collectRunUpdates(runner.run(prompt))
    return { status: 200, body: { updates } }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The agent run failed.'
    return {
      status: 500,
      body: {
        error: {
          code: 'RUN_FAILED',
          message,
        },
      },
    }
  }
}
