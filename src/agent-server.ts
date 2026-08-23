import { createServer } from 'node:http'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import {
  collectRunUpdates,
  createDiskObserver,
  runAgent,
  type RunUpdate,
} from './agent-runner.ts'
import { createOpenAIModel } from './openai-runner.ts'

const port = Number(process.env.LUCID_AGENT_PORT ?? 3001)
const workspaceBase = resolve(process.env.LUCID_DEMO_WORKSPACE ?? '.lucid-workspace')

const server = createServer(async (request, response) => {
  if (request.method !== 'POST' || request.url !== '/run') {
    sendJson(response, 404, { error: 'Not found.' })
    return
  }

  let runWorkspace: string | undefined

  try {
    const body = await readJson(request)
    const prompt = body.prompt
    if (typeof prompt !== 'string' || !prompt.trim()) {
      sendJson(response, 400, { error: 'A non-empty prompt is required.' })
      return
    }

    await mkdir(workspaceBase, { recursive: true })
    runWorkspace = await mkdtemp(join(workspaceBase, 'run-'))
    const updates: RunUpdate[] = await collectRunUpdates(
      runAgent({
        prompt,
        model: createOpenAIModel(),
        observer: createDiskObserver(runWorkspace),
        workspace: runWorkspace,
      }),
    )
    let completion: Extract<RunUpdate, { type: 'run_complete' }> | undefined
    for (const update of updates) {
      if (update.type === 'run_complete') {
        completion = update
      }
    }

    sendJson(response, 200, {
      updates,
      result: completion
        ? { trace: completion.trace, signal: completion.signal }
        : { trace: [], signal: null },
    })
  } catch (error: unknown) {
    console.error('Lucid agent run failed.', error)
    sendJson(response, 500, {
      error: 'Unable to complete the agent run. Check the server logs for details.',
    })
  } finally {
    if (runWorkspace) {
      await rm(runWorkspace, { recursive: true, force: true })
    }
  }
})

server.listen(port, '127.0.0.1', () => {
  console.log(`Lucid agent server listening on http://localhost:${port}`)
})

async function readJson(request: import('node:http').IncomingMessage): Promise<Record<string, unknown>> {
  let body = ''

  for await (const chunk of request) {
    body += chunk
    if (body.length > 64_000) {
      throw new Error('Request body is too large.')
    }
  }

  const parsed: unknown = JSON.parse(body)
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Request body must be a JSON object.')
  }
  return parsed as Record<string, unknown>
}

function sendJson(
  response: import('node:http').ServerResponse,
  status: number,
  payload: unknown,
): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(payload))
}
