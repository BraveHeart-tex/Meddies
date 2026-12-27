import type { LabFrame } from '../frames'
import { sharedFrames } from './intake-shared-frames'

/** Approved designs waiting for their build ticket. */
export const approvedFrames: readonly LabFrame[] = [...sharedFrames]
