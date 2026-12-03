import { forwardRef, useImperativeHandle, useRef } from 'react'

// Stands in for `@yudiel/react-qr-scanner`. Its Read barcode button reports `camera.codes`. Like
// the library, it reports a frame only when it holds a value new since scanning (re)started,
// unless `allowMultiple` is set.

type Code = { format: string; rawValue: string }
type Props = { onScan: (codes: Code[]) => void; paused?: boolean; allowMultiple?: boolean }

export const camera = { codes: [] as Code[] }
const stream = { getVideoTracks: () => [], getTracks: () => [] }

// Remounts when scanning resumes, which resets the values already reported.
function ReadButton({ onScan, allowMultiple }: Props) {
  const seen = useRef(new Set<string>())
  function read() {
    const codes = camera.codes
    const novel = codes.some((code) => !seen.current.has(code.rawValue))
    if (novel) seen.current = new Set(codes.map((code) => code.rawValue))
    if (novel || (allowMultiple && codes.length > 0)) onScan(codes)
  }
  return (
    <button type="button" onClick={read}>
      Read barcode
    </button>
  )
}

export const setZXingModuleOverrides = () => undefined

export const Scanner = forwardRef<unknown, Props>(function CameraStandIn(props, ref) {
  const { paused } = props
  useImperativeHandle(ref, () => ({
    getStream: () => (paused ? null : stream),
    getVideoElement: () => null,
  }))
  return paused ? <p>Frozen frame</p> : <ReadButton {...props} />
})
