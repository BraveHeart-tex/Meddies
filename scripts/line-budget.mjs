import { ESLint } from 'eslint'

const minLines = 380
const maxLines = 400
const eslint = new ESLint()
const counters = new Map()

for (const file of process.argv.slice(2)) {
  const config = await eslint.calculateConfigForFile(file)
  const [severity, options] = config?.rules?.['max-lines'] ?? []
  if (!severity) continue

  const rule = [severity, { ...options, max: minLines - 1 }]
  const key = JSON.stringify(rule)
  let counter = counters.get(key)
  if (!counter) {
    counter = new ESLint({
      globInputPaths: false,
      ruleFilter: ({ ruleId }) => ruleId === 'max-lines',
      overrideConfig: { rules: { 'max-lines': rule } },
    })
    counters.set(key, counter)
  }
  const [result] = await counter.lintFiles([file])
  const fatal = result.messages.find((message) => message.fatal)
  if (fatal) throw new Error(`${file}: ${fatal.message}`)

  // ESLint exposes the counted total in the max-lines diagnostic.
  const diagnostic = result.messages.find((message) => message.ruleId === 'max-lines')
  if (!diagnostic) continue
  const count = diagnostic.message.match(/^File has too many lines \((\d+)\)\./)?.[1]
  if (!count) throw new Error(`${file}: Unexpected max-lines diagnostic: ${diagnostic.message}`)
  if (Number(count) > maxLines) {
    console.log(`${file}: ${count} (${Number(count) - maxLines} over ${maxLines}-line limit)`)
    process.exitCode = 1
  } else if (Number(count) >= minLines) console.log(`${file}: ${count}`)
}
