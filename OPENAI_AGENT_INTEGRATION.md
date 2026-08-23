# Lucid: OpenAI Agent Integration Plan

## Goal

Replace the hard-coded fixture with real edits made by an OpenAI coding agent while preserving Lucid's deterministic claim:

> Lucid records the complete file state after each successful agent write, then detects when one file returns to a previous state.

The OpenAI agent must never write directly to the filesystem. It requests tools; the backend validates and executes those tools. Lucid observes the file only after a successful write.

## Shared Runtime Flow

```text
Frontend prompt
  -> backend OpenAI Responses agent
  -> function call: write_file
  -> backend validates and writes a sandbox file
  -> observer reads the final file contents
  -> FileEdit -> detectLoop
  -> trace and LoopSignal -> frontend
```

Keep `FileEdit`, `LoopSignal`, and `detectLoop` as the core shared contract. Do not change `src/types.ts` without team agreement.

## Abhishek: Observer Bridge

Build a pure Lucid integration module, separate from OpenAI and the frontend.

1. Add an `agent-observer` module with an operation such as `recordSuccessfulWrite(filePath)`.
2. Only after the backend confirms the write succeeded, read the file's complete contents from disk.
3. Assign the next run-local turn number and create a `FileEdit`.
4. Append the edit to the run trace and call `detectLoop(allEdits)`.
5. Return an update containing the new edit, the complete trace, and `LoopSignal | null`.
6. Add tests confirming:
   - one successful write creates one `FileEdit`;
   - failed or rejected writes create no event;
   - real writes producing `A -> B -> A` return a loop signal.

Abhishek does **not** call OpenAI, access API keys, or render UI.

## Suhana: OpenAI Agent Runner

Build the server-side agent and safe file-tool executor.

1. Add the `openai` SDK and configure `OPENAI_API_KEY` only in the server environment.
2. Add `.env` to `.gitignore` and provide `.env.example` with an empty key placeholder. Never expose or commit a real key.
3. Add a backend endpoint or server process that accepts a user prompt and starts an OpenAI Responses API run.
4. Define only these custom tools for the first version:
   - `list_files`
   - `read_file`
   - `write_file`
5. Implement the tool loop:
   - inspect the response for function calls;
   - validate function arguments;
   - run the matching local tool;
   - send the tool result back as `function_call_output`;
   - repeat until the model makes no more tool calls.
6. Keep `write_file` safe:
   - allow only relative paths inside one dedicated demo workspace;
   - reject absolute paths and parent-directory traversal;
   - write the file first;
   - call Abhishek's observer only after success.
7. Send observer updates to the frontend as they occur.

Suhana's first end-to-end prompt should deliberately demonstrate the loop:

```text
Edit auth.py to implementation A, change it to implementation B,
then restore implementation A.
```

## Veronica: Frontend and Integration Contract

While designing the frontend, use mocked observer updates so the interface can progress without waiting for a live API key or agent run.

1. Agree with Abhishek on a small UI event shape. Keep the existing core types intact; a wrapper can look like:

   ```ts
   type RunUpdate =
     | { type: 'file_edit'; edit: FileEdit; trace: FileEdit[] }
     | { type: 'loop_detected'; signal: LoopSignal; trace: FileEdit[] }
     | { type: 'run_complete'; trace: FileEdit[]; signal: LoopSignal | null }
   ```

2. Build these explicit UI states:
   - idle: prompt input and a "Run agent" action;
   - running: activity indicator plus edits appearing in turn order;
   - loop found: clear issue card naming the file, original turn, repeated turn, and hash evidence;
   - healthy complete: explicit no-loop result;
   - error: safe, readable backend/API failure message.
3. Render each edit as a timeline row with turn, file, and short SHA-256 hash. Do not hash or detect loops in the frontend.
4. Use the current `loopingEdits`, `healthyEdits`, and known `LoopSignal` as static mock scenarios.
5. Implement one frontend adapter point for Suhana's backend updates (SSE, WebSocket, or polling). The initial choice can be a normal JSON response; do not block the UI design on streaming.
6. When the live backend is available, replace mock events with its `RunUpdate` stream and verify the timeline matches the backend trace exactly.

## Integration Checkpoint

Run one sandboxed agent task that performs `A -> B -> A` on `auth.py`.

Success means:

1. The backend records three successful writes.
2. The observer produces three `FileEdit` records with full final contents.
3. `detectLoop` fires at turn 3.
4. The frontend shows the three-event timeline and repeated-state evidence.
5. No API key or unrestricted filesystem write reaches the client.

## Scope Limits

- Keep all agent writes in a disposable demo workspace.
- Do not add automated fixes, rollback, user accounts, databases, or general shell execution.
- Do not use an LLM to decide whether a loop occurred; `detectLoop` remains deterministic.
