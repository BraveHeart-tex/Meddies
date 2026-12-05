import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import '@/global.css'
import localFont from 'next/font/local'
import { cn } from '@/lib/utils'
import { Toaster } from '@/components/ui/toast'
import { MotionProvider } from '@/components/layout/motion-provider'

const nunito = localFont({
  src: './fonts/nunito-variable.ttf',
  weight: '200 1000',
  variable: '--font-sans',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'Meddies',
  description: 'Your private medication routine.',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Meddies',
    startupImage: [
      {
        url: '/launch-screen-iphone-17.png',
        media:
          '(device-width: 402px) and (device-height: 874px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)',
      },
    ],
  },
  // Next renders `appleWebApp.capable` only as `mobile-web-app-capable`; iOS shows the
  // startup image on a Home Screen launch only with the Apple-prefixed tag.
  other: { 'apple-mobile-web-app-capable': 'yes' },
}

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover' as const,
  themeColor: '#fbf5ee',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={cn('font-sans', nunito.variable)}>
      <body>
        <MotionProvider>
          <Toaster>{children}</Toaster>
        </MotionProvider>
      </body>
    </html>
  )
}
