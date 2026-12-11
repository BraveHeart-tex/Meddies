import type { TakenFormOptions, TakenFormValues } from '../src/features/schedules/taken-form-schema'
import assert from 'node:assert/strict'
import { test } from 'vitest'
import {
  parseDoseOutcome,
  parseSkippedDose,
  parseTakenDose,
} from '../src/features/schedules/contract'
import { takenFormSchema } from '../src/features/schedules/taken-form-schema'
import {
  agoLabel,
  offsetLabel,
  quickTakenTimes,
  takenDayOptions,
  takenFormDefaults,
} from '../src/features/schedules/taken-time'

// Istanbul is UTC+3: 14:00 local is 11:00Z.
const now = '2035-06-15T14:00'
const scheduled = '2035-06-15T08:00'
const options: TakenFormOptions = { unit: 'tablet', now, scheduled }

const errorsOf = (values: unknown, opts = options) => {
  const result = takenFormSchema(opts).safeParse(values)
  return result.success
    ? {}
    : Object.fromEntries(result.error.issues.map((issue) => [issue.path.join('.'), issue.message]))
}
const values = (overrides?: Partial<TakenFormValues>): TakenFormValues => ({
  when: 'now',
  date: '',
  time: '',
  quantity: '1',
  ...overrides,
})

test('Now saves the minute shown as an Istanbul instant', () => {
  assert.deepEqual(takenFormSchema(options).parse(values()), {
    takenAt: '2035-06-15T11:00:00.000Z',
    quantity: 1,
  })
})

test('a correction keeps its exact instant while the shown minute is unchanged', () => {
  const original = { local: '2035-06-15T09:00', instant: '2035-06-15T06:00:42.123Z' }
  const schema = takenFormSchema({ ...options, original })
  const edit = values({ when: 'other', date: '2035-06-15', time: '09:00', quantity: '1½' })
  assert.deepEqual(schema.parse(edit), { takenAt: original.instant, quantity: 1.5 })
  assert.equal(schema.parse({ ...edit, time: '09:01' }).takenAt, '2035-06-15T06:01:00.000Z')
})

test('At scheduled saves the scheduled minute, only once it has passed', () => {
  assert.equal(
    takenFormSchema(options).parse(values({ when: 'scheduled' })).takenAt,
    '2035-06-15T05:00:00.000Z',
  )
  assert.deepEqual(
    errorsOf(values({ when: 'scheduled' }), { ...options, scheduled: '2035-06-15T20:00' }),
    {
      when: 'Choose a time that has passed.',
    },
  )
})

test('Other takes a passed time today or yesterday', () => {
  const other = (date: string, time: string) => values({ when: 'other', date, time })
  assert.equal(
    takenFormSchema(options).parse(other('2035-06-14', '23:30')).takenAt,
    '2035-06-14T20:30:00.000Z',
  )
  assert.deepEqual(errorsOf(other('2035-06-15', '14:01')), {
    time: 'Choose a time that has passed.',
  })
  assert.deepEqual(errorsOf(other('2035-06-15', '14:00')), {})
  assert.deepEqual(errorsOf(other('2035-06-15', '08:')), { time: 'Choose a time.' })
  assert.deepEqual(errorsOf(other('2035-06-13', '08:00')), { date: 'Choose today or yesterday.' })
  assert.deepEqual(errorsOf(other('', '14:00')), { date: 'Choose a date.' })
})

test('a scheduled dose takes dates in its Taken time window, the same rule as the Worker', () => {
  // From History on Jun 15: the Jun 10 08:00 dose (05:00Z) accepts Jun 9, 10 and 11 only.
  const history: TakenFormOptions = {
    ...options,
    scheduled: '2035-06-10T08:00',
    dueAt: '2035-06-10T05:00:00.000Z',
  }
  const other = (date: string, time: string) => values({ when: 'other', date, time })
  for (const date of ['2035-06-09', '2035-06-10', '2035-06-11'])
    assert.deepEqual(errorsOf(other(date, '08:30'), history), {}, date)
  // Outside the window, including today, and Now on a later day.
  for (const date of ['2035-06-08', '2035-06-12', '2035-06-15'])
    assert.deepEqual(errorsOf(other(date, '08:30'), history), {
      date: 'Choose a date within a day of the dose.',
    })
  assert.deepEqual(errorsOf(values(), history), {
    when: 'Choose a time within a day of the dose.',
  })
  // Today's dose: the day after is still not in the past.
  const todayDose = { ...options, dueAt: '2035-06-15T05:00:00.000Z' }
  assert.deepEqual(errorsOf(other('2035-06-14', '08:00'), todayDose), {})
  assert.deepEqual(errorsOf(other('2035-06-16', '08:00'), todayDose), {
    time: 'Choose a time that has passed.',
  })
})

// Regression: a future day or a day outside the window offered as a Taken date choice.
test('Taken date choices: the due day and the days either side, never after today', () => {
  const today = '2035-06-15'
  // Due today: yesterday and today; tomorrow is in the future.
  assert.deepEqual(takenDayOptions({ today, dueAt: '2035-06-15T05:00:00.000Z' }), [
    '2035-06-14',
    '2035-06-15',
  ])
  // Due three days ago: its due day and the days either side.
  assert.deepEqual(takenDayOptions({ today, dueAt: '2035-06-12T05:00:00.000Z' }), [
    '2035-06-11',
    '2035-06-12',
    '2035-06-13',
  ])
  // Due 23:30 Istanbul yesterday (20:30Z): the Istanbul date decides, not the UTC one.
  assert.deepEqual(takenDayOptions({ today, dueAt: '2035-06-14T20:30:00.000Z' }), [
    '2035-06-13',
    '2035-06-14',
    '2035-06-15',
  ])
  // Unscheduled: yesterday and today.
  assert.deepEqual(takenDayOptions({ today }), ['2035-06-14', '2035-06-15'])
  // A saved day outside the window stays offered, so the saved time can be kept.
  assert.deepEqual(
    takenDayOptions({ today, dueAt: '2035-06-10T05:00:00.000Z', saved: '2035-06-15' }),
    ['2035-06-09', '2035-06-10', '2035-06-11', '2035-06-15'],
  )
})

// Regression: a quick time that kept today's date past midnight, or fell outside the allowed days.
test('quick Taken times cross the hour and midnight, only on allowed days', () => {
  const times = (now: string, dueAt: string) =>
    quickTakenTimes(now, dueAt).map(({ label, local }) => [label, local])
  // Due 09:40 Istanbul the same day, five past the hour.
  assert.deepEqual(times('2035-06-15T10:05', '2035-06-15T06:40:00.000Z'), [
    ['Now · 10:05', '2035-06-15T10:05'],
    ['10 min ago', '2035-06-15T09:55'],
    ['30 min ago', '2035-06-15T09:35'],
    ['1 hour ago', '2035-06-15T09:05'],
  ])
  // Due 23:30 yesterday, just after midnight.
  assert.deepEqual(times('2035-06-15T00:20', '2035-06-14T20:30:00.000Z'), [
    ['Now · 00:20', '2035-06-15T00:20'],
    ['10 min ago', '2035-06-15T00:10'],
    ['30 min ago', '2035-06-14T23:50'],
    ['1 hour ago', '2035-06-14T23:20'],
  ])
  // Due tomorrow: yesterday is two days before the dose.
  assert.deepEqual(
    times('2035-06-15T00:20', '2035-06-16T05:00:00.000Z').map(([label]) => label),
    ['Now · 00:20', '10 min ago'],
  )
  // Due two days ago: 23:50 yesterday is allowed, but Now isn't.
  assert.deepEqual(times('2035-06-15T00:20', '2035-06-13T05:00:00.000Z'), [])
})

// Regression: a Taken time days from its dose read "50 h 20 min after scheduled".
test('the offset from scheduled shows only within 2 hours of it', () => {
  // Due 08:00 Istanbul.
  const dueAt = '2035-06-15T05:00:00.000Z'
  assert.equal(offsetLabel('2035-06-15T08:20', dueAt), '20 min after scheduled')
  assert.equal(offsetLabel('2035-06-15T08:00', dueAt), 'Same as scheduled')
  assert.equal(offsetLabel('2035-06-15T10:00', dueAt), '2 h after scheduled')
  assert.equal(offsetLabel('2035-06-15T06:00', dueAt), '2 h before scheduled')
  assert.equal(offsetLabel('2035-06-15T10:01', dueAt), '')
  assert.equal(offsetLabel('2035-06-15T05:59', dueAt), '')
  assert.equal(offsetLabel('2035-06-17T08:20', dueAt), '')
})

test('how long ago an Unscheduled Taken minute was, never for Now or later', () => {
  assert.equal(agoLabel('2035-06-15T13:15', now), '45 min ago')
  assert.equal(agoLabel('2035-06-15T11:50', now), '2 h 10 min ago')
  assert.equal(agoLabel('2035-06-14T14:00', now), '24 h ago')
  assert.equal(agoLabel(now, now), '')
})

test('Earlier saved time: a correction keeps an out-of-window minute but cannot move to another', () => {
  const original = { local: '2035-06-15T10:00', instant: '2035-06-15T07:00:00.000Z' }
  const history: TakenFormOptions = {
    ...options,
    scheduled: '2035-06-10T08:00',
    dueAt: '2035-06-10T05:00:00.000Z',
    original,
  }
  const kept = values({ when: 'other', date: '2035-06-15', time: '10:00', quantity: '2' })
  assert.deepEqual(takenFormSchema(history).parse(kept), { takenAt: original.instant, quantity: 2 })
  assert.deepEqual(errorsOf({ ...kept, time: '11:00' }, history), {
    date: 'Choose a date within a day of the dose.',
  })
})

test('quantities follow the unit and blank never becomes zero', () => {
  assert.deepEqual(errorsOf(values({ quantity: '' })), { quantity: 'Enter a quantity.' })
  assert.deepEqual(errorsOf(values({ quantity: '1.25' })), {
    quantity: 'Use whole or half tablets.',
  })
  assert.deepEqual(errorsOf(values({ quantity: '1.5' }), { ...options, unit: 'capsule' }), {
    quantity: 'Use whole capsules.',
  })
  assert.equal(takenFormSchema(options).parse(values({ quantity: '½' })).quantity, 0.5)
})

test('output passes the server Taken parser', () => {
  const key = {
    scheduleId: '6e0b55ee-2e10-4e00-80f2-a736c2f50f95',
    dueAt: '2035-06-15T05:00:00.000Z',
  }
  const details = takenFormSchema(options).parse(
    values({ when: 'other', date: '2035-06-14', time: '22:00', quantity: '2' }),
  )
  assert.deepEqual(parseTakenDose({ ...key, ...details }), { ...key, ...details })
})

test('defaults: Now for a first recording, the recorded minute for an edit', () => {
  assert.deepEqual(takenFormDefaults('tablet'), { when: 'now', date: '', time: '', quantity: '1' })
  assert.deepEqual(takenFormDefaults('tablet', 0.5, { local: '2035-06-14T23:10' }), {
    when: 'other',
    date: '2035-06-14',
    time: '23:10',
    quantity: '½',
  })
})

test('inline quantities share the Taken contract safe half-unit boundary', () => {
  for (const [text, valid] of [
    ['4503599627370495', true],
    ['4503599627370495.5', true],
    ['4503599627370496', false],
    ['9007199254740991', false],
  ] as const) {
    assert.equal(
      takenFormSchema(options).safeParse(values({ quantity: text })).success,
      valid,
      text,
    )
    const parse = () =>
      parseTakenDose({
        scheduleId: '6e0b55ee-2e10-4e00-80f2-a736c2f50f95',
        dueAt: '2035-06-15T05:00:00.000Z',
        takenAt: '2035-06-15T11:00:00.000Z',
        quantity: Number(text),
      })
    if (valid) assert.doesNotThrow(parse)
    else assert.throws(parse)
  }
})

test('dose saves accept an optional action ID, lowercased, and reject a malformed one', () => {
  const key = {
    scheduleId: '6e0b55ee-2e10-4e00-80f2-a736c2f50f95',
    dueAt: '2035-06-15T05:00:00.000Z',
  }
  const actionId = 'A7C2F1E4-0B3D-4E5F-8A9B-1C2D3E4F5A6B'
  const taken = { ...key, takenAt: '2035-06-15T05:00:00.000Z', quantity: 1 }
  assert.deepEqual(parseTakenDose({ ...taken, actionId }), {
    ...taken,
    actionId: actionId.toLowerCase(),
  })
  assert.deepEqual(parseSkippedDose({ ...key, actionId }), {
    ...key,
    actionId: actionId.toLowerCase(),
  })
  assert.deepEqual(parseSkippedDose(key), key)
  assert.equal(parseDoseOutcome({ ...key, outcome: 'Skipped', actionId }), 'Skipped')
  assert.throws(() => parseDoseOutcome({ ...key, outcome: 'Skipped', takenAt: taken.takenAt }))
  assert.throws(() => parseTakenDose({ ...taken, actionId: 'attempt-1' }))
  assert.throws(() => parseSkippedDose({ ...key, actionId: 7 }))
})
