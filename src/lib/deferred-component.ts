import { createElement, useEffect, useSyncExternalStore, type ComponentType } from 'react'

/**
 * A component a screen needs only once the person opens something, kept off the screen's first
 * load (#660). `usePreload` in an always-mounted caller starts the load once the browser is idle
 * after that caller's render settles. `Deferred` takes the component's props and renders it once
 * loaded, nothing before; mounting it (an open drawer, including one a Reminder link opens on
 * load) starts the load at once. Once loaded, every later render has it synchronously, so a drawer
 * opened then shows it without waiting, and its arrival only adds it: nothing open is replaced.
 * A failed load is tried again by the next mount.
 */
export function deferredComponent<P extends object>(load: () => Promise<ComponentType<P>>) {
  let loaded: ComponentType<P> | undefined
  let pending: Promise<void> | undefined
  const listeners = new Set<() => void>()

  function start() {
    pending ??= load().then(
      (component) => {
        loaded = component
        for (const listener of listeners) listener()
      },
      () => {
        pending = undefined
      },
    )
  }
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  }
  const current = () => loaded
  const onServer = () => undefined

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

  function Deferred(props: P) {
    const component = useSyncExternalStore(subscribe, current, onServer)
    useEffect(() => {
      if (!loaded) start()
    }, [])
    // A module-level component, set once, so React keeps its state across renders.
    return component ? createElement(component, props) : null
  }

  return { usePreload, Deferred }
}
