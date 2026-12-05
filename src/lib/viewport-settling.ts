/**
 * On a cold Home Screen launch, iOS first lays the installed app out in a viewport as tall as the
 * whole screen, with no bottom safe-area inset, while the page already sits below the status bar.
 * Bottom-anchored elements then paint below the screen edge until iOS shrinks the viewport a
 * moment later; fixed elements follow one layout after `innerHeight` does, and no resize event
 * is guaranteed. With the status bar shown, a settled portrait viewport is always shorter than
 * the screen.
 *
 * The root layout inlines this function before the page paints, so it must stay self-contained.
 * It marks `<html data-viewport-settling>` and checks every frame until the viewport is shorter
 * than the screen and the layout's fixed `[data-viewport-edge]` ends at its bottom. The tab bar
 * stays hidden meanwhile. The mark always clears after `fallbackMs`, so it never hides for good.
 */
export function markViewportSettling(win: Window = window, fallbackMs = 3000) {
  if ((win.navigator as { standalone?: boolean }).standalone !== true) return
  const root = win.document.documentElement
  let started: number | undefined
  const settled = () => {
    const edge = win.document.querySelector('[data-viewport-edge]')
    return (
      edge !== null &&
      win.innerHeight < win.screen.height &&
      edge.getBoundingClientRect().bottom <= win.innerHeight
    )
  }
  // Frame timestamps time the fallback: this is launch layout, not scheduling time.
  const check = (frame?: number) => {
    if (frame !== undefined) started ??= frame
    const expired = frame !== undefined && frame - (started ?? frame) >= fallbackMs
    if (settled() || expired) delete root.dataset.viewportSettling
    else win.requestAnimationFrame(check)
  }
  root.dataset.viewportSettling = ''
  check()
}
