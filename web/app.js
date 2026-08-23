const admitButton = document.querySelector('#admit-button')
const recheckButton = document.querySelector('#recheck-button')
const visitStatus = document.querySelector('#visit-status')
const errorNotice = document.querySelector('#error-notice')
const turnList = document.querySelector('#turn-list')
const hashChain = document.querySelector('#hash-chain')
const diagnoseBlock = document.querySelector('#diagnose-block')
const causeBlock = document.querySelector('#cause-block')
const treatBlock = document.querySelector('#treat-block')
const recheckList = document.querySelector('#recheck-list')
const recheckClear = document.querySelector('#recheck-clear')
const dischargeBlock = document.querySelector('#discharge-block')
const dischargeSummary = document.querySelector('#discharge-summary')

let visit = null

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
const wait = (ms) => (reducedMotion ? Promise.resolve() : new Promise((resolve) => setTimeout(resolve, ms)))

const el = (tag, className, text) => {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

const showStage = (id) => {
  document.querySelectorAll('.stage').forEach((stage) => {
    stage.hidden = stage.id !== id
  })
}

const setText = (id, value) => {
  document.querySelector(id).textContent = value ?? ''
}

const addFact = (list, label, value) => {
  const row = document.createElement('div')
  row.append(el('dt', '', label), el('dd', '', value))
  list.append(row)
}

const renderPatient = (patient) => {
  setText('#patient-name', patient.name)
  setText('#patient-role', patient.role)
  setText('#patient-file', patient.file)
  setText('#patient-complaint', patient.complaint)
}

const renderTurn = (list, edit) => {
  const repeated = edit.evidenceRole === 'repeated'
  const item = el('li', `turn${repeated ? ' turn--repeat' : ''}`)
  const top = el('div', 'turn-top')
  top.append(el('span', 'turn-num', `Turn ${edit.turn}`), el('code', 'turn-file', edit.file))
  item.append(top, el('p', 'turn-intent', edit.intent), el('code', 'turn-hash', edit.shortHash))

  if (repeated) {
    item.append(el('p', 'seen', 'State seen before'))
  }

  list.append(item)

  if (edit.feedback) {
    const feedback = el('li', 'feedback')
    feedback.append(
      el('span', 'feedback-kind', edit.feedback.kind),
      el('p', 'feedback-text', edit.feedback.text),
    )
    list.append(feedback)
  }
}

const renderChain = (edits) => {
  hashChain.replaceChildren()
  edits.forEach((edit, index) => {
    if (index > 0) hashChain.append(el('span', 'chain-arrow', '→'))
    const chip = el('span', 'hash-chip', edit.shortHash)
    chip.classList.add(
      edit.evidenceRole === 'first-seen' || edit.evidenceRole === 'repeated'
        ? 'hash-chip--repeat'
        : 'hash-chip--mid',
    )
    hashChain.append(chip)
  })
  hashChain.hidden = false
}

const playTurns = async (list, edits) => {
  list.replaceChildren()
  for (const edit of edits) {
    renderTurn(list, edit)
    await wait(480)
  }
}

const renderDiagnosis = (trace) => {
  const diagnosis = trace.diagnosis
  setText('#symptom', trace.symptom)
  setText(
    '#evidence',
    `${diagnosis.file} at Turn ${diagnosis.repeatedAtTurn} exactly matches Turn ${diagnosis.firstSeenTurn}.`,
  )
}

const renderRootCause = (cause) => {
  if (!cause) {
    causeBlock.hidden = true
    return
  }

  setText('#cause-title', cause.title)
  setText('#cause-summary', cause.summary)
  const list = document.querySelector('#cause-instructions')
  list.replaceChildren()
  cause.instructions.forEach((instruction) => {
    addFact(list, instruction.label, instruction.text)
  })
  causeBlock.hidden = false
}

const renderTreatment = (treatment) => {
  if (!treatment) {
    treatBlock.hidden = true
    return
  }

  setText(
    '#treat-applied',
    treatment.applied
      ? 'Lucid applied this modification.'
      : 'Recommended treatment. Lucid has not modified the agent.',
  )
  setText('#treat-target', treatment.target)
  setText('#treat-change', treatment.recommendedChange)
  setText('#treat-current', treatment.currentBehavior)
  setText('#treat-instruction', treatment.recommendedInstruction)
  setText('#treat-why', treatment.why)
  treatBlock.hidden = false
}

const renderDischarge = (trace) => {
  dischargeSummary.replaceChildren()
  addFact(dischargeSummary, 'Diagnosis', trace.symptom)
  addFact(dischargeSummary, 'Root cause', trace.rootCause?.title ?? 'Not reported')
  addFact(dischargeSummary, 'Treatment target', trace.treatment?.target ?? 'Not reported')
  addFact(
    dischargeSummary,
    'Recommended change',
    trace.treatment?.summaryChange ?? trace.treatment?.recommendedChange ?? 'Not reported',
  )
  addFact(dischargeSummary, 'Outcome', 'Passed recheck')
}

const loadVisit = async () => {
  const response = await fetch('/api/trace?fixture=looping')
  if (!response.ok) throw new Error(`Trace failed with ${response.status}`)
  return response.json()
}

const startVisit = async () => {
  admitButton.disabled = true
  errorNotice.hidden = true
  visitStatus.textContent = 'Observing'
  showStage('stage-exam')
  diagnoseBlock.hidden = true
  causeBlock.hidden = true
  treatBlock.hidden = true
  hashChain.hidden = true
  turnList.replaceChildren()

  try {
    visit = await loadVisit()
    renderPatient(visit.patient)
    await playTurns(turnList, visit.edits)
    renderChain(visit.edits)
    renderDiagnosis(visit)

    await wait(240)
    diagnoseBlock.hidden = false
    visitStatus.textContent = 'Loop detected'
    renderRootCause(visit.rootCause)

    await wait(200)
    renderTreatment(visit.treatment)
    visitStatus.textContent = 'Treatment ready'
    recheckButton.focus()
  } catch (error) {
    console.error(error)
    errorNotice.hidden = false
    visitStatus.textContent = 'Interrupted'
    showStage('stage-admit')
  } finally {
    admitButton.disabled = false
  }
}

const runRecheck = async () => {
  if (!visit?.recheck?.length) return

  recheckButton.disabled = true
  visitStatus.textContent = 'Rechecking'
  showStage('stage-outcome')
  recheckClear.hidden = true
  dischargeBlock.hidden = true
  recheckList.replaceChildren()

  await playTurns(recheckList, visit.recheck)
  recheckClear.hidden = false
  renderDischarge(visit)
  await wait(200)
  dischargeBlock.hidden = false
  visitStatus.textContent = 'Discharged'
  recheckButton.disabled = false
}

const boot = async () => {
  try {
    visit = await loadVisit()
    renderPatient(visit.patient)
  } catch (error) {
    console.error(error)
    errorNotice.hidden = false
  }
}

admitButton.addEventListener('click', () => {
  void startVisit()
})

recheckButton.addEventListener('click', () => {
  void runRecheck()
})

void boot()
