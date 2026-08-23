import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve } from 'node:path'

export const FILE_TOOLS = ['list_files', 'read_file', 'write_file'] as const

export type FileToolName = (typeof FILE_TOOLS)[number]

export type FileToolCall = {
  callId: string
  name: FileToolName
  arguments: Record<string, unknown>
}

export type FileToolResult =
  | { kind: 'write_success'; relativePath: string; output: string }
  | { kind: 'ok'; output: string }
  | { kind: 'error'; output: string }

export class SandboxPathError extends Error {
  readonly code = 'UNSAFE_PATH'

  constructor(message: string) {
    super(message)
    this.name = 'SandboxPathError'
  }
}

export function resolveWorkspacePath(
  workspaceRoot: string,
  requestedPath: string,
  options: { allowRoot?: boolean } = {},
): string {
  const trimmed = requestedPath.trim()
  if (trimmed === '' || trimmed === '.') {
    if (options.allowRoot) {
      return resolve(workspaceRoot)
    }

    throw new SandboxPathError('A relative file path is required.')
  }

  if (isAbsolute(trimmed)) {
    throw new SandboxPathError('Absolute paths are not allowed.')
  }

  const workspace = resolve(workspaceRoot)
  const resolved = resolve(workspace, trimmed)
  const relativePath = relative(workspace, resolved)

  if (relativePath === '' && !options.allowRoot) {
    throw new SandboxPathError('Path must stay inside the demo workspace.')
  }

  if (relativePath.startsWith('..') || isAbsolute(relativePath)) {
    throw new SandboxPathError('Path must stay inside the demo workspace.')
  }

  return resolved
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function toolError(message: string): FileToolResult {
  return { kind: 'error', output: message }
}

export function createSandboxTools(workspaceRoot: string) {
  const workspace = resolve(workspaceRoot)

  return {
    async execute(call: FileToolCall): Promise<FileToolResult> {
      try {
        if (call.name === 'list_files') {
          const requested = asString(call.arguments.path) ?? '.'
          const directory = resolveWorkspacePath(workspace, requested, { allowRoot: true })
          const entries = await readdir(directory, { withFileTypes: true })
          const names = entries
            .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
            .sort()
          return { kind: 'ok', output: JSON.stringify(names) }
        }

        if (call.name === 'read_file') {
          const relativePath = asString(call.arguments.path)
          if (relativePath === null) {
            return toolError('read_file requires a string path.')
          }

          const absolutePath = resolveWorkspacePath(workspace, relativePath)
          const content = await readFile(absolutePath, 'utf8')
          return { kind: 'ok', output: content }
        }

        if (call.name === 'write_file') {
          const relativePath = asString(call.arguments.path)
          const content = asString(call.arguments.content)
          if (relativePath === null || content === null) {
            return toolError('write_file requires string path and content.')
          }

          const absolutePath = resolveWorkspacePath(workspace, relativePath)
          await mkdir(dirname(absolutePath), { recursive: true })
          await writeFile(absolutePath, content, 'utf8')
          return {
            kind: 'write_success',
            relativePath,
            output: `Wrote ${relativePath}`,
          }
        }

        return toolError('Unknown file tool.')
      } catch (error) {
        if (error instanceof SandboxPathError) {
          return toolError(error.message)
        }

        const message = error instanceof Error ? error.message : 'File tool failed.'
        return toolError(message)
      }
    },
  }
}
