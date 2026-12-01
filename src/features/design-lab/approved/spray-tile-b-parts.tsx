import { GlyphTile, type TypeTileSize } from '@/features/medicines/type-tile'
import { tileSizes } from './spray-tile-shared-parts'

// #546 Direction B (546·B1-B3, Spray plume): a pump bottle with a soft plume fanning left from its nozzle,
// toward the user. Two-tone style of #265: solid glyph color, soft tone at 45%, card-colored
// highlights, 24px grid, rounded joins.
const soft = { opacity: 0.45 }

export const tintNameB = 'Lilac'
const tile = 'bg-[#ebe4f7] text-[#8a74c9]'
const onAccentTile = 'bg-card text-[#8a74c9]'

const glyph = (
  // Mirrored so the plume points left, toward the user; centered by its outer bounds.
  <g transform="translate(24 0) scale(-1 1) translate(-0.9 0)">
    {/* Solid pump bottle, its plume in the soft tone. */}
    <path d="M13.6 5.6 20.6 2.7a.9.9 0 0 1 1.2.7 13 13 0 0 1 0 4.4.9.9 0 0 1-1.2.7z" style={soft} />
    <path d="M6.7 3.5h4.6a1.2 1.2 0 0 1 1.2 1.2v.3h1a.8.8 0 0 1 0 1.6h-1v.2a1.2 1.2 0 0 1-1.2 1.2H6.7a1.2 1.2 0 0 1-1.2-1.2V4.7a1.2 1.2 0 0 1 1.2-1.2z" />
    <rect x="7" y="8" width="4" height="2.4" rx="0.6" />
    <rect x="4" y="10.4" width="10" height="11.6" rx="2.6" />
    <path
      d="M11.4 13.6v5"
      className="stroke-card"
      strokeWidth="1.5"
      strokeLinecap="round"
      opacity="0.85"
    />
  </g>
)

/** The Spray tile at one TypeTile size. */
export function SprayTileB({
  size = 'sm',
  onAccent = false,
}: {
  size?: TypeTileSize
  onAccent?: boolean
}) {
  return <GlyphTile glyph={glyph} tint={onAccent ? onAccentTile : tile} size={size} />
}

/** The Spray tile at every TypeTile size, for the tile sheet. */
export function SprayTilesB({ onAccent = false }: { onAccent?: boolean }) {
  return tileSizes.map((size) => <SprayTileB key={size} size={size} onAccent={onAccent} />)
}
