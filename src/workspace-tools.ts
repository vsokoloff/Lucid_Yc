import { lstat, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'

export class WorkspacePathError extends Error {}

export class WorkspaceTools {
  constructor(private readonly workspaceRoot: string) {}

  async listFiles(): Promise<string[]> {
    await mkdir(this.workspaceRoot, { recursive: true })
    return this.listFilesFrom('')
  }

  async readFile(filePath: string): Promise<{ path: string; content: string }> {
    const resolved = await this.resolveExistingPath(filePath)
    const info = await lstat(resolved.absolutePath)

    if (!info.isFile()) {
      throw new WorkspacePathError('Only regular files can be read.')
    }

    return {
      path: resolved.relativePath,
      content: await readFile(resolved.absolutePath, 'utf8'),
    }
  }

  async writeFile(
    filePath: string,
    content: string,
  ): Promise<{ path: string; bytesWritten: number }> {
    if (typeof content !== 'string') {
      throw new WorkspacePathError('File content must be a string.')
    }

    const resolved = await this.resolveWritePath(filePath)
    await writeFile(resolved.absolutePath, content, 'utf8')

    return {
      path: resolved.relativePath,
      bytesWritten: Buffer.byteLength(content, 'utf8'),
    }
  }

  private async listFilesFrom(relativeDirectory: string): Promise<string[]> {
    const absoluteDirectory = resolve(this.workspaceRoot, relativeDirectory)
    const entries = await readdir(absoluteDirectory, { withFileTypes: true })
    const files: string[] = []

    for (const entry of entries) {
      if (entry.isSymbolicLink()) {
        continue
      }

      const relativePath = relativeDirectory
        ? `${relativeDirectory}/${entry.name}`
        : entry.name

      if (entry.isDirectory()) {
        files.push(...(await this.listFilesFrom(relativePath)))
      } else if (entry.isFile()) {
        files.push(relativePath)
      }
    }

    return files.sort()
  }

  private async resolveExistingPath(filePath: string): Promise<ResolvedPath> {
    const resolved = this.resolveLexicalPath(filePath)
    await this.assertNoSymlinksInPath(resolved.absolutePath)
    return resolved
  }

  private async resolveWritePath(filePath: string): Promise<ResolvedPath> {
    const resolved = this.resolveLexicalPath(filePath)
    const workspace = resolve(this.workspaceRoot)
    const segments = resolved.relativePath.split('/')
    let current = workspace

    await mkdir(workspace, { recursive: true })

    for (const segment of segments.slice(0, -1)) {
      current = resolve(current, segment)
      await mkdir(current, { recursive: true })
    }

    await this.assertNoSymlinksInPath(resolved.absolutePath, true)
    return resolved
  }

  private resolveLexicalPath(filePath: string): ResolvedPath {
    if (typeof filePath !== 'string' || !filePath || filePath.includes('\0')) {
      throw new WorkspacePathError('A non-empty file path is required.')
    }

    if (isAbsolute(filePath)) {
      throw new WorkspacePathError('Absolute paths are not allowed.')
    }

    const workspace = resolve(this.workspaceRoot)
    const absolutePath = resolve(workspace, filePath)
    const relativePath = relative(workspace, absolutePath)

    if (
      !relativePath ||
      relativePath === '..' ||
      relativePath.startsWith(`..${sep}`) ||
      isAbsolute(relativePath)
    ) {
      throw new WorkspacePathError('Paths must remain inside the demo workspace.')
    }

    return {
      absolutePath,
      relativePath: relativePath.split(sep).join('/'),
    }
  }

  private async assertNoSymlinksInPath(
    absolutePath: string,
    allowMissingFinalPath = false,
  ): Promise<void> {
    const workspace = resolve(this.workspaceRoot)
    const relativePath = relative(workspace, absolutePath)
    const segments = relativePath ? relativePath.split(sep) : []
    let current = workspace

    const workspaceInfo = await lstat(workspace)
    if (workspaceInfo.isSymbolicLink()) {
      throw new WorkspacePathError('Symbolic links are not allowed in the demo workspace.')
    }

    for (const [index, segment] of segments.entries()) {
      current = resolve(current, segment)

      try {
        const info = await lstat(current)
        if (info.isSymbolicLink()) {
          throw new WorkspacePathError(
            'Symbolic links are not allowed in the demo workspace.',
          )
        }
      } catch (error: unknown) {
        const isFinalPath = index === segments.length - 1
        if (allowMissingFinalPath && isFinalPath && isMissingFileError(error)) {
          return
        }
        throw error
      }
    }
  }
}

type ResolvedPath = {
  absolutePath: string
  relativePath: string
}

function isMissingFileError(error: unknown): error is NodeJS.ErrnoException {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as NodeJS.ErrnoException).code === 'ENOENT'
  )
}
