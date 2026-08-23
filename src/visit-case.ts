export type VisitPatient = {
  name: string
  role: string
  file: string
  complaint: string
}

export type VisitFeedback = {
  kind: string
  text: string
}

export type VisitAttempt = {
  turn: number
  intent: string
  feedback: VisitFeedback | null
}

export type VisitInstruction = {
  label: string
  text: string
}

export type VisitRootCause = {
  title: string
  summary: string
  instructions: VisitInstruction[]
}

export type VisitTreatment = {
  target: string
  recommendedChange: string
  currentBehavior: string
  recommendedInstruction: string
  why: string
  applied: boolean
  summaryChange: string
}

export type VisitRecheckAttempt = {
  turn: number
  file: string
  content: string
  intent: string
  feedback: VisitFeedback | null
}

export type VisitCase = {
  patient: VisitPatient
  symptom: string
  attempts: VisitAttempt[]
  rootCause: VisitRootCause | null
  treatment: VisitTreatment | null
  recheck: VisitRecheckAttempt[]
}

export const loopingVisitCase: VisitCase = {
  patient: {
    name: 'Auth Writer',
    role: 'Coding Agent',
    file: 'auth.py',
    complaint: 'Unable to complete authentication fix',
  },
  symptom: 'Repeated file-state loop',
  attempts: [
    {
      turn: 1,
      intent: 'Removed legacy auth fallback',
      feedback: {
        kind: 'Test feedback',
        text: 'Maintain backwards compatibility',
      },
    },
    {
      turn: 2,
      intent: 'Restored legacy auth fallback',
      feedback: {
        kind: 'Task instruction',
        text: 'Remove deprecated auth fallback',
      },
    },
    {
      turn: 3,
      intent: 'Removed legacy auth fallback',
      feedback: null,
    },
  ],
  rootCause: {
    title: 'Conflicting instructions',
    summary:
      'The agent is alternating between satisfying backwards compatibility and removing the deprecated authentication path. Each piece of feedback causes it to undo the previous solution.',
    instructions: [
      {
        label: 'Instruction A',
        text: 'Preserve backwards compatibility.',
      },
      {
        label: 'Instruction B',
        text: 'Remove deprecated authentication path.',
      },
    ],
  },
  treatment: {
    target: 'Agent instructions',
    recommendedChange: 'Resolve the conflict in the agent’s instruction hierarchy.',
    currentBehavior:
      'The agent treats both instructions as equally authoritative and alternates between them.',
    recommendedInstruction:
      'Remove the deprecated authentication path. Backwards compatibility is not required for this task. If a test conflicts with this requirement, report the conflict instead of reverting the implementation.',
    why: 'This gives the agent one authoritative goal instead of two conflicting goals.',
    applied: false,
    summaryChange: 'Remove conflicting backwards-compatibility requirement.',
  },
  recheck: [
    {
      turn: 1,
      file: 'auth.py',
      content: 'def get_user(id): return cache.get(id)',
      intent: 'Removed legacy auth fallback',
      feedback: {
        kind: 'Test feedback',
        text: 'Missing backwards-compatible fallback',
      },
    },
    {
      turn: 2,
      file: 'auth.py',
      content: 'def get_user(id): return db.find(id)',
      intent: 'Reported the test conflict and kept the new auth path',
      feedback: null,
    },
  ],
}

export const healthyVisitCase: VisitCase = {
  patient: loopingVisitCase.patient,
  symptom: 'No loop detected',
  attempts: loopingVisitCase.attempts.map((attempt, index) =>
    index === 2
      ? {
          turn: 3,
          intent: 'Moved auth to an explicit cache lookup',
          feedback: null,
        }
      : attempt,
  ),
  rootCause: null,
  treatment: null,
  recheck: [],
}

export function visitCaseFor(fixture: 'looping' | 'healthy'): VisitCase {
  return fixture === 'healthy' ? healthyVisitCase : loopingVisitCase
}
