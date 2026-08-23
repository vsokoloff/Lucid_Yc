import { execFile } from 'node:child_process'
import { platform } from 'node:os'

import { detectLoop } from './detect-loop.ts'
import { healthyEdits, loopingEdits } from './demo-fixture.ts'
import { printDemo } from './display.ts'
import { configuredPort, startLucidWebsite } from './web-server.ts'

const useHealthyFixture = process.argv.includes('--healthy')
const fixture = useHealthyFixture ? 'healthy' : 'looping'
const edits = useHealthyFixture ? healthyEdits : loopingEdits

printDemo(edits, detectLoop(edits))

function openInBrowser(url: string): void {
  const command = platform() === 'darwin' ? 'open' : platform() === 'win32' ? 'cmd' : 'xdg-open'
  const args = platform() === 'win32' ? ['/c', 'start', '', url] : [url]

  execFile(command, args, (error) => {
    if (error) {
      console.error(`Open ${url} in a browser to view the clinical record.`)
    }
  })
}

function isAddressInUse(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'EADDRINUSE'
}

let url: string
try {
  ;({ url } = await startLucidWebsite())
  console.log()
  console.log(`Clinical record: ${url}/?fixture=${fixture}`)
  console.log('Press Ctrl+C to stop the website.')
} catch (error) {
  if (!isAddressInUse(error)) {
    throw error
  }

  url = `http://127.0.0.1:${configuredPort()}`
  console.log()
  console.log(`Clinical record already running: ${url}/?fixture=${fixture}`)
}

const demoUrl = `${url}/?fixture=${fixture}`
openInBrowser(demoUrl)
