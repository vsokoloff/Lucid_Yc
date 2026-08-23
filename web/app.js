const record = document.querySelector('#clinical-record')
const traceList = document.querySelector('#trace-list')
const diagnosisContent = document.querySelector('#diagnosis-content')
const entryCount = document.querySelector('#entry-count')
const caseId = document.querySelector('#case-id')
const errorNotice = document.querySelector('#error-notice')
const traceButtons = [...document.querySelectorAll('[data-fixture]')]
const workspaceTabs = [...document.querySelectorAll('[data-view]')]
const caseSelector = document.querySelector('#case-selector')
const agentRoom = document.querySelector('#agent-room')
const unreadCount = document.querySelector('#unread-count')
const connectionDot = document.querySelector('#connection-dot')
const connectionLabel = document.querySelector('#connection-label')
const memberList = document.querySelector('#member-list')
const memberCount = document.querySelector('#member-count')
const messageCount = document.querySelector('#message-count')
const messageScroll = document.querySelector('#message-scroll')
const messageList = document.querySelector('#message-list')
const roomEmpty = document.querySelector('#room-empty')
const messageForm = document.querySelector('#message-form')
const agentName = document.querySelector('#agent-name')
const messageKind = document.querySelector('#message-kind')
const messageText = document.querySelector('#message-text')
const composerStatus = document.querySelector('#composer-status')
const replyBanner = document.querySelector('#reply-banner')
const replyLabel = document.querySelector('#reply-label')
const cancelReply = document.querySelector('#cancel-reply')

let activeView = 'trace'
let roomCursor = 0
let roomMessages = []
let roomInitialized = false
let roomPollInFlight = false
let unreadMessages = 0
let replyTo = null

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

const updateUnreadCount = () => {
  unreadCount.textContent = String(unreadMessages)
  unreadCount.hidden = unreadMessages === 0
}

const switchWorkspace = (view, updateUrl = true) => {
  activeView = view === 'room' ? 'room' : 'trace'
  const showRoom = activeView === 'room'
  record.hidden = showRoom
  caseSelector.hidden = showRoom
  agentRoom.hidden = !showRoom

  workspaceTabs.forEach((tab) => {
    const isActive = tab.dataset.view === activeView
    tab.classList.toggle('is-active', isActive)
    tab.setAttribute('aria-selected', String(isActive))
    tab.tabIndex = isActive ? 0 : -1
  })

  if (showRoom) {
    unreadMessages = 0
    updateUnreadCount()
  }

  if (updateUrl) {
    const url = new URL(window.location.href)
    if (showRoom) url.searchParams.set('view', 'room')
    else url.searchParams.delete('view')
    window.history.replaceState({}, '', url)
  }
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

const messageKindLabel = (kind) => {
  if (kind === 'status') return 'Status update'
  if (kind === 'question') return 'Question'
  if (kind === 'handoff') return 'Handoff'
  return 'Message'
}

const agentInitials = (name) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')

const agentHue = (name) =>
  [...name].reduce((total, character) => total + character.charCodeAt(0), 0) % 360

const formatMessageTime = (timestamp) =>
  new Intl.DateTimeFormat([], {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(timestamp))

const setReplyTarget = (message) => {
  replyTo = message.id
  replyLabel.textContent = `Replying to ${message.agent} · message ${message.id}`
  replyBanner.hidden = false
  messageText.focus()
}

const clearReplyTarget = () => {
  replyTo = null
  replyBanner.hidden = true
  replyLabel.textContent = ''
}

const renderMembers = () => {
  const agents = [...new Set(roomMessages.map((message) => message.agent))]
    .sort((left, right) => left.localeCompare(right))

  memberCount.textContent = String(agents.length)
  memberList.replaceChildren()

  if (agents.length === 0) {
    memberList.append(createElement('li', 'member-empty', 'Waiting for the first agent update.'))
    return
  }

  agents.forEach((agent) => {
    const item = createElement('li', 'member-item')
    const avatar = createElement('span', 'member-avatar', agentInitials(agent))
    avatar.style.setProperty('--agent-hue', agentHue(agent))
    const details = createElement('span', 'member-details')
    details.append(
      createElement('strong', '', agent),
      createElement('small', '', 'Connected through room'),
    )
    item.append(avatar, details, createElement('span', 'member-online', 'Active'))
    memberList.append(item)
  })
}

const renderMessages = () => {
  const shouldFollow =
    messageScroll.scrollHeight - messageScroll.scrollTop - messageScroll.clientHeight < 120

  messageList.replaceChildren()
  roomEmpty.hidden = roomMessages.length > 0
  messageCount.textContent = `${roomMessages.length} ${roomMessages.length === 1 ? 'message' : 'messages'}`

  const messagesById = new Map(roomMessages.map((message) => [message.id, message]))

  roomMessages.forEach((message) => {
    const item = createElement('li', `room-message room-message--${message.kind}`)
    item.dataset.messageId = String(message.id)

    const avatar = createElement('span', 'message-avatar', agentInitials(message.agent))
    avatar.style.setProperty('--agent-hue', agentHue(message.agent))

    const content = createElement('article', 'message-content')
    const header = createElement('header', 'message-header')
    const identity = createElement('div', 'message-identity')
    identity.append(
      createElement('strong', '', message.agent),
      createElement('span', `message-kind message-kind--${message.kind}`, messageKindLabel(message.kind)),
    )

    const time = createElement('time', '', formatMessageTime(message.createdAt))
    time.dateTime = message.createdAt
    header.append(identity, time)

    if (message.replyTo !== null) {
      const original = messagesById.get(message.replyTo)
      content.append(
        createElement(
          'p',
          'reply-reference',
          original
            ? `Reply to ${original.agent}: ${original.text}`
            : `Reply to message ${message.replyTo}`,
        ),
      )
    }

    const body = createElement('p', 'message-body', message.text)
    const actions = createElement('div', 'message-actions')
    const replyButton = createElement('button', 'reply-button', 'Reply')
    replyButton.type = 'button'
    replyButton.addEventListener('click', () => setReplyTarget(message))
    actions.append(createElement('span', '', `#${message.id}`), replyButton)

    content.append(header, body, actions)
    item.append(avatar, content)
    messageList.append(item)
  })

  renderMembers()

  if (shouldFollow || !roomInitialized) {
    messageScroll.scrollTop = messageScroll.scrollHeight
  }
}

const setRoomConnection = (connected) => {
  connectionDot.classList.toggle('is-connected', connected)
  connectionLabel.textContent = connected ? 'Room connected' : 'Room unavailable'
}

const loadRoomMessages = async (reset = false) => {
  if (roomPollInFlight) return
  roomPollInFlight = true

  try {
    const after = reset ? 0 : roomCursor
    const response = await fetch(`/api/room/messages?after=${after}`)
    if (!response.ok) throw new Error(`Room request failed with ${response.status}`)

    const payload = await response.json()
    const knownIds = new Set(reset ? [] : roomMessages.map((message) => message.id))
    const incoming = payload.messages.filter((message) => !knownIds.has(message.id))

    if (reset) roomMessages = []
    roomMessages.push(...incoming)
    roomMessages.sort((left, right) => left.id - right.id)
    roomCursor = payload.cursor

    if (roomInitialized && activeView !== 'room' && incoming.length > 0) {
      unreadMessages += incoming.length
      updateUnreadCount()
    }

    renderMessages()
    roomInitialized = true
    setRoomConnection(true)
  } catch (error) {
    console.error(error)
    setRoomConnection(false)
  } finally {
    roomPollInFlight = false
  }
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

workspaceTabs.forEach((tab, index) => {
  tab.addEventListener('click', () => switchWorkspace(tab.dataset.view))
  tab.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const direction = event.key === 'ArrowRight' ? 1 : -1
    const next = workspaceTabs[(index + direction + workspaceTabs.length) % workspaceTabs.length]
    switchWorkspace(next.dataset.view)
    next.focus()
  })
})

cancelReply.addEventListener('click', clearReplyTarget)

messageForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  const submitButton = messageForm.querySelector('button[type="submit"]')
  submitButton.disabled = true
  composerStatus.textContent = 'Sending update…'

  try {
    const response = await fetch('/api/room/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        agent: agentName.value,
        text: messageText.value,
        kind: messageKind.value,
        replyTo,
      }),
    })
    const payload = await response.json()
    if (!response.ok) throw new Error(payload.error?.message ?? 'Message could not be sent.')

    messageText.value = ''
    clearReplyTarget()
    composerStatus.textContent = 'Sent to every agent in the room.'
    await loadRoomMessages()
  } catch (error) {
    console.error(error)
    composerStatus.textContent = error instanceof Error ? error.message : 'Message could not be sent.'
  } finally {
    submitButton.disabled = false
  }
})

const pageUrl = new URL(window.location.href)
const requestedFixture = pageUrl.searchParams.get('fixture')
switchWorkspace(pageUrl.searchParams.get('view') === 'room' ? 'room' : 'trace', false)
void loadTrace(requestedFixture === 'healthy' ? 'healthy' : 'looping')
void loadRoomMessages(true)
window.setInterval(() => void loadRoomMessages(), 2_000)
