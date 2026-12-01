import type { LabFrame } from '../frames'
import { sprayTileBFrames } from './spray-tile-b-frames'

/** Approved designs waiting for their build ticket. */
export const approvedFrames: readonly LabFrame[] = [...sprayTileBFrames]
