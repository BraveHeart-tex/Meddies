import type { LabFrame } from '../frames'
import { doseLoggingAFrames } from './dose-logging-a-frames'
import { doseLoggingSharedFrames } from './dose-logging-shared-frames'

/** Approved designs waiting for their build ticket. */
export const approvedFrames: readonly LabFrame[] = [
  ...doseLoggingAFrames,
  ...doseLoggingSharedFrames,
]
