import type { LabFrame } from '../frames'
import { upNextAFrames } from './up-next-a-frames'
import { upNextSharedFrames } from './up-next-shared-frames'

/** Approved designs waiting for their build ticket. */
export const approvedFrames: readonly LabFrame[] = [...upNextAFrames, ...upNextSharedFrames]
