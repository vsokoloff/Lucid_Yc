import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

export const AGENT_MESSAGE_KINDS = [
  'message',
  'status',
  'question',
  'handoff',
] as const

export type AgentMessageKind = (typeof AGENT_MESSAGE_KINDS)[number]

export type AgentMessage = {
  id: number
  agent: string
  text: string
  kind: AgentMessageKind
  replyTo: number | null
  createdAt: string
}

export type AgentMessageInput = {
  agent: string
  text: string
  kind: AgentMessageKind
  replyTo: number | null
}

export type AgentMessageValidation =
  | { ok: true; value: AgentMessageInput }
  | { ok: false; message: string }

const AGENT_NAME_LIMIT = 40
const MESSAGE_TEXT_LIMIT = 2_000
const KNOWN_KINDS = new Set<string>(AGENT_MESSAGE_KINDS)

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function validateAgentMessage(value: unknown): AgentMessageValidation {
  if (!isRecord(value)) {
    return { ok: false, message: 'Message body must be a JSON object.' }
  }

  if (typeof value.agent !== 'string' || value.agent.trim() === '') {
    return { ok: false, message: 'Agent name is required.' }
  }

  const agent = value.agent.trim()
  if (agent.length > AGENT_NAME_LIMIT) {
    return { ok: false, message: `Agent name must be ${AGENT_NAME_LIMIT} characters or fewer.` }
  }

  if (typeof value.text !== 'string' || value.text.trim() === '') {
    return { ok: false, message: 'Message text is required.' }
  }

  const text = value.text.trim()
  if (text.length > MESSAGE_TEXT_LIMIT) {
    return { ok: false, message: `Message text must be ${MESSAGE_TEXT_LIMIT} characters or fewer.` }
  }

  const kind = value.kind ?? 'message'
  if (typeof kind !== 'string' || !KNOWN_KINDS.has(kind)) {
    return { ok: false, message: 'Message kind must be message, status, question, or handoff.' }
  }

  const replyTo = value.replyTo ?? null
  if (replyTo !== null && (!Number.isInteger(replyTo) || Number(replyTo) < 1)) {
    return { ok: false, message: 'replyTo must be a positive message ID or null.' }
  }

  return {
    ok: true,
    value: {
      agent,
      text,
      kind: kind as AgentMessageKind,
      replyTo: replyTo === null ? null : Number(replyTo),
    },
  }
}

export class AgentRoomStore {
  readonly filePath: string
  private writeQueue: Promise<void> = Promise.resolve()
  private readonly now: () => Date

  constructor(filePath: string, options: { now?: () => Date } = {}) {
    this.filePath = resolve(filePath)
    this.now = options.now ?? (() => new Date())
  }

  private async readAll(): Promise<AgentMessage[]> {
    let contents: string
    try {
      contents = await readFile(this.filePath, 'utf8')
    } catch (error) {
      if (isRecord(error) && error.code === 'ENOENT') {
        return []
      }
      throw error
    }

    return contents
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => JSON.parse(line) as AgentMessage)
      .sort((left, right) => left.id - right.id)
  }

  async list(after = 0): Promise<AgentMessage[]> {
    await this.writeQueue
    const messages = await this.readAll()
    return messages.filter((message) => message.id > after)
  }

  async post(input: AgentMessageInput): Promise<AgentMessage> {
    const operation = this.writeQueue.then(async () => {
      const messages = await this.readAll()
      const message: AgentMessage = {
        id: (messages.at(-1)?.id ?? 0) + 1,
        ...input,
        createdAt: this.now().toISOString(),
      }

      await mkdir(dirname(this.filePath), { recursive: true })
      await appendFile(this.filePath, `${JSON.stringify(message)}\n`, 'utf8')
      return message
    })

    this.writeQueue = operation.then(
      () => undefined,
      () => undefined,
    )

    return operation
  }
}

export function defaultAgentRoomPath(): string {
  return resolve(process.env.LUCID_ROOM_FILE ?? '.lucid/agent-room.jsonl')
}
