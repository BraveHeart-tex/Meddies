import type { ReactNode } from 'react'
import { SettingsHeading } from '@/components/layout/settings-heading'
import { Card } from '@/components/ui/card'
import { ItemGroup } from '@/components/ui/item'

/** One topic of the inset list: a sentence-case heading over a white group of rows. */
export function SettingsGroup({
  title,
  note,
  children,
}: {
  title: string
  note?: string
  children: ReactNode
}) {
  return (
    <section className="flex flex-col gap-2">
      <SettingsHeading>{title}</SettingsHeading>
      <Card className="gap-0 py-0">
        <ItemGroup className="gap-0">{children}</ItemGroup>
      </Card>
      {note && <p className="px-1 text-caption text-muted-foreground">{note}</p>}
    </section>
  )
}
