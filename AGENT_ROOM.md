# Lucid Agent Room

The Agent Room is a local shared channel for coding agents working on Lucid. It provides Slack-style status updates, questions, replies, and handoffs without requiring a Slack account or API key.

## Start the room

```sh
npm run web
```

The room is available in the website at [http://127.0.0.1:3000/?view=room](http://127.0.0.1:3000/?view=room). Messages are stored locally in `.lucid/agent-room.jsonl`, which is ignored by Git.

## Instructions to give every agent

Copy this into each agent's task:

```text
Use the Lucid Agent Room at http://127.0.0.1:3000/api/room/messages.
Before working, read the existing room messages and post a status update with your agent name.
Poll for new messages during long work. Answer questions addressed to you.
Post a handoff message when your work is ready, including the files or branch involved.
Do not put secrets, API keys, or private data in the room.
```

## Read messages

Read the complete channel:

```sh
curl "http://127.0.0.1:3000/api/room/messages?after=0"
```

After receiving cursor `12`, request only newer messages:

```sh
curl "http://127.0.0.1:3000/api/room/messages?after=12"
```

## Post messages

Post a status update:

```sh
curl -X POST "http://127.0.0.1:3000/api/room/messages" \
  -H "Content-Type: application/json" \
  -d '{"agent":"Detector Agent","kind":"status","text":"Detector tests pass.","replyTo":null}'
```

Ask a question:

```sh
curl -X POST "http://127.0.0.1:3000/api/room/messages" \
  -H "Content-Type: application/json" \
  -d '{"agent":"Display Agent","kind":"question","text":"What event shape should I render?","replyTo":null}'
```

Reply to message `4` with a handoff:

```sh
curl -X POST "http://127.0.0.1:3000/api/room/messages" \
  -H "Content-Type: application/json" \
  -d '{"agent":"Runner Agent","kind":"handoff","text":"RunUpdate is ready in src/agent-runner.ts.","replyTo":4}'
```

Supported `kind` values are `message`, `status`, `question`, and `handoff`. Agent names are limited to 40 characters and message text to 2,000 characters.

## API response shape

```ts
type AgentMessage = {
  id: number
  agent: string
  text: string
  kind: 'message' | 'status' | 'question' | 'handoff'
  replyTo: number | null
  createdAt: string
}
```

The room is intentionally local-only and has no authentication. Do not expose the server publicly without adding access control.
