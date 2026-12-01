import { execFileSync } from 'node:child_process'

const config = {
  extends: ['@commitlint/config-conventional'],
  defaultIgnores: false,
  plugins: [
    {
      rules: {
        // GitHub issue (#123); legacy Linear IDs (FE-123) stay valid for reverts and history
        'issue-scope': ({ scope }) => {
          const valid = /^(#[1-9]\d*|FE-[1-9]\d*)$/.test(scope ?? '')

          return [valid, 'Commit scope must be a GitHub issue number (e.g. #123)']
        },
        'no-trailers': ({ raw }) => {
          const attribution = /\n[ \t]*(?:🤖[ \t]+)?Generated with[ \t]+\S/i.test(raw)
          const trailers = execFileSync('git', ['interpret-trailers', '--parse', '--no-divider'], {
            input: raw,
            encoding: 'utf8',
          })

          return [
            !attribution && trailers.length === 0,
            'Remove Git trailers and standalone attribution lines from the commit message',
          ]
        },
      },
    },
  ],
  rules: {
    'type-enum': [
      2,
      'always',
      [
        'feat',
        'fix',
        'docs',
        'chore',
        'style',
        'refactor',
        'ci',
        'test',
        'revert',
        'perf',
        'security',
      ],
    ],
    'scope-empty': [2, 'never'],
    'scope-case': [0],
    'issue-scope': [2, 'always'],
    'no-trailers': [2, 'always'],
  },
}

export default config
