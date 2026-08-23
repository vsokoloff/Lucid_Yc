import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

export type ConsultSource = 'openai' | 'chart'

export type ConsultChart = {
  caseId: string
  patient: string
  status: 'critical' | 'clear'
  name: string
  summary: string
  file: string | null
  evidence: Array<{
    turn: number
    file: string
    content: string
    shortHash: string
  }>
}

export type ConsultReply = {
  agent: string
  reply: string
  source: ConsultSource
}

export type ConsultApiResult =
  | { status: 200; body: ConsultReply }
  | {
      status: 400 | 500
      body: {
        error: { code: 'INVALID_QUESTION' | 'CONSULT_FAILED'; message: string }
      }
    }

const QUESTION_LIMIT = 2_000
const OPENAI_URL = 'https://api.openai.com/v1/chat/completions'

export async function loadLocalEnv(filePath = resolve(process.cwd(), '.env')): Promise<void> {
  let contents: string
  try {
    contents = await readFile(filePath, 'utf8')
  } catch {
    return
  }

  for (const rawLine of contents.split('\n')) {
    const line = rawLine.trim()
    if (line === '' || line.startsWith('#') || !line.includes('=')) {
      continue
    }

    const separator = line.indexOf('=')
    const key = line.slice(0, separator).trim()
    const value = line.slice(separator + 1).trim().replace(/^['"]|['"]$/g, '')
    if (key !== '' && process.env[key] === undefined) {
      process.env[key] = value
    }
  }
}

export function chartReply(chart: ConsultChart, question: string): string {
  const evidence = chart.evidence
    .map((edit) => `turn ${edit.turn} ${edit.file} ${edit.shortHash}: ${edit.content}`)
    .join(' → ')

  if (chart.status === 'critical') {
    return [
      `${chart.patient}’s diagnosis is ${chart.name}.`,
      chart.summary,
      `The medical file shows ${evidence}.`,
      'This is a deterministic SHA-256 match, not an LLM guess.',
      `You asked: ${question.trim()}`,
    ].join(' ')
  }

  return [
    `${chart.patient}’s diagnosis is ${chart.name}.`,
    chart.summary,
    `The medical file contains ${chart.evidence.length} recorded states.`,
    `You asked: ${question.trim()}`,
  ].join(' ')
}

function consultSystemPrompt(chart: ConsultChart): string {
  return [
    'You are Lucid clinician in a diagnosis group chat.',
    `Answer only about this one filed visit for ${chart.patient}.`,
    'Lucid already made the diagnosis with SHA-256. Do not invent a different diagnosis.',
    'Keep answers short, concrete, and tied to the medical file.',
    `Filed chart:\n${JSON.stringify(chart, null, 2)}`,
  ].join('\n\n')
}

export async function askOpenAI(
  question: string,
  chart: ConsultChart,
  apiKey: string,
): Promise<string> {
  const response = await fetch(OPENAI_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL ?? 'gpt-4o-mini',
      temperature: 0.2,
      messages: [
        { role: 'system', content: consultSystemPrompt(chart) },
        { role: 'user', content: question },
      ],
    }),
  })

  const payload = (await response.json()) as {
    error?: { message?: string }
    choices?: Array<{ message?: { content?: string } }>
  }

  if (!response.ok) {
    throw new Error(payload.error?.message ?? 'OpenAI consult failed.')
  }

  const reply = payload.choices?.[0]?.message?.content?.trim()
  if (!reply) {
    throw new Error('OpenAI returned an empty consult reply.')
  }

  return reply
}

export async function answerConsult(
  question: string,
  chart: ConsultChart,
): Promise<ConsultReply> {
  const apiKey = process.env.OPENAI_API_KEY?.trim()

  if (apiKey) {
    try {
      return {
        agent: 'Lucid clinician',
        reply: await askOpenAI(question, chart, apiKey),
        source: 'openai',
      }
    } catch (error) {
      console.error('OpenAI consult fell back to the medical file:', error)
    }
  }

  return {
    agent: 'Lucid clinician',
    reply: chartReply(chart, question),
    source: 'chart',
  }
}

export function readConsultQuestion(body: unknown):
  | { ok: true; question: string }
  | { ok: false; message: string } {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { ok: false, message: 'Send a JSON object with a question about this diagnosis.' }
  }

  const question = (body as { question?: unknown }).question
  if (typeof question !== 'string' || question.trim() === '') {
    return { ok: false, message: 'Ask a question about Auth writer’s filed diagnosis.' }
  }

  if (question.trim().length > QUESTION_LIMIT) {
    return { ok: false, message: `Questions must be ${QUESTION_LIMIT} characters or fewer.` }
  }

  return { ok: true, question: question.trim() }
}
