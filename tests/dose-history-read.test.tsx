import { describe, expect, test } from 'vitest'
import type { DoseHistory } from '../src/features/dose-history/contract'
import { monthCovered } from '../src/features/dose-history/dose-history-calendar'

const page = (before: string | null): DoseHistory => ({
  medicineId: 'medicine',
  days: [],
  before,
  summary: null,
})

describe('Dose history month coverage', () => {
  // Regression: one page, or a cursor still inside the month, claims unvisited dates empty.
  test.each([
    { cursors: [], covered: false },
    { cursors: ['2026-11-20'], covered: false },
    { cursors: ['2026-11-20', '2026-11-02'], covered: false },
    { cursors: ['2026-11-20', '2026-11-02', '2026-11-01'], covered: true },
    { cursors: ['2026-11-20', '2026-10-30'], covered: true },
    { cursors: ['2026-11-20', null], covered: true },
  ])('follows $cursors until day one or exhaustion', ({ cursors, covered }) => {
    expect(monthCovered(cursors.map(page), '2026-11-01')).toBe(covered)
  })
})
