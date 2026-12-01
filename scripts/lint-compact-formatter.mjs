import { relative } from 'node:path'

export default function format(results) {
  return results
    .flatMap(({ filePath, messages }) => {
      const file = relative(process.cwd(), filePath).replaceAll('\r', '\\r').replaceAll('\n', '\\n')
      return messages.map(({ line, ruleId, message }) => {
        const singleLine = message.replace(/\s*[\r\n\u2028\u2029]\s*/g, ' ')
        return `${file}:${line ?? 0} ${ruleId ?? '-'} ${singleLine}`
      })
    })
    .join('\n')
}
