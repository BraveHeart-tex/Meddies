import type { LabFrame } from '../frames'
import { doseReviewAFrames } from './dose-review-a-frames'

/** Approved designs waiting for their build ticket. */
export const approvedFrames: readonly LabFrame[] = [...doseReviewAFrames]
