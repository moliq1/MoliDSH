import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const cases = [
  [
    "lesson-01/mini-bundle.mjs",
    "All 8 bundle checks passed."
  ],
  [
    "lesson-02/mini-model-bridge.mjs",
    "All 7 checks passed."
  ],
  [
    "lesson-02/mini-host-tools.mjs",
    "All 7 host tool checks passed."
  ],
  [
    "lesson-03/mini-tool-governance.mjs",
    "All 13 governance checks passed."
  ],
  [
    "lesson-04/mini-multi-agent.mjs",
    "All 15 multi-agent checks passed."
  ],
  [
    "lesson-05/mini-session-memory.mjs",
    "All 23 session checks passed."
  ],
  [
    "lesson-06/mini-always-on.mjs",
    "All 35 assistant checks passed."
  ]
]
for (const [file, marker] of cases) {
  const path = fileURLToPath(new URL(file, import.meta.url))
  const output = execFileSync(process.execPath, [path], {
    timeout: 30000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit']
  })
  if (!output.includes(marker)) throw Error(file + ' missing result: ' + marker)
  console.log(file, marker)
}
console.log('All 6 lessons passed.')
