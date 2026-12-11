import { createElement, useEffect, useSyncExternalStore, type ComponentType } from 'react'

/** A deferred component's load while it is not there yet: failed, and how to load it again. */
export type DeferredLoad = { failed: boolean; retry: () => void }

/**
 * A component a screen needs only once the person opens something, kept off the screen's first
 * load (#660). `usePreload` in an always-mounted caller starts the load once the browser is idle
 * after that caller's render settles. `Deferred` takes the component's props and renders it once
 * loaded, and `Fallback` before: pending, or failed with a retry (#716). Mounting it (an open
 * drawer, including one a Reminder link opens on load) starts the load at once, and a mounted one
 * loads again when the connection returns, since offline the chunk cannot load. Once loaded,
 * every later render has it synchronously, so a drawer opened then shows it without waiting, and
 * its arrival replaces only the fallback. `useLoaded` tells a caller whether it has arrived.
 */
export function deferredComponent<P extends object>(
  load: () => Promise<ComponentType<P>>,
  Fallback?: ComponentType<P & DeferredLoad>,
) {
  let loaded: ComponentType<P> | undefined
  let pending: Promise<void> | undefined
  let failed = false
  const listeners = new Set<() => void>()
  const notify = () => {
    for (const listener of listeners) listener()
  }

  function start() {
    if (loaded || pending) return
    pending = load().then(
      (component) => {
        loaded = component
        failed = false
        notify()
      },
      () => {
        pending = undefined
        failed = true
        notify()
      },
    )
    if (failed) {
      failed = false
      notify()
    }
  }
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  }
  const current = () => loaded ?? (failed ? 'failed' : 'pending')
  const onServer = () => 'pending' as const

  function usePreload() {
    useEffect(() => {
      if (loaded) return
      // Safari has no requestIdleCallback.
      if (typeof window.requestIdleCallback === 'function') {
        const idle = window.requestIdleCallback(start)
        return () => window.cancelIdleCallback(idle)
      }
      const timer = setTimeout(start, 1)
      return () => clearTimeout(timer)
    }, [])
  }

  function useLoaded() {
    return useSyncExternalStore(
      subscribe,
      () => loaded !== undefined,
      () => false,
    )
  }

  function Deferred(props: P) {
    const component = useSyncExternalStore(subscribe, current, onServer)
    useEffect(() => {
      if (loaded) return
      start()
      window.addEventListener('online', start)
      return () => window.removeEventListener('online', start)
    }, [])
    // A module-level component, set once, so React keeps its state across renders.
    if (typeof component !== 'string') return createElement(component, props)
    return Fallback
      ? createElement(Fallback, { ...props, failed: component === 'failed', retry: start })
      : null
  }

  return { usePreload, useLoaded, Deferred }
}
