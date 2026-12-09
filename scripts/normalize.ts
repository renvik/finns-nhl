import { validateNationalityCode } from './api-client.ts'
import type { RawSkaterBio, RawSkaterSummary, SkaterRow } from './types.ts'

export function validateSkaterRows(
  rows: SkaterRow[],
  nationalityCode: string,
): void {
  validateNationalityCode(nationalityCode)
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error(`No skater rows to publish for ${nationalityCode}`)
  }

  const playerIds = new Set<number>()
  let previous: SkaterRow | undefined

  rows.forEach((row, index) => {
    const context = `skater row ${index + 1}`
    if (!Number.isInteger(row.playerId) || row.playerId <= 0) {
      throw new Error(`${context}.playerId must be a positive integer`)
    }
    if (playerIds.has(row.playerId)) {
      throw new Error(`Duplicate playerId ${row.playerId}`)
    }
    playerIds.add(row.playerId)

    if (row.nationalityCode !== nationalityCode) {
      throw new Error(`${context}.nationalityCode does not match the file`)
    }
    if (!Number.isInteger(row.rank) || row.rank <= 0) {
      throw new Error(`${context}.rank must be a positive integer`)
    }
    if (typeof row.name !== 'string' || row.name.trim() === '') {
      throw new Error(`${context}.name must be a non-empty string`)
    }
    if (!/^[A-Z]{2,3}$/.test(row.team)) {
      throw new Error(`${context}.team must be a valid team code`)
    }
    for (const [field, value] of [
      ['gp', row.gp],
      ['g', row.g],
      ['a', row.a],
      ['pts', row.pts],
      ['pim', row.pim],
    ] as const) {
      if (!Number.isInteger(value) || value < 0) {
        throw new Error(`${context}.${field} must be a non-negative integer`)
      }
    }
    if (!Number.isInteger(row.plusMinus)) {
      throw new Error(`${context}.plusMinus must be an integer`)
    }
    if (row.pts !== row.g + row.a) {
      throw new Error(`${context}.pts must equal g + a`)
    }

    if (previous !== undefined) {
      if (previous.pts < row.pts) {
        throw new Error('Skater rows must be sorted by points descending')
      }
      if (
        previous.pts === row.pts
        && previous.playerId > row.playerId
      ) {
        throw new Error('Tied skater rows must be sorted by playerId ascending')
      }
    }

    const expectedRank = previous?.pts === row.pts
      ? previous.rank
      : index + 1
    if (row.rank !== expectedRank) {
      throw new Error(`${context}.rank does not match competition ranking`)
    }
    previous = row
  })
}

export function normalizeSkaters(
  summaries: RawSkaterSummary[],
  bios: RawSkaterBio[],
  nationalityCode: string,
): SkaterRow[] {
  validateNationalityCode(nationalityCode)
  const summariesById = new Map<number, RawSkaterSummary>()
  for (const summary of summaries) {
    if (summariesById.has(summary.playerId)) {
      throw new Error(`Duplicate summary playerId ${summary.playerId}`)
    }
    summariesById.set(summary.playerId, summary)
  }

  const biosById = new Map<number, RawSkaterBio>()
  for (const bio of bios) {
    if (biosById.has(bio.playerId)) {
      throw new Error(`Duplicate bio playerId ${bio.playerId}`)
    }
    biosById.set(bio.playerId, bio)
  }
  if (summariesById.size !== biosById.size) {
    throw new Error('Summary and bio result counts do not match')
  }
  for (const playerId of summariesById.keys()) {
    if (!biosById.has(playerId)) {
      throw new Error(`Missing bio row for playerId ${playerId}`)
    }
  }

  const rows = bios
    .filter((bio) => bio.nationalityCode === nationalityCode)
    .map((bio): SkaterRow => {
      const summary = summariesById.get(bio.playerId)
      if (summary === undefined) {
        throw new Error(
          `Missing summary row for playerId ${bio.playerId}`,
        )
      }
      if (summary.points !== summary.goals + summary.assists) {
        throw new Error(
          `Summary points do not equal goals plus assists for playerId ${bio.playerId}`,
        )
      }
      if (
        bio.currentTeamAbbrev === null
        || !/^[A-Z]{2,3}$/.test(bio.currentTeamAbbrev)
      ) {
        throw new Error(
          `Missing valid current team for playerId ${bio.playerId}`,
        )
      }

      return {
        playerId: bio.playerId,
        nationalityCode: bio.nationalityCode,
        rank: 0,
        name: summary.skaterFullName,
        team: bio.currentTeamAbbrev,
        gp: summary.gamesPlayed,
        g: summary.goals,
        a: summary.assists,
        pts: summary.points,
        pim: summary.penaltyMinutes,
        plusMinus: summary.plusMinus,
      }
    })
    .sort((left, right) => (
      right.pts - left.pts || left.playerId - right.playerId
    ))

  rows.forEach((row, index) => {
    row.rank = index > 0 && rows[index - 1].pts === row.pts
      ? rows[index - 1].rank
      : index + 1
  })
  validateSkaterRows(rows, nationalityCode)

  return rows
}
