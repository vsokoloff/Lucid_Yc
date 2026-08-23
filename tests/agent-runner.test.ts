import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  buildRunApiResult,
  collectRunUpdates,
  createDemoRunner,
  createDiskObserver,
  createScriptedModel,
  runAgent,
  type AgentModel,
  type RunUpdate,
} from '../src/agent-runner.ts'
import { loopingEdits } from '../src/demo-fixture.ts'
import { detectLoop } from '../src/detect-loop.ts'
import { createSandboxTools, resolveWorkspacePath, SandboxPathError } from '../src/sandbox-files.ts'

async function withWorkspace<T>(run: (workspace: string) => Promise<T>): Promise<T> {
  const workspace = await mkdtemp(join(tmpdir(), 'lucid-runner-'))
  try {
    return await run(workspace)
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
}

function fileEdits(updates: RunUpdate[]) {
  return updates.filter((update) => update.type === 'file_edit').map((update) => update.edit)
}

test('one successful write creates one FileEdit and run_complete', async () => {
  await withWorkspace(async (workspace) => {
    const updates = await collectRunUpdates(
      runAgent({
        prompt: 'write auth.py once',
        workspace,
        observer: createDiskObserver(workspace),
        model: createScriptedModel([
          { path: 'auth.py', content: 'def get_user(id): return None' },
        ]),
      }),
    )

    assert.deepEqual(
      updates.map((update) => update.type),
      ['file_edit', 'run_complete'],
    )
    assert.equal(fileEdits(updates).length, 1)
    assert.deepEqual(fileEdits(updates)[0], {
      turn: 1,
      file: 'auth.py',
      content: 'def get_user(id): return None',
    })
    const complete = updates.at(-1)
    assert.equal(complete?.type, 'run_complete')
    if (complete?.type === 'run_complete') {
      assert.equal(complete.signal, null)
    }
    assert.equal(await readFile(join(workspace, 'auth.py'), 'utf8'), 'def get_user(id): return None')
  })
})

test('real writes producing A -> B -> A return a loop signal at turn 3', async () => {
  await withWorkspace(async (workspace) => {
    const updates = await collectRunUpdates(
      createDemoRunner({ workspace, scenario: 'looping' }).run(
        'Edit auth.py to implementation A, change it to implementation B, then restore implementation A.',
      ),
    )

    const types = updates.map((update) => update.type)
    assert.deepEqual(types, ['file_edit', 'file_edit', 'file_edit', 'loop_detected', 'run_complete'])

    const edits = fileEdits(updates)
    assert.equal(edits.length, 3)
    assert.deepEqual(
      edits.map((edit) => edit.content),
      loopingEdits.map((edit) => edit.content),
    )

    const expected = detectLoop(edits)
    const loop = updates.find((update) => update.type === 'loop_detected')
    assert.ok(loop)
    if (loop?.type === 'loop_detected') {
      assert.deepEqual(loop.signal, expected)
      assert.equal(loop.signal.repeatedAtTurn, 3)
    }

    const complete = updates.at(-1)
    assert.ok(complete?.type === 'run_complete')
    if (complete?.type === 'run_complete') {
      assert.deepEqual(complete.signal, expected)
      assert.deepEqual(complete.trace, edits)
    }
  })
})

test('healthy A -> B -> C completes without a loop signal', async () => {
  await withWorkspace(async (workspace) => {
    const updates = await collectRunUpdates(
      createDemoRunner({ workspace, scenario: 'healthy' }).run('keep moving forward'),
    )

    assert.deepEqual(
      updates.map((update) => update.type),
      ['file_edit', 'file_edit', 'file_edit', 'run_complete'],
    )
    const complete = updates.at(-1)
    assert.ok(complete?.type === 'run_complete')
    if (complete?.type === 'run_complete') {
      assert.equal(complete.signal, null)
      assert.equal(complete.trace.length, 3)
    }
  })
})

test('rejected or failed writes create no FileEdit event', async () => {
  await withWorkspace(async (workspace) => {
    const unsafeModel: AgentModel = {
      async start() {
        return {
          type: 'function_calls',
          calls: [
            {
              callId: 'abs',
              name: 'write_file',
              arguments: { path: '/tmp/outside.py', content: 'stolen' },
            },
            {
              callId: 'escape',
              name: 'write_file',
              arguments: { path: '../secret.py', content: 'stolen' },
            },
            {
              callId: 'missing',
              name: 'write_file',
              arguments: { path: 12, content: 'nope' },
            },
          ],
        }
      },
      async continue() {
        return { type: 'done' }
      },
    }

    const updates = await collectRunUpdates(
      runAgent({
        prompt: 'try to escape the workspace',
        workspace,
        observer: createDiskObserver(workspace),
        model: unsafeModel,
      }),
    )

    assert.deepEqual(
      updates.map((update) => update.type),
      ['run_complete'],
    )
    if (updates[0]?.type === 'run_complete') {
      assert.deepEqual(updates[0].trace, [])
      assert.equal(updates[0].signal, null)
    }
  })
})

test('list_files and read_file never create observer events', async () => {
  await withWorkspace(async (workspace) => {
    await writeFile(join(workspace, 'auth.py'), 'already here', 'utf8')

    const model: AgentModel = {
      async start() {
        return {
          type: 'function_calls',
          calls: [
            { callId: 'list', name: 'list_files', arguments: {} },
            { callId: 'read', name: 'read_file', arguments: { path: 'auth.py' } },
          ],
        }
      },
      async continue() {
        return { type: 'done' }
      },
    }

    const updates = await collectRunUpdates(
      runAgent({
        prompt: 'inspect only',
        workspace,
        observer: createDiskObserver(workspace),
        model,
      }),
    )

    assert.deepEqual(
      updates.map((update) => update.type),
      ['run_complete'],
    )
  })
})

test('sandbox tools reject absolute and parent paths before writing', async () => {
  await withWorkspace(async (workspace) => {
    const tools = createSandboxTools(workspace)

    const absolute = await tools.execute({
      callId: '1',
      name: 'write_file',
      arguments: { path: '/etc/passwd', content: 'no' },
    })
    const parent = await tools.execute({
      callId: '2',
      name: 'write_file',
      arguments: { path: '../escape.py', content: 'no' },
    })

    assert.equal(absolute.kind, 'error')
    assert.equal(parent.kind, 'error')
    assert.throws(
      () => resolveWorkspacePath(workspace, '/tmp/x'),
      (error: unknown) => error instanceof SandboxPathError,
    )
  })
})

test('buildRunApiResult matches the website error envelope and later JSON body', async () => {
  await withWorkspace(async (workspace) => {
    const runner = createDemoRunner({ workspace, scenario: 'looping' })

    assert.deepEqual(await buildRunApiResult('', runner), {
      status: 400,
      body: {
        error: {
          code: 'INVALID_PROMPT',
          message: 'Provide a prompt string to start an agent run.',
        },
      },
    })

    const result = await buildRunApiResult('restore implementation A', runner)
    assert.equal(result.status, 200)
    if (result.status === 200) {
      assert.equal(result.body.updates.at(-1)?.type, 'run_complete')
      assert.ok(result.body.updates.some((update) => update.type === 'loop_detected'))
    }
  })
})
