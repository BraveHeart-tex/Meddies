import type { LabFrame } from '../frames'
import { oneDoseDrawerAFrames } from './one-dose-drawer-a-frames'

/** Approved designs waiting for their build ticket. */
export const approvedFrames: readonly LabFrame[] = [...oneDoseDrawerAFrames]
