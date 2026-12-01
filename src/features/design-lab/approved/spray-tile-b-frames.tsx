import type { LabFrame } from '../frames'
import { SprayTileB, SprayTilesB, tintNameB } from './spray-tile-b-parts'
import { TypeMenuScreen } from './spray-tile-menu'
import { TileSheet } from './spray-tile-shared-parts'

/** #546: approved Direction B, Spray plume pointing left. */
export const sprayTileBFrames = [
  {
    slug: '546-b1',
    citation: '546·B1',
    title: 'Spray plume - Tiles on the card',
    render: () => <TileSheet spray={<SprayTilesB />} tintName={tintNameB} />,
  },
  {
    slug: '546-b2',
    citation: '546·B2',
    title: 'Spray plume - Tiles on the accent card',
    render: () => <TileSheet spray={<SprayTilesB onAccent />} tintName={tintNameB} onAccent />,
  },
  {
    slug: '546-b3',
    citation: '546·B3',
    title: 'Spray plume - Type menu',
    render: () => <TypeMenuScreen sprayTile={<SprayTileB />} />,
  },
] satisfies readonly LabFrame[]
