import { Button } from '@/components/ui/button'
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from '@/components/ui/drawer'

/** Asks before leaving drops an entry (212·C7). Dismissing the question keeps editing. */
export function DiscardDrawer({
  open,
  title,
  description,
  onKeepEditing,
  onDiscard,
}: {
  open: boolean
  title: string
  description?: string
  onKeepEditing: () => void
  onDiscard: () => void
}) {
  return (
    <Drawer open={open} onOpenChange={(next) => !next && onKeepEditing()}>
      <DrawerContent>
        <div className="-mt-2 flex flex-col gap-3">
          <DrawerHeader className="text-center">
            <DrawerTitle className="text-heading">{title}</DrawerTitle>
          </DrawerHeader>
          {description && (
            <p className="text-center text-body-sm text-muted-foreground">{description}</p>
          )}
          <Button
            type="button"
            size="lg"
            variant="destructive"
            className="w-full"
            onClick={onDiscard}
          >
            Discard
          </Button>
          <Button
            type="button"
            size="lg"
            variant="outline"
            className="w-full"
            onClick={onKeepEditing}
          >
            Keep editing
          </Button>
        </div>
      </DrawerContent>
    </Drawer>
  )
}
