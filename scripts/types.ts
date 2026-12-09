export interface RawSkaterSummary {
  playerId: number
  seasonId: number
  skaterFullName: string
  gamesPlayed: number
  goals: number
  assists: number
  points: number
  penaltyMinutes: number
  plusMinus: number
  teamAbbrevs: string | null
}

export interface RawSkaterBio {
  playerId: number
  nationalityCode: string
  currentTeamAbbrev: string | null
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

export interface PublishedMetadata {
  lastUpdated: string
  season: string
  snapshotId: string
  availableNationalities: string[]
}
