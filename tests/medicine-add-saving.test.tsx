import { medicineKeys, medicinesQuery } from '../src/features/medicines/queries'
import { readSessionDraft } from '../src/lib/session-drafts'
import { QueryObserver } from '@tanstack/react-query'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import type { Medicine } from '../src/features/medicines/contract'
import { server } from './helpers/msw-server'
import {
  client,
  openAdd,
  name,
  strength,
  button,
  type,
  fill,
  setUpAdd,
} from './helpers/medicine-add'

setUpAdd()

test('a rejected save keeps raw values and allows a fresh save', async () => {
  server.use(
    http.post('/api/medicines', () => HttpResponse.json({ error: 'validation' }, { status: 400 })),
  )
  const { user, onSaved } = openAdd()
  await fill(user)
  await user.click(button('Save medication'))
  expect(await screen.findByRole('alert')).toHaveTextContent("Test Medicine wasn't saved.")
  expect(name()).toHaveValue('Test Medicine')
  expect(strength()).toHaveValue(' 5 mg ')
  expect(type()).toHaveTextContent('Capsule')
  expect(button('Save medication')).toBeEnabled()
  expect(onSaved).not.toHaveBeenCalled()
})

test('an unconfirmed save retries the identical request once and locks while pending', async () => {
  const posted: Medicine[] = []
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  server.use(
    http.get('/api/medicines', () => HttpResponse.json({ medicines: [] })),
    http.post('/api/medicines', async ({ request }) => {
      const payload = (await request.json()) as Medicine
      posted.push(payload)
      if (posted.length === 1) return HttpResponse.error()
      await held
      return HttpResponse.json({ medicines: [payload] })
    }),
  )
  const { user, onSaved } = openAdd()
  await fill(user)
  await user.click(button('Save medication'))
  expect(await screen.findByRole('alert')).toHaveTextContent('That might not have saved.')
  expect(name()).toHaveValue('Test Medicine')
  expect(strength()).toHaveValue(' 5 mg ')
  expect(type()).toHaveTextContent('Capsule')
  const retry = button('Try saving medication again')
  expect(retry).toHaveAccessibleDescription(
    "That might not have saved. Check your connection, then retry. Retrying won't save it twice.",
  )
  // Two submissions in one turn exercise the synchronous guard before a pending render.
  act(() => {
    fireEvent.submit(retry.closest('form')!)
    fireEvent.submit(retry.closest('form')!)
  })
  await waitFor(() => expect(posted).toHaveLength(2))
  expect(button('Saving medication...')).toBeDisabled()
  expect(name()).toBeDisabled()
  expect(strength()).toBeDisabled()
  expect(type()).toBeDisabled()
  expect(onSaved).not.toHaveBeenCalled()
  expect(posted[1]).toEqual(posted[0])
  expect(posted[1]).toMatchObject({
    label: 'Test Medicine',
    strength: '5 mg',
    unit: 'capsule',
    id: expect.any(String),
  })
  release()
  await waitFor(() => expect(onSaved).toHaveBeenCalledExactlyOnceWith(posted[0]))
  expect(posted).toHaveLength(2)
})

test('a lost response reconciles before claiming failure', async () => {
  let saved: Medicine | undefined
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  let reads = 0
  let posts = 0
  server.use(
    http.post('/api/medicines', async ({ request }) => {
      posts++
      saved = (await request.json()) as Medicine
      return HttpResponse.error()
    }),
    http.get('/api/medicines', async () => {
      reads++
      await held
      return HttpResponse.json({ medicines: [saved] })
    }),
  )
  const { user, onSaved } = openAdd()
  await fill(user)
  await user.click(button('Save medication'))
  await waitFor(() => expect(reads).toBe(1))
  expect(button('Saving medication...')).toBeDisabled()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(onSaved).not.toHaveBeenCalled()
  release()
  await waitFor(() => expect(onSaved).toHaveBeenCalledExactlyOnceWith(saved))
  expect(screen.queryByText('That might not have saved.')).not.toBeInTheDocument()
  expect(posts).toBe(1)
  expect(reads).toBe(1)
})

test('a conflict locks the form and offers Medications', async () => {
  server.use(
    http.post('/api/medicines', () => HttpResponse.json({ error: 'conflict' }, { status: 409 })),
  )
  const { user, onSaved } = openAdd()
  await fill(user)
  await user.click(button('Save medication'))
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'A different version of this medication is already saved.',
  )
  expect(name()).toBeDisabled()
  expect(strength()).toBeDisabled()
  expect(type()).toBeDisabled()
  expect(screen.queryByRole('button', { name: /save medication/i })).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: "See what's saved" })).toHaveAttribute(
    'href',
    '/medications',
  )
  expect(onSaved).not.toHaveBeenCalled()
})

test('known offline waits for a connection, keeps values and queues nothing', async () => {
  let posts = 0
  server.use(
    http.post('/api/medicines', () => {
      posts++
      return HttpResponse.error()
    }),
  )
  const { user } = openAdd()
  await fill(user)
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  fireEvent(window, new Event('offline'))
  expect(button('Connect to save')).toBeDisabled()
  expect(screen.getByRole('alert')).toHaveTextContent("You're offline.")
  await user.clear(strength())
  await user.type(strength(), '10 mg')
  await user.click(button('Connect to save'))
  expect(posts).toBe(0)
  online.mockReturnValue(true)
  fireEvent(window, new Event('online'))
  expect(button('Save medication')).toBeEnabled()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(name()).toHaveValue('Test Medicine')
  expect(strength()).toHaveValue('10 mg')
  expect(type()).toHaveTextContent('Capsule')
  expect(posts).toBe(0)
})

test('the session draft survives leaving Add and clears explicitly and after confirmation', async () => {
  server.use(
    http.post('/api/medicines', async ({ request }) =>
      HttpResponse.json({ medicines: [await request.json()] }),
    ),
  )
  const note = 'Unsaved details restored.'
  let view = openAdd()
  expect(screen.queryByText(note)).not.toBeInTheDocument()
  await fill(view.user)
  view.unmount()
  view = openAdd()
  expect(name()).toHaveValue('Test Medicine')
  expect(strength()).toHaveValue(' 5 mg ')
  expect(type()).toHaveTextContent('Capsule')
  expect(screen.getByText(note)).toBeVisible()
  await view.user.click(button('Clear form'))
  expect(name()).toHaveValue('')
  expect(strength()).toHaveValue('')
  expect(type()).toHaveTextContent('Choose')
  expect(screen.queryByText(note)).not.toBeInTheDocument()
  view.unmount()
  view = openAdd()
  expect(name()).toHaveValue('')
  expect(screen.queryByText(note)).not.toBeInTheDocument()
  await fill(view.user)
  view.unmount()
  view = openAdd()
  expect(screen.getByText(note)).toBeVisible()
  await view.user.click(button('Save medication'))
  await waitFor(() => expect(view.onSaved).toHaveBeenCalledOnce())
  expect(name()).toHaveValue('')
  expect(strength()).toHaveValue('')
  expect(type()).toHaveTextContent('Choose')
  view.unmount()
  openAdd()
  expect(name()).toHaveValue('')
  expect(strength()).toHaveValue('')
  expect(type()).toHaveTextContent('Choose')
  expect(screen.queryByText(note)).not.toBeInTheDocument()
})

test('a mismatched POST confirmation remains unconfirmed', async () => {
  server.use(
    http.post('/api/medicines', async ({ request }) => {
      const payload = (await request.json()) as Medicine
      return HttpResponse.json({ medicines: [{ ...payload, label: 'Other Medicine' }] })
    }),
    http.get('/api/medicines', () => HttpResponse.json({ medicines: [] })),
  )
  const { user, onSaved } = openAdd()
  await fill(user)
  await user.click(button('Save medication'))
  expect(await screen.findByRole('alert')).toHaveTextContent('That might not have saved.')
  expect(onSaved).not.toHaveBeenCalled()
})

test('a reconciling read with a different Strength remains unconfirmed', async () => {
  let attempted: Medicine
  server.use(
    http.post('/api/medicines', async ({ request }) => {
      attempted = (await request.json()) as Medicine
      return HttpResponse.error()
    }),
    http.get('/api/medicines', () =>
      HttpResponse.json({ medicines: [{ ...attempted, strength: '10 mg' }] }),
    ),
  )
  const { user, onSaved } = openAdd()
  await fill(user)
  await user.click(button('Save medication'))
  expect(await screen.findByRole('alert')).toHaveTextContent('That might not have saved.')
  expect(onSaved).not.toHaveBeenCalled()
})

test('an exact reconciling read confirms a broken receipt and clears the draft before completion', async () => {
  let attempted: Medicine
  server.use(
    http.post('/api/medicines', async ({ request }) => {
      attempted = (await request.json()) as Medicine
      return HttpResponse.json({ medicines: [{}] })
    }),
    http.get('/api/medicines', () => HttpResponse.json({ medicines: [attempted] })),
  )
  const onSaved = vi.fn((saved: Medicine) => {
    expect(client.getQueryData(medicineKeys.list())).toEqual([saved])
    expect(readSessionDraft(client, 'medicine:add')).toBeUndefined()
  })
  const { user } = openAdd(onSaved)
  await fill(user)
  await user.click(button('Save medication'))
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce())
})

test('a failed background refresh cannot undo a confirmed save', async () => {
  server.use(
    http.post('/api/medicines', async ({ request }) =>
      HttpResponse.json({ medicines: [await request.json()] }),
    ),
    http.get('/api/medicines', () => new HttpResponse(null, { status: 503 })),
  )
  // Keep the list active so confirmation starts a real background refresh.
  const observer = new QueryObserver(client, { ...medicinesQuery(), enabled: false })
  const unsubscribe = observer.subscribe(() => {})
  const { user, onSaved } = openAdd()
  await fill(user)
  observer.setOptions({ ...medicinesQuery(), enabled: true })
  await user.click(button('Save medication'))
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce())
  await waitFor(() => expect(client.getQueryState(medicineKeys.list())?.status).toBe('error'))
  expect(client.getQueryData(medicineKeys.list())).toEqual([onSaved.mock.calls[0][0]])
  expect(readSessionDraft(client, 'medicine:add')).toBeUndefined()
  unsubscribe()
})
