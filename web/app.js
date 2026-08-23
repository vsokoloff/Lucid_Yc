const stages = ['checkin', 'diagnose', 'evidence', 'folder', 'ask']
const stepButtons = [...document.querySelectorAll('[data-step]')]
const visitStatus = document.querySelector('#visit-status')
const errorNotice = document.querySelector('#error-notice')
const checkInButton = document.querySelector('#check-in-button')
const seeFileButton = document.querySelector('#see-file-button')
const fileChartButton = document.querySelector('#file-chart-button')
const askButton = document.querySelector('#ask-button')
const examStatus = document.querySelector('#exam-status')
const reviewState = document.querySelector('#review-state')
const diagnosisContent = document.querySelector('#diagnosis-content')
const traceList = document.querySelector('#trace-list')
const entryCount = document.querySelector('#entry-count')
const evidenceContent = document.querySelector('#evidence-content')
const folderList = document.querySelector('#folder-list')
const folderCount = document.querySelector('#folder-count')
const folderNotice = document.querySelector('#folder-notice')
const chatSummary = document.querySelector('#chat-diagnosis-summary')
const chatFacts = document.querySelector('#chat-context-facts')
const messageScroll = document.querySelector('#message-scroll')
const messageList = document.querySelector('#message-list')
const roomEmpty = document.querySelector('#room-empty')
const messageCount = document.querySelector('#message-count')
const consultForm = document.querySelector('#consult-form')
const consultText = document.querySelector('#consult-text')
const composerStatus = document.querySelector('#composer-status')

const FOLDER_KEY = 'lucid-medical-folder'
const PATIENT = 'Auth writer'

let currentStep = 'checkin'
let unlocked = new Set(['checkin'])
let currentTrace = null
let chatMessages = []

const createElement = (tag, className, text) => {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

const roleLabel = (role) => {
  if (role === 'first-seen') return 'Original state'
  if (role === 'repeated') return 'Repeated · critical'
  return 'Observed'
}

const visitLabel = {
  checkin: 'Waiting',
  diagnose: 'Examining',
  evidence: 'Medical file',
  folder: 'Filed',
  ask: 'Asking',
}

const showStage = (step) => {
  currentStep = step
  visitStatus.textContent = visitLabel[step]
  document.querySelectorAll('[data-stage]').forEach((stage) => {
    stage.hidden = stage.dataset.stage !== step
  })

  stepButtons.forEach((button) => {
    const name = button.dataset.step
    const isCurrent = name === step
    const isOpen = unlocked.has(name)
    button.classList.toggle('is-current', isCurrent)
    button.classList.toggle('is-done', isOpen && !isCurrent && stages.indexOf(name) < stages.indexOf(step))
    button.disabled = !isOpen
    if (isCurrent) button.setAttribute('aria-current', 'step')
    else button.removeAttribute('aria-current')
  })

  const url = new URL(window.location.href)
  url.searchParams.set('step', step)
  window.history.replaceState({}, '', url)
}

const unlock = (step) => {
  unlocked.add(step)
}

const createDetail = (label, value) => {
  const wrapper = document.createElement('div')
  wrapper.append(createElement('dt', '', label), createElement('dd', '', value))
  return wrapper
}

const renderDiagnosis = (trace) => {
  diagnosisContent.replaceChildren()
  const diagnosis = trace.diagnosis
  const isCritical = diagnosis.status === 'critical'
  const finding = createElement('section', `finding finding--${diagnosis.status}`)
  const status = createElement(
    'p',
    'finding-status',
    isCritical ? 'Critical finding' : 'No anomaly found',
  )
  status.prepend(createElement('span', 'status-symbol', isCritical ? '!' : '✓'))
  finding.append(
    status,
    createElement('h3', '', diagnosis.name),
    createElement('p', 'finding-summary', diagnosis.summary),
  )

  const details = createElement('dl', 'diagnosis-details')
  details.append(
    createDetail('Patient', PATIENT),
    createDetail('Affected file', diagnosis.file ?? 'auth.py'),
    createDetail(
      isCritical ? 'Repeated at' : 'Result',
      isCritical ? `Turn ${diagnosis.repeatedAtTurn}` : 'Clear',
    ),
  )
  diagnosisContent.append(finding, details)
}

const renderMedicalFile = (trace) => {
  const edits = trace.edits
  traceList.replaceChildren()
  entryCount.textContent = `${edits.length} recorded ${edits.length === 1 ? 'edit' : 'edits'}`

  edits.forEach((edit, index) => {
    const item = createElement('li', 'trace-entry')
    item.classList.add(`trace-entry--${edit.evidenceRole ?? 'observed'}`)
    if (trace.diagnosis.evidenceTurns.includes(edit.turn)) {
      item.classList.add('trace-entry--evidence-path')
    }
    item.style.setProperty('--entry-index', index)

    const turn = createElement('div', 'turn-index')
    turn.append(createElement('span', '', 'Turn'), createElement('strong', '', String(edit.turn).padStart(2, '0')))

    const note = createElement('article', 'trace-note')
    const noteHeader = createElement('header', 'trace-note__header')
    noteHeader.append(
      createElement('strong', 'file-name', edit.file),
      createElement('span', 'evidence-label', roleLabel(edit.evidenceRole)),
    )
    const hash = createElement('p', 'hash-line')
    hash.append(createElement('span', '', 'State hash'), createElement('code', '', edit.shortHash))
    note.append(noteHeader, createElement('code', 'edit-content', edit.content), hash)

    const marker = createElement('div', 'trace-marker')
    marker.setAttribute('aria-hidden', 'true')
    item.append(turn, marker, note)
    traceList.append(item)
  })

  evidenceContent.replaceChildren()
  if (trace.diagnosis.status !== 'critical') {
    evidenceContent.append(createElement('p', '', 'Every recorded state is unique. Nothing was repeated.'))
    return
  }

  const list = createElement('ol', 'evidence-chain')
  edits
    .filter((edit) => trace.diagnosis.evidenceTurns.includes(edit.turn))
    .forEach((edit) => {
      const item = createElement('li', 'evidence-entry')
      if (edit.evidenceRole) item.classList.add(`evidence-entry--${edit.evidenceRole}`)
      const heading = createElement('div', 'evidence-entry__heading')
      heading.append(createElement('span', '', `Turn ${edit.turn}`), createElement('code', '', edit.shortHash))
      item.append(heading, createElement('code', 'evidence-code', edit.content))
      list.append(item)
    })

  const hash = createElement('p', 'full-hash')
  hash.append(createElement('span', '', 'Matching SHA-256'), createElement('code', '', trace.diagnosis.hash))
  evidenceContent.append(list, hash)
}

const readFolder = () => {
  try {
    const stored = JSON.parse(localStorage.getItem(FOLDER_KEY) ?? '[]')
    return Array.isArray(stored) ? stored : []
  } catch {
    return []
  }
}

const writeFolder = (charts) => {
  localStorage.setItem(FOLDER_KEY, JSON.stringify(charts))
}

const renderFolder = () => {
  const charts = readFolder()
  folderCount.textContent = `${charts.length} ${charts.length === 1 ? 'chart' : 'charts'}`
  folderList.replaceChildren()

  if (charts.length === 0) {
    folderList.append(createElement('li', 'folder-empty', 'No charts have been filed yet.'))
    return
  }

  charts.forEach((chart) => {
    const item = createElement('li', 'folder-chart')
    item.append(
      createElement('strong', '', chart.diagnosis),
      createElement('span', '', `${chart.caseId} · ${chart.file}`),
      createElement('small', '', `Filed ${new Date(chart.filedAt).toLocaleString()}`),
    )
    folderList.append(item)
  })
}

const fileCurrentChart = () => {
  if (!currentTrace) return
  const chart = {
    caseId: currentTrace.caseId,
    patient: PATIENT,
    file: currentTrace.diagnosis.file ?? 'auth.py',
    diagnosis: currentTrace.diagnosis.name,
    summary: currentTrace.diagnosis.summary,
    filedAt: new Date().toISOString(),
  }
  const charts = readFolder().filter((entry) => entry.caseId !== chart.caseId)
  charts.unshift(chart)
  writeFolder(charts)
  renderFolder()
  folderNotice.querySelector('h2').textContent = `${PATIENT}’s chart is filed`
}

const renderChatContext = () => {
  if (!currentTrace) return
  const diagnosis = currentTrace.diagnosis
  chatSummary.textContent = diagnosis.summary
  chatFacts.replaceChildren()
  chatFacts.append(
    createDetail('Patient', PATIENT),
    createDetail('Diagnosis', diagnosis.name),
    createDetail('File', diagnosis.file ?? 'auth.py'),
    createDetail('Case', currentTrace.caseId),
  )
}

const agentInitials = (name) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')

const renderChat = () => {
  messageList.replaceChildren()
  roomEmpty.hidden = chatMessages.length > 0
  messageCount.textContent = `${chatMessages.length} ${chatMessages.length === 1 ? 'message' : 'messages'}`

  chatMessages.forEach((message) => {
    const item = createElement('li', `room-message room-message--${message.kind}`)
    const avatar = createElement('span', 'message-avatar', agentInitials(message.agent))
    const content = createElement('article', 'message-content')
    const header = createElement('header', 'message-header')
    header.append(createElement('strong', '', message.agent), createElement('span', 'message-kind', message.role))
    content.append(header, createElement('p', 'message-body', message.text))
    item.append(avatar, content)
    messageList.append(item)
  })

  messageScroll.scrollTop = messageScroll.scrollHeight
}

const diagnoseAgent = async () => {
  errorNotice.hidden = true
  examStatus.hidden = false
  seeFileButton.hidden = true
  reviewState.textContent = 'In progress'
  diagnosisContent.replaceChildren(createElement('p', 'visit-copy', 'Comparing hashed file states…'))

  try {
    const response = await fetch('/api/trace?fixture=looping')
    if (!response.ok) throw new Error(`Diagnosis failed with ${response.status}`)
    currentTrace = await response.json()
    renderDiagnosis(currentTrace)
    renderMedicalFile(currentTrace)
    renderChatContext()
    examStatus.hidden = true
    reviewState.textContent = 'Diagnosed'
    seeFileButton.hidden = false
    unlock('evidence')
  } catch (error) {
    console.error(error)
    errorNotice.hidden = false
    reviewState.textContent = 'Interrupted'
  }
}

checkInButton.addEventListener('click', async () => {
  checkInButton.disabled = true
  unlock('diagnose')
  showStage('diagnose')
  await diagnoseAgent()
  checkInButton.disabled = false
})

seeFileButton.addEventListener('click', () => {
  showStage('evidence')
})

fileChartButton.addEventListener('click', () => {
  fileCurrentChart()
  unlock('folder')
  unlock('ask')
  showStage('folder')
})

askButton.addEventListener('click', () => {
  showStage('ask')
  consultText.focus()
})

stepButtons.forEach((button) => {
  button.addEventListener('click', () => {
    if (!unlocked.has(button.dataset.step)) return
    showStage(button.dataset.step)
  })
})

consultForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  if (!currentTrace) return

  const question = consultText.value.trim()
  if (question === '') return

  const submitButton = consultForm.querySelector('button[type="submit"]')
  submitButton.disabled = true
  composerStatus.textContent = 'The care team is reading the medical file…'

  chatMessages.push({ agent: 'You', role: 'Question', kind: 'question', text: question })
  renderChat()
  consultText.value = ''

  try {
    const response = await fetch('/api/consult', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, fixture: currentTrace.fixture }),
    })
    const payload = await response.json()
    if (!response.ok) throw new Error(payload.error?.message ?? 'The agents could not answer.')

    chatMessages.push({
      agent: payload.agent ?? 'Lucid clinician',
      role: payload.source === 'openai' ? 'Clinician' : 'Chart nurse',
      kind: 'message',
      text: payload.reply,
    })
    renderChat()
    composerStatus.textContent =
      payload.source === 'openai'
        ? 'Answered from the filed chart with OpenAI.'
        : 'Answered from the filed medical file.'
  } catch (error) {
    console.error(error)
    composerStatus.textContent = error instanceof Error ? error.message : 'The agents could not answer.'
  } finally {
    submitButton.disabled = false
  }
})

renderFolder()
showStage('checkin')
