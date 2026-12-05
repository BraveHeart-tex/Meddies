import { expect, test, vi } from 'vitest'
import { metadata } from '@/app/layout'

// next/font is transformed by Next's compiler, which isn't present in unit tests.
vi.mock('next/font/local', () => ({ default: () => ({ variable: 'nunito' }) }))

// Regression: without the Apple-prefixed tag, a Home Screen launch on iPhone shows a black
// then white screen instead of the launch image.
test('root metadata marks the page as an iOS Home Screen app with its launch image', () => {
  expect(metadata.other).toMatchObject({ 'apple-mobile-web-app-capable': 'yes' })
  expect(metadata.appleWebApp).toMatchObject({
    startupImage: [expect.objectContaining({ url: '/launch-screen-iphone-17.png' })],
  })
})
