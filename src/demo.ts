import { detectLoop } from './detect-loop.ts'
import { healthyEdits, loopingEdits } from './demo-fixture.ts'
import { printDemo } from './display.ts'

const useHealthyFixture = process.argv.includes('--healthy')
const edits = useHealthyFixture ? healthyEdits : loopingEdits

printDemo(edits, detectLoop(edits))
