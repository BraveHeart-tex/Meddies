import type { LabFrame } from '../frames'
import { bFrames } from './intake-b-frames'
import { sharedFrames } from './intake-shared-frames'

/** Approved designs waiting for their build ticket. */
export const approvedFrames: readonly LabFrame[] = [...bFrames, ...sharedFrames]
