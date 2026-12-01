import type { ReactNode } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { TypeTile, type TypeTileSize } from '@/features/medicines/type-tile'
import { medicineTypeOptions } from '@/lib/quantity-policy'
import { sprayOption } from './spray-tile-model'

// #546 lab parts: the tile sheet that shows the approved Spray tile beside the
// seven approved Type tiles (#265, #483) at every TypeTile size.
export const tileSizes: readonly TypeTileSize[] = ['sm', 'md', 'lg']

function SheetRow({
  label,
  note,
  children,
}: {
  label: string
  note?: string
  children: ReactNode
}) {
  return (
    <li className="flex min-h-15 items-center gap-3 not-first:border-t not-first:border-border">
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-base font-extrabold">{label}</span>
        {note && <span className="text-caption text-muted-foreground">{note}</span>}
      </div>
      <div className="flex shrink-0 items-center gap-3">{children}</div>
    </li>
  )
}

/** Spray first with its tint named, then every existing Type, on the card or the accent card. */
export function TileSheet({
  spray,
  tintName,
  onAccent = false,
}: {
  spray: ReactNode
  tintName: string
  onAccent?: boolean
}) {
  return (
    <main className="flex min-h-dvh flex-col gap-5 bg-background px-5 py-6">
      <h1 className="text-title font-extrabold">Type tiles</h1>
      <Card variant={onAccent ? 'accent' : 'default'}>
        <CardHeader>
          <CardTitle className="text-label leading-none tracking-eyebrow uppercase">
            <h2>{onAccent ? 'On the accent card' : 'On the card'}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col">
            <SheetRow label={sprayOption.label} note={`New · ${tintName}`}>
              {spray}
            </SheetRow>
            {medicineTypeOptions.map((type) => (
              <SheetRow key={type.value} label={type.label}>
                {tileSizes.map((size) => (
                  <TypeTile key={size} type={type.value} size={size} onAccent={onAccent} />
                ))}
              </SheetRow>
            ))}
          </ul>
        </CardContent>
      </Card>
    </main>
  )
}
