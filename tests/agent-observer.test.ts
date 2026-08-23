import assert from 'node:assert/strict'
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { AgentObserver } from '../src/agent-observer.ts'
import { WorkspaceTools } from '../src/workspace-tools.ts'

async function withWorkspace(
  run: (workspaceRoot: string) => Promise<void>,
): Promise<void> {
  const workspaceRoot = await mkdtemp(join(tmpdir(), 'lucid-observer-'))
  try {
    await run(workspaceRoot)
  } finally {
    await rm(workspaceRoot, { recursive: true, force: true })
  }
}

test('records one FileEdit after one successful write', async () => {
  await withWorkspace(async (workspaceRoot) => {
    const tools = new WorkspaceTools(workspaceRoot)
    const observer = new AgentObserver(workspaceRoot)

    await tools.writeFile('auth.py', 'def get_user(id): return None')
    const update = await observer.recordSuccessfulWrite('auth.py')

    assert.deepEqual(update.edit, {
      turn: 1,
      file: 'auth.py',
      content: 'def get_user(id): return None',
    })
    assert.equal(update.signal, null)
    assert.deepEqual(update.trace, [update.edit])
  })
})

test('rejected writes create no observer event', async () => {
  await withWorkspace(async (workspaceRoot) => {
    const tools = new WorkspaceTools(workspaceRoot)
    const observer = new AgentObserver(workspaceRoot)

    await assert.rejects(
      tools.writeFile('../outside.py', 'should not be written'),
      /remain inside the demo workspace/,
    )

    assert.deepEqual(observer.trace, [])
  })
})

test('read_file rejects a path beneath a symbolic-link directory', async () => {
  const workspaceRoot = await mkdtemp(join(tmpdir(), 'lucid-workspace-'))
  const outsideRoot = await mkdtemp(join(tmpdir(), 'lucid-outside-'))

  try {
    await writeFile(join(outsideRoot, 'secret.txt'), 'outside workspace')
    await symlink(outsideRoot, join(workspaceRoot, 'outside-link'), 'dir')

    const tools = new WorkspaceTools(workspaceRoot)
    await assert.rejects(
      tools.readFile('outside-link/secret.txt'),
      /Symbolic links are not allowed/,
    )
  } finally {
    await rm(workspaceRoot, { recursive: true, force: true })
    await rm(outsideRoot, { recursive: true, force: true })
  }
})

test('real A -> B -> A writes return a loop signal', async () => {
  await withWorkspace(async (workspaceRoot) => {
    const tools = new WorkspaceTools(workspaceRoot)
    const observer = new AgentObserver(workspaceRoot)

    await tools.writeFile('auth.py', 'state A')
    await observer.recordSuccessfulWrite('auth.py')
    await tools.writeFile('auth.py', 'state B')
    await observer.recordSuccessfulWrite('auth.py')
    await tools.writeFile('auth.py', 'state A')
    const update = await observer.recordSuccessfulWrite('auth.py')

    assert.deepEqual(update.trace.map((edit) => edit.turn), [1, 2, 3])
    assert.deepEqual(update.signal && {
      file: update.signal.file,
      firstSeenTurn: update.signal.firstSeenTurn,
      repeatedAtTurn: update.signal.repeatedAtTurn,
    }, {
      file: 'auth.py',
      firstSeenTurn: 1,
      repeatedAtTurn: 3,
    })
  })
})
