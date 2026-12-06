import { toast } from '@/components/ui/toast'
import { outcomeConfirmation } from './dose-confirmation'

/** Presentation only; session-owned saves publish records before asking for their receipt. */
export function showDoseReceipt(
  details: Parameters<typeof outcomeConfirmation>[0],
  superseded: boolean,
) {
  toast.add({
    title: superseded
      ? 'Your earlier save went through. This dose has changed since then.'
      : outcomeConfirmation(details),
    type: details.record.outcome === 'Taken' ? 'success' : 'skipped',
  })
}
