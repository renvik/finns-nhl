export interface PublishedMetadata {
  lastUpdated: string
  season: string
  snapshotId: string
  availableNationalities: string[]
}

export interface SkaterRow {
  playerId: number
  nationalityCode: string
  rank: number
  name: string
  team: string
  gp: number
  g: number
  a: number
  pts: number
  pim: number
  plusMinus: number
}

const NATIONALITY_CODE_PATTERN = /^[A-Z]{3}$/
const SNAPSHOT_ID_PATTERN = /^[A-Za-z0-9-]+$/
const TEAM_CODE_PATTERN = /^[A-Z]{2,3}$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseMetadata(value: unknown): PublishedMetadata {
  if (!isRecord(value)) {
    throw new Error('Published metadata must be an object')
  }

  const { lastUpdated, season, snapshotId, availableNationalities } = value
  if (
    typeof lastUpdated !== 'string'
    || !Number.isFinite(Date.parse(lastUpdated))
    || new Date(lastUpdated).toISOString() !== lastUpdated
  ) {
    throw new Error('Published metadata has an invalid lastUpdated timestamp')
  }

  if (typeof season !== 'string') {
    throw new Error('Published metadata has an invalid season')
  }
  const seasonMatch = /^(\d{4})(\d{4})$/.exec(season)
  if (
    seasonMatch === null
    || Number(seasonMatch[2]) !== Number(seasonMatch[1]) + 1
  ) {
    throw new Error('Published metadata has an invalid season')
  }
  if (typeof snapshotId !== 'string' || !SNAPSHOT_ID_PATTERN.test(snapshotId)) {
    throw new Error('Published metadata has an invalid snapshotId')
  }
  if (!Array.isArray(availableNationalities) || availableNationalities.length === 0) {
    throw new Error('Published metadata has invalid availableNationalities')
  }
  const nationalityCodes: string[] = []
  for (const code of availableNationalities) {
    if (typeof code !== 'string' || !NATIONALITY_CODE_PATTERN.test(code)) {
      throw new Error('Published metadata has invalid availableNationalities')
    }
    nationalityCodes.push(code)
  }
  if (new Set(nationalityCodes).size !== nationalityCodes.length) {
    throw new Error('Published metadata has invalid availableNationalities')
  }

  return {
    lastUpdated,
    season,
    snapshotId,
    availableNationalities: nationalityCodes,
  }
}

function requiredInteger(
  row: Record<string, unknown>,
  field: string,
  context: string,
): number {
  const value = row[field]
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new Error(`${context}.${field} must be an integer`)
  }
  return value
}

function parseSkaterRows(value: unknown, nationalityCode: string): SkaterRow[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error('Skater data must be a non-empty array')
  }

  const playerIds = new Set<number>()
  return value.map((item, index) => {
    const context = `Skater row ${index + 1}`
    if (!isRecord(item)) {
      throw new Error(`${context} must be an object`)
    }

    const playerId = requiredInteger(item, 'playerId', context)
    const rank = requiredInteger(item, 'rank', context)
    const gp = requiredInteger(item, 'gp', context)
    const g = requiredInteger(item, 'g', context)
    const a = requiredInteger(item, 'a', context)
    const pts = requiredInteger(item, 'pts', context)
    const pim = requiredInteger(item, 'pim', context)
    const plusMinus = requiredInteger(item, 'plusMinus', context)
    const rowNationality = item.nationalityCode
    const name = item.name
    const team = item.team

    if (playerId <= 0 || playerIds.has(playerId)) {
      throw new Error(`${context}.playerId must be positive and unique`)
    }
    playerIds.add(playerId)
    if (
      typeof rowNationality !== 'string'
      || rowNationality !== nationalityCode
    ) {
      throw new Error(`${context}.nationalityCode does not match the selected file`)
    }
    if (
      typeof name !== 'string'
      || name.trim() === ''
      || typeof team !== 'string'
      || !TEAM_CODE_PATTERN.test(team)
    ) {
      throw new Error(`${context} has an invalid name or team`)
    }
    if (
      rank <= 0
      || gp < 0
      || g < 0
      || a < 0
      || pts < 0
      || pim < 0
      || pts !== g + a
    ) {
      throw new Error(`${context} violates the skater data contract`)
    }

    return {
      playerId,
      nationalityCode: rowNationality,
      rank,
      name,
      team,
      gp,
      g,
      a,
      pts,
      pim,
      plusMinus,
    }
  })
}

function dataUrl(path: string): string {
  const baseUrl = import.meta.env.BASE_URL.endsWith('/')
    ? import.meta.env.BASE_URL
    : `${import.meta.env.BASE_URL}/`
  return `${baseUrl}data/${path}`
}

async function fetchJson(url: string, fetchImpl: typeof fetch): Promise<unknown> {
  const response = await fetchImpl(url, {
    headers: { accept: 'application/json' },
  })
  if (!response.ok) {
    throw new Error(`Request for ${url} failed with HTTP ${response.status}`)
  }

  try {
    return await response.json() as unknown
  } catch {
    throw new Error(`Request for ${url} returned invalid JSON`)
  }
}

export async function fetchPublishedMetadata(
  fetchImpl: typeof fetch = fetch,
): Promise<PublishedMetadata> {
  return parseMetadata(await fetchJson(dataUrl('metadata.json'), fetchImpl))
}

export async function fetchSkaterRows(
  metadata: PublishedMetadata,
  nationalityCode: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SkaterRow[]> {
  if (!metadata.availableNationalities.includes(nationalityCode)) {
    throw new Error(`Nationality ${nationalityCode} is not available`)
  }

  const file = `${nationalityCode}-skaters.json`
  const path = `snapshots/${metadata.snapshotId}/${file}`
  return parseSkaterRows(
    await fetchJson(dataUrl(path), fetchImpl),
    nationalityCode,
  )
}

export function getDefaultNationality(
  metadata: PublishedMetadata,
): string {
  if (metadata.availableNationalities.includes('FIN')) {
    return 'FIN'
  }
  if (metadata.availableNationalities.length === 1) {
    return metadata.availableNationalities[0]
  }
  throw new Error(
    'FIN is not available and no default nationality can be selected',
  )
}

export function formatSeason(season: string): string {
  const match = /^(\d{4})(\d{4})$/.exec(season)
  if (match === null || Number(match[2]) !== Number(match[1]) + 1) {
    throw new Error(`Invalid NHL season identifier: ${season}`)
  }
  return `${match[1]}–${match[2].slice(-2)} Regular Season`
}

export function formatLastUpdated(timestamp: string): string {
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
    timeZoneName: 'short',
  }).format(new Date(timestamp))
}
