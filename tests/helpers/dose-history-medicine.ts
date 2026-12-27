import type { Medicine } from '../../src/features/medicines/contract'

export const ibuprofen: Medicine = {
  id: '00000000-0000-4000-8000-000000000001',
  label: 'Ibuprofen',
  strength: '400 mg',
  unit: 'tablet',
  revision: 1,
  lastActionId: null,
  currentStrengthRevisionId: '00000000-0000-4000-8000-0000000000c1',
  strengthRevisions: [
    {
      id: '00000000-0000-4000-8000-0000000000c1',
      strength: '400 mg',
      effectiveAt: '2035-06-01T06:00:00.000Z',
      label: 'Ibuprofen',
      unit: 'tablet',
      previousValues: [],
    },
  ],
  everHadSchedule: true,
  everHadDose: true,
  latestTakenAt: null,
  archivedAt: null,
}
