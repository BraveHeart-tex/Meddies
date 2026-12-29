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
// arriving after Today has rendered (#660).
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

test('a dose drawer opened before the Taken form loads shows the form once it arrives', async () => {
  schedulesApi(initialNow)
  const user = renderToday()
  await user.click(
    await screen.findByRole('button', {
      name: /^Record dose for Morning Tablet scheduled at 09:00/,
    }),
  )
  const drawer = await screen.findByRole('dialog', { name: medicine.label })
  await user.click(within(drawer).getByRole('button', { name: 'I took it' }))
  // The drawer stays open on its question while the form's code is on its way.
  expect(within(drawer).queryByRole('group', { ...takenForm, hidden: true })).toBeNull()
  expect(drawer).toBeVisible()

  takenFormChunk.release()
  expect(await within(drawer).findByRole('group', takenForm)).toBeVisible()
  expect(screen.getByRole('dialog', { name: medicine.label })).toBe(drawer)
})
