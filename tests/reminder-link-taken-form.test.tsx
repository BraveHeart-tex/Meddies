import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { Toaster } from '../src/components/ui/toast'
import { ReminderLinkProvider } from '../src/features/schedules/reminder-link-provider'
import { TodayPanel } from '../src/features/schedules/today-panel'
import {
  client,
  initialNow,
  medicine,
  scheduleFor,
  schedulesApi,
  setUpTodayClient,
} from './helpers/today-schedule'

// The Taken form's module resolves only once the test releases it, standing in for its chunk
// arriving after a Reminder link has opened its dose drawer on load (#660).
const takenFormChunk = vi.hoisted(() => {
  let release = () => {}
  const arrived = new Promise<void>((resolve) => (release = resolve))
  return { arrived, release }
})
vi.mock('../src/features/schedules/taken-form', async (importOriginal) => {
  await takenFormChunk.arrived
  return importOriginal()
})

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/',
}))

setUpTodayClient()
afterEach(() => window.history.replaceState(null, '', '/'))

const dueAt = '2026-11-14T06:00:00.000Z'
const occurrence = `${scheduleFor('09:00').id}:${dueAt}`
const takenForm = { name: `What you took: ${medicine.label}` }

function renderToday(reminder: string | null = null) {
  render(
    <QueryClientProvider client={client}>
      <Toaster>
        <ReminderLinkProvider link={{ occurrence: reminder }}>
          <TodayPanel initialNow={initialNow} />
        </ReminderLinkProvider>
      </Toaster>
    </QueryClientProvider>,
  )
  return userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync })
}

test('a Reminder link opens its dose drawer, which shows the Taken form once it arrives', async () => {
  schedulesApi(initialNow)
  window.history.replaceState(null, '', `/?occurrence=${encodeURIComponent(occurrence)}`)
  const user = renderToday(occurrence)
  const drawer = await screen.findByRole('dialog', { name: medicine.label })
  expect(within(drawer).queryByRole('group', { ...takenForm, hidden: true })).toBeNull()

  takenFormChunk.release()
  // Rendered in the open drawer, waiting only for the outcome.
  expect(await within(drawer).findByRole('group', { ...takenForm, hidden: true })).not.toBeVisible()
  await user.click(within(drawer).getByRole('button', { name: 'I took it' }))
  expect(within(drawer).getByRole('group', takenForm)).toBeVisible()
  expect(screen.getByRole('dialog', { name: medicine.label })).toBe(drawer)
})
