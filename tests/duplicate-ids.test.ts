// @vitest-environment jsdom
import { afterEach, expect, test } from 'vitest'
import { duplicateIds, expectNoDuplicateIds } from './browser/actions'

// Stands in for a Playwright page: evaluate runs the function against this jsdom document.
const page = { evaluate: async <T>(fn: () => T) => fn() }

afterEach(() => {
  document.body.innerHTML = ''
})

test('a page whose streamed boundary rendered twice fails with each repeated id', async () => {
  // The #680 shape: a hidden second copy of History's day heading.
  document.body.innerHTML = `
    <h2 id="history-day">Today</h2>
    <div hidden><h2 id="history-day">Today</h2></div>
    <p id="history-date">5 Dec</p>`
  expect(duplicateIds()).toEqual([['history-day', 2]])
  await expect(expectNoDuplicateIds(page)).rejects.toThrow('#history-day (2)')
})

test('a page with unique ids passes', async () => {
  document.body.innerHTML = `<h2 id="history-day">Today</h2><p id="history-date">5 Dec</p>`
  await expect(expectNoDuplicateIds(page)).resolves.toBeUndefined()
})
