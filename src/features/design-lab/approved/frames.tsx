import type { LabFrame } from '../frames'
import { takenRowsCFrames } from './taken-rows-c-frames'

/** Approved designs waiting for their build ticket. */
export const approvedFrames: readonly LabFrame[] = [...takenRowsCFrames]
