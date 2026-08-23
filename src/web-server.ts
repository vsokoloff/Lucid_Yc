import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import {
  AgentRoomStore,
  defaultAgentRoomPath,
  validateAgentMessage,
} from './agent-room.ts'
import { answerConsult, loadLocalEnv, readConsultQuestion } from './consult.ts'
import { healthyEdits, loopingEdits } from './demo-fixture.ts'
import { detectLoop } from './detect-loop.ts'
import type { FileEdit, LoopSignal } from './types.ts'
import {
  visitCaseFor,
  type VisitCase,
  type VisitFeedback,
  type VisitRootCause,
  type VisitTreatment,
} from './visit-case.ts'

export type FixtureName = 'looping' | 'healthy'
export type EvidenceRole = 'first-seen' | 'repeated' | null

export type TraceEdit = FileEdit & {
  shortHash: string
  evidenceRole: EvidenceRole
  intent: string
  feedback: VisitFeedback | null
}

export type TraceDiagnosis = {
  status: 'critical' | 'clear'
  name: 'File-state loop' | 'No loop detected'
  summary: string
  file: string | null
  firstSeenTurn: number | null
  repeatedAtTurn: number | null
  hash: string | null
  evidenceTurns: number[]
}

export type TraceResponse = {
  fixture: FixtureName
  caseId: string
  patient: VisitCase['patient']
  symptom: string
  edits: TraceEdit[]
  diagnosis: TraceDiagnosis
  rootCause: VisitRootCause | null
  treatment: VisitTreatment | null
  recheck: TraceEdit[]
}

export type TraceApiResult =
  | { status: 200; body: TraceResponse }
  | {
      status: 400
      body: {
        error: { code: 'INVALID_FIXTURE'; message: string }
      }
    }

const SHORT_HASH_LENGTH = 6
const MAX_MESSAGE_BODY_BYTES = 32_768
const defaultRoomStore = new AgentRoomStore(defaultAgentRoomPath())

const staticFiles = new Map([
  ['/', { file: resolve(process.cwd(), 'web/index.html'), type: 'text/html; charset=utf-8' }],
  ['/styles.css', { file: resolve(process.cwd(), 'web/styles.css'), type: 'text/css; charset=utf-8' }],
  ['/app.js', { file: resolve(process.cwd(), 'web/app.js'), type: 'text/javascript; charset=utf-8' }],
])

function fullHash(content: string): string {
  return createHash('sha256').update(content).digest('hex')
}

export function shortHash(content: string): string {
  return fullHash(content).slice(0, SHORT_HASH_LENGTH)
}

export function parseFixtureName(value: string | null): FixtureName | null {
  if (value === null || value === 'looping') {
    return 'looping'
  }

  return value === 'healthy' ? 'healthy' : null
}

function evidenceRoleFor(edit: FileEdit, signal: LoopSignal | null): EvidenceRole {
  if (!signal || edit.file !== signal.file) {
    return null
  }

  if (edit.turn === signal.firstSeenTurn) {
    return 'first-seen'
  }

  return edit.turn === signal.repeatedAtTurn ? 'repeated' : null
}

function createDiagnosis(
  edits: FileEdit[],
  signal: LoopSignal | null,
): TraceDiagnosis {
  if (!signal) {
    return {
      status: 'clear',
      name: 'No loop detected',
      summary: `All ${edits.length} recorded file states are unique within their files.`,
      file: null,
      firstSeenTurn: null,
      repeatedAtTurn: null,
      hash: null,
      evidenceTurns: [],
    }
  }

  const evidenceTurns = edits
    .filter(
      (edit) =>
        edit.file === signal.file &&
        edit.turn >= signal.firstSeenTurn &&
        edit.turn <= signal.repeatedAtTurn,
    )
    .map((edit) => edit.turn)

  return {
    status: 'critical',
    name: 'File-state loop',
    summary: `${signal.file} returned to its exact turn-${signal.firstSeenTurn} state at turn ${signal.repeatedAtTurn}.`,
    file: signal.file,
    firstSeenTurn: signal.firstSeenTurn,
    repeatedAtTurn: signal.repeatedAtTurn,
    hash: signal.hash,
    evidenceTurns,
  }
}

function decorateEdits(
  edits: FileEdit[],
  signal: LoopSignal | null,
  visit: VisitCase,
): TraceEdit[] {
  const attempts = new Map(visit.attempts.map((attempt) => [attempt.turn, attempt]))

  return [...edits]
    .sort((left, right) => left.turn - right.turn)
    .map((edit) => {
      const attempt = attempts.get(edit.turn)
      return {
        ...edit,
        shortHash: shortHash(edit.content),
        evidenceRole: evidenceRoleFor(edit, signal),
        intent: attempt?.intent ?? '',
        feedback: attempt?.feedback ?? null,
      }
    })
}

export function buildTraceResponse(fixture: FixtureName): TraceResponse {
  const visit = visitCaseFor(fixture)
  const sourceEdits = fixture === 'healthy' ? healthyEdits : loopingEdits
  const signal = detectLoop(sourceEdits)
  const edits = decorateEdits(sourceEdits, signal, visit)
  const recheckSignal = detectLoop(visit.recheck)

  return {
    fixture,
    caseId: fixture === 'looping' ? 'LUCID-001' : 'LUCID-002',
    patient: visit.patient,
    symptom: visit.symptom,
    edits,
    diagnosis: createDiagnosis(sourceEdits, signal),
    rootCause: visit.rootCause,
    treatment: visit.treatment,
    recheck: decorateEdits(visit.recheck, recheckSignal, {
      ...visit,
      attempts: visit.recheck.map((edit) => ({
        turn: edit.turn,
        intent: edit.intent,
        feedback: edit.feedback,
      })),
    }),
  }
}

export function buildTraceApiResult(value: string | null): TraceApiResult {
  const fixture = parseFixtureName(value)
  if (!fixture) {
    return {
      status: 400,
      body: {
        error: {
          code: 'INVALID_FIXTURE',
          message: 'Choose either the looping or healthy fixture.',
        },
      },
    }
  }

  return { status: 200, body: buildTraceResponse(fixture) }
}

function setBaseHeaders(response: ServerResponse): void {
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'")
  response.setHeader('X-Content-Type-Options', 'nosniff')
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
  })
  response.end(payload)
}

async function readJsonBody(request: IncomingMessage): Promise<
  | { ok: true; value: unknown }
  | { ok: false; status: 400 | 413 | 415; code: string; message: string }
> {
  const contentType = request.headers['content-type'] ?? ''
  if (!contentType.toLowerCase().startsWith('application/json')) {
    return {
      ok: false,
      status: 415,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'Send agent messages as application/json.',
    }
  }

  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.byteLength
    if (size > MAX_MESSAGE_BODY_BYTES) {
      return {
        ok: false,
        status: 413,
        code: 'MESSAGE_TOO_LARGE',
        message: 'Agent message request must be 32 KB or smaller.',
      }
    }
    chunks.push(buffer)
  }

  try {
    return { ok: true, value: JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  } catch {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_JSON',
      message: 'Agent message body must contain valid JSON.',
    }
  }
}

async function handleRoomRequest(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  roomStore: AgentRoomStore,
): Promise<void> {
  if (request.method === 'GET') {
    const rawCursor = url.searchParams.get('after') ?? '0'
    const after = Number(rawCursor)
    if (!Number.isInteger(after) || after < 0) {
      sendJson(response, 400, {
        error: {
          code: 'INVALID_CURSOR',
          message: 'after must be a non-negative message ID.',
        },
      })
      return
    }

    const messages = await roomStore.list(after)
    sendJson(response, 200, {
      messages,
      cursor: messages.at(-1)?.id ?? after,
    })
    return
  }

  if (request.method === 'POST') {
    const body = await readJsonBody(request)
    if (!body.ok) {
      sendJson(response, body.status, {
        error: { code: body.code, message: body.message },
      })
      return
    }

    const validation = validateAgentMessage(body.value)
    if (!validation.ok) {
      sendJson(response, 400, {
        error: { code: 'INVALID_MESSAGE', message: validation.message },
      })
      return
    }

    const message = await roomStore.post(validation.value)
    sendJson(response, 201, { message })
    return
  }

  response.setHeader('Allow', 'GET, POST')
  sendJson(response, 405, {
    error: {
      code: 'METHOD_NOT_ALLOWED',
      message: 'Agent room messages support GET and POST requests.',
    },
  })
}

function chartFromTrace(trace: TraceResponse) {
  return {
    caseId: trace.caseId,
    patient: 'Auth writer',
    status: trace.diagnosis.status,
    name: trace.diagnosis.name,
    summary: trace.diagnosis.summary,
    file: trace.diagnosis.file,
    evidence: trace.edits
      .filter((edit) => trace.diagnosis.evidenceTurns.includes(edit.turn) || trace.diagnosis.status === 'clear')
      .map((edit) => ({
        turn: edit.turn,
        file: edit.file,
        content: edit.content,
        shortHash: edit.shortHash,
      })),
  }
}

async function handleConsultRequest(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST')
    sendJson(response, 405, {
      error: {
        code: 'METHOD_NOT_ALLOWED',
        message: 'Diagnosis chat supports POST requests.',
      },
    })
    return
  }

  const body = await readJsonBody(request)
  if (!body.ok) {
    sendJson(response, body.status, {
      error: { code: body.code, message: body.message },
    })
    return
  }

  const question = readConsultQuestion(body.value)
  if (!question.ok) {
    sendJson(response, 400, {
      error: { code: 'INVALID_QUESTION', message: question.message },
    })
    return
  }

  const requestedFixture =
    typeof body.value === 'object' &&
    body.value !== null &&
    typeof (body.value as { fixture?: unknown }).fixture === 'string'
      ? (body.value as { fixture: string }).fixture
      : 'looping'
  const fixture = parseFixtureName(requestedFixture)
  if (!fixture) {
    sendJson(response, 400, {
      error: {
        code: 'INVALID_FIXTURE',
        message: 'Diagnosis chat can only use the looping or healthy visit.',
      },
    })
    return
  }

  const reply = await answerConsult(question.question, chartFromTrace(buildTraceResponse(fixture)))
  sendJson(response, 200, reply)
}

async function sendStaticFile(
  response: ServerResponse,
  route: string,
): Promise<boolean> {
  const asset = staticFiles.get(route)
  if (!asset) {
    return false
  }

  const contents = await readFile(asset.file)
  response.writeHead(200, {
    'Content-Type': asset.type,
    'Content-Length': contents.byteLength,
  })
  response.end(contents)
  return true
}

export async function handleWebRequest(
  request: IncomingMessage,
  response: ServerResponse,
  roomStore: AgentRoomStore = defaultRoomStore,
): Promise<void> {
  setBaseHeaders(response)
  const url = new URL(request.url ?? '/', 'http://localhost')

  try {
    if (url.pathname === '/api/room/messages') {
      await handleRoomRequest(request, response, url, roomStore)
      return
    }

    if (url.pathname === '/api/consult') {
      await handleConsultRequest(request, response)
      return
    }

    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET')
      sendJson(response, 405, {
        error: { code: 'METHOD_NOT_ALLOWED', message: 'This resource accepts GET requests only.' },
      })
      return
    }

    if (url.pathname === '/api/trace') {
      const result = buildTraceApiResult(url.searchParams.get('fixture'))
      sendJson(response, result.status, result.body)
      return
    }

    if (await sendStaticFile(response, url.pathname)) {
      return
    }

    sendJson(response, 404, {
      error: { code: 'NOT_FOUND', message: 'The requested Lucid resource was not found.' },
    })
  } catch (error) {
    console.error('Lucid web request failed:', error)
    sendJson(response, 500, {
      error: {
        code: 'SERVER_ERROR',
        message: 'The diagnostic record could not be loaded. Restart the server and try again.',
      },
    })
  }
}

export function createLucidServer(
  options: { roomStore?: AgentRoomStore } = {},
) {
  const roomStore = options.roomStore ?? defaultRoomStore
  return createServer((request, response) => {
    void handleWebRequest(request, response, roomStore)
  })
}

export function configuredPort(): number {
  const value = Number.parseInt(process.env.PORT ?? '3000', 10)
  if (!Number.isInteger(value) || value < 1 || value > 65_535) {
    throw new Error('PORT must be an integer between 1 and 65535.')
  }

  return value
}

export async function startLucidWebsite(
  options: { port?: number; host?: string } = {},
): Promise<{ url: string; port: number; server: Server }> {
  const requestedPort = options.port ?? configuredPort()
  const host = options.host ?? '127.0.0.1'
  const server = createLucidServer()

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => {
      server.off('listening', onListening)
      reject(error)
    }
    const onListening = () => {
      server.off('error', onError)
      resolve()
    }

    server.once('error', onError)
    server.listen(requestedPort, host, onListening)
  })

  const address = server.address()
  if (address === null || typeof address === 'string') {
    server.close()
    throw new Error('Lucid website did not bind a TCP port.')
  }

  return {
    url: `http://${host}:${address.port}`,
    port: address.port,
    server,
  }
}

function isDirectRun(): boolean {
  return process.argv[1] !== undefined &&
    import.meta.url === pathToFileURL(resolve(process.argv[1])).href
}

if (isDirectRun()) {
  await loadLocalEnv()
  const { url } = await startLucidWebsite()
  console.log(`Lucid clinical record: ${url}`)
}
