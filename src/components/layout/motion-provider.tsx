'use client'

import { LazyMotion, MotionConfig } from 'motion/react'
import type { ReactNode } from 'react'

// Load Motion's animation features after hydration, off every screen's first-load JavaScript.
// `domMax` because the tab bar pill animates layout with a shared layoutId.
const loadFeatures = () => import('./motion-features').then((module) => module.default)

/**
 * Holds Motion's features for the whole app. It sits in the root layout, not in AppShell: each
 * page and loading fallback mounts its own shell, and a fresh LazyMotion has no features until its
 * import resolves, so the incoming pill would mount without layout animation and never slide.
 * `strict` makes a stray `motion.*` component throw; use `m.*` from `motion/react-m`.
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={loadFeatures} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  )
}
