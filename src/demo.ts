import { detectLoop } from './detect-loop.js'
import { loopingEdits } from './demo-fixture.js'
import { printDemo } from './display.js'

const signal = detectLoop(loopingEdits)

printDemo(loopingEdits, signal)
