const record = document.querySelector('#clinical-record')
const traceList = document.querySelector('#trace-list')
const diagnosisContent = document.querySelector('#diagnosis-content')
const entryCount = document.querySelector('#entry-count')
const caseId = document.querySelector('#case-id')
const errorNotice = document.querySelector('#error-notice')
const traceButtons = [...document.querySelectorAll('[data-fixture]')]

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

const renderActivity = (trace) => {
  const edits = trace.edits
  traceList.replaceChildren()
  entryCount.textContent = `${edits.length} recorded ${edits.length === 1 ? 'edit' : 'edits'}`

  edits.forEach((edit, index) => {
    const item = createElement('li', 'trace-entry')
    item.classList.add(`trace-entry--${edit.evidenceRole ?? 'observed'}`)
    if (
      edit.file === trace.diagnosis.file &&
      trace.diagnosis.evidenceTurns.includes(edit.turn)
    ) {
      item.classList.add('trace-entry--evidence-path')
    }
    item.style.setProperty('--entry-index', index)

    const turn = createElement('div', 'turn-index')
    turn.append(
      createElement('span', '', 'Turn'),
      createElement('strong', '', String(edit.turn).padStart(2, '0')),
    )

    const marker = createElement('div', 'trace-marker')
    marker.setAttribute('aria-hidden', 'true')

    const note = createElement('article', 'trace-note')
    const noteHeader = createElement('header', 'trace-note__header')
    noteHeader.append(
      createElement('strong', 'file-name', edit.file),
      createElement('span', 'evidence-label', roleLabel(edit.evidenceRole)),
    )

    const code = createElement('code', 'edit-content', edit.content)

    const hash = createElement('p', 'hash-line')
    hash.append(
      createElement('span', '', 'State hash'),
      createElement('code', '', edit.shortHash),
    )

    note.append(noteHeader, code, hash)
    item.append(turn, marker, note)
    traceList.append(item)
  })
}

const createDetail = (label, value) => {
  const wrapper = document.createElement('div')
  wrapper.append(createElement('dt', '', label), createElement('dd', '', value))
  return wrapper
}

const renderEvidence = (trace) => {
  const diagnosis = trace.diagnosis
  const section = createElement('section', 'evidence-section')
  section.append(
    createElement('p', 'section-label', 'Supporting evidence'),
    createElement('h3', '', 'Recorded state sequence'),
  )

  const list = createElement('ol', 'evidence-chain')
  const evidenceEdits = trace.edits.filter(
    (edit) =>
      edit.file === diagnosis.file && diagnosis.evidenceTurns.includes(edit.turn),
  )

  evidenceEdits.forEach((edit) => {
    const item = createElement('li', 'evidence-entry')
    if (edit.evidenceRole) item.classList.add(`evidence-entry--${edit.evidenceRole}`)

    const heading = createElement('div', 'evidence-entry__heading')
    heading.append(
      createElement('span', '', `Turn ${edit.turn}`),
      createElement('code', '', edit.shortHash),
    )
    item.append(heading, createElement('code', 'evidence-code', edit.content))
    list.append(item)
  })

  const hash = createElement('p', 'full-hash')
  hash.append(
    createElement('span', '', 'Matching SHA-256'),
    createElement('code', '', diagnosis.hash),
  )

  section.append(list, hash)
  return section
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
  if (isCritical) {
    details.append(
      createDetail('Affected file', diagnosis.file),
      createDetail('First recorded', `Turn ${diagnosis.firstSeenTurn}`),
      createDetail('Repeated at', `Turn ${diagnosis.repeatedAtTurn}`),
      createDetail('Match type', 'Exact content'),
    )
  } else {
    details.append(
      createDetail('Files reviewed', String(new Set(trace.edits.map((edit) => edit.file)).size)),
      createDetail('States reviewed', String(trace.edits.length)),
      createDetail('Repeated states', '0'),
      createDetail('Result', 'Clear'),
    )
  }

  diagnosisContent.append(finding, details)

  if (isCritical) {
    diagnosisContent.append(renderEvidence(trace))
  } else {
    const clearNote = createElement('section', 'clear-note')
    clearNote.append(
      createElement('p', 'section-label', 'Review note'),
      createElement('h3', '', 'All states are distinct'),
      createElement(
        'p',
        '',
        'The agent continued forward without returning this file to a state it had already tried.',
      ),
    )
    diagnosisContent.append(clearNote)
  }
}

const setActiveFixture = (fixture) => {
  traceButtons.forEach((button) => {
    const isActive = button.dataset.fixture === fixture
    button.classList.toggle('is-active', isActive)
    button.setAttribute('aria-pressed', String(isActive))
  })
}

const loadTrace = async (fixture) => {
  record.setAttribute('aria-busy', 'true')
  errorNotice.hidden = true
  setActiveFixture(fixture)

  try {
    const response = await fetch(`/api/trace?fixture=${encodeURIComponent(fixture)}`)
    if (!response.ok) throw new Error(`Trace request failed with ${response.status}`)

    const trace = await response.json()
    caseId.textContent = trace.caseId
    renderActivity(trace)
    renderDiagnosis(trace)

    const url = new URL(window.location.href)
    url.searchParams.set('fixture', fixture)
    window.history.replaceState({}, '', url)
  } catch (error) {
    console.error(error)
    errorNotice.hidden = false
  } finally {
    record.setAttribute('aria-busy', 'false')
  }
}

traceButtons.forEach((button) => {
  button.addEventListener('click', () => loadTrace(button.dataset.fixture))
})

const requestedFixture = new URL(window.location.href).searchParams.get('fixture')
void loadTrace(requestedFixture === 'healthy' ? 'healthy' : 'looping')
