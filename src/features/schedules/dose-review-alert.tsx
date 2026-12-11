'use client'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { saveMessages } from '@/lib/save-messages'

export function DoseReviewAlert({
  error,
  onReview,
  className,
}: {
  error: string
  onReview?: () => void
  className?: string
}) {
  return (
    <Alert className={className}>
      <AlertDescription className="flex flex-col items-start gap-2 text-foreground">
        <p>{error}</p>
        {onReview && (
          <Button type="button" variant="outline" onClick={onReview}>
            {saveMessages.checkWhatsSaved}
          </Button>
        )}
      </AlertDescription>
    </Alert>
  )
}
