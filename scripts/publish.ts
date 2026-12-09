import { randomUUID } from 'node:crypto'
import { mkdir, rename, rm, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { validateNationalityCode, validateSeasonId } from './api-client.ts'
import { validateSkaterRows } from './normalize.ts'
import type { PublishedMetadata, SkaterRow } from './types.ts'

export interface PublishSnapshotOptions {
  outputDirectory: string
  seasonId: string
  skatersByNationality: ReadonlyMap<string, SkaterRow[]>
  now?: () => Date
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error
}

function validateMetadata(
  metadata: PublishedMetadata,
  expectedSeasonId: string,
  expectedNationalities: string[],
): void {
  validateSeasonId(metadata.season)
  if (metadata.season !== expectedSeasonId) {
    throw new Error('Metadata season does not match the requested season')
  }
  if (!Number.isFinite(Date.parse(metadata.lastUpdated))) {
    throw new Error('Metadata lastUpdated must be a valid ISO-8601 timestamp')
  }
  if (
    new Date(metadata.lastUpdated).toISOString() !== metadata.lastUpdated
  ) {
    throw new Error('Metadata lastUpdated must be in canonical UTC ISO format')
  }
  if (!/^[A-Za-z0-9-]+$/.test(metadata.snapshotId)) {
    throw new Error('Metadata snapshotId must be path-safe')
  }

  const expected = [...expectedNationalities].sort()
  const actual = [...metadata.availableNationalities]
  if (
    actual.length === 0
    || actual.length !== expected.length
    || new Set(actual).size !== actual.length
    || actual.some((code, index) => code !== expected[index])
  ) {
    throw new Error(
      'Metadata nationalities must exactly match the snapshot files',
    )
  }
  actual.forEach(validateNationalityCode)
}

function makeSnapshotId(date: Date): string {
  return `${date.toISOString().replace(/[-:.]/g, '')}-${randomUUID()}`
}

async function removeTemporaryFile(path: string): Promise<void> {
  try {
    await unlink(path)
  } catch (error) {
    if (!isNodeError(error) || error.code !== 'ENOENT') {
      throw error
    }
  }
}

export async function publishSnapshot(
  options: PublishSnapshotOptions,
): Promise<PublishedMetadata> {
  validateSeasonId(options.seasonId)
  const nationalities = [...options.skatersByNationality.keys()].sort()
  if (nationalities.length === 0) {
    throw new Error('Cannot publish a snapshot without nationalities')
  }

  for (const nationalityCode of nationalities) {
    validateNationalityCode(nationalityCode)
    validateSkaterRows(
      options.skatersByNationality.get(nationalityCode) ?? [],
      nationalityCode,
    )
  }

  const now = (options.now ?? (() => new Date()))()
  const metadata: PublishedMetadata = {
    lastUpdated: now.toISOString(),
    season: options.seasonId,
    snapshotId: makeSnapshotId(now),
    availableNationalities: nationalities,
  }
  validateMetadata(metadata, options.seasonId, nationalities)

  const snapshotRoot = join(options.outputDirectory, 'snapshots')
  const snapshotDirectory = join(snapshotRoot, metadata.snapshotId)
  const metadataPath = join(options.outputDirectory, 'metadata.json')
  const metadataTempPath = join(
    options.outputDirectory,
    `.metadata-${randomUUID()}.tmp`,
  )
  let snapshotCreated = false

  try {
    await mkdir(snapshotRoot, { recursive: true })
    await mkdir(snapshotDirectory)
    snapshotCreated = true

    for (const nationalityCode of nationalities) {
      const rows = options.skatersByNationality.get(nationalityCode)
      if (rows === undefined) {
        throw new Error(`Missing skater rows for ${nationalityCode}`)
      }

      await writeFile(
        join(snapshotDirectory, `${nationalityCode}-skaters.json`),
        `${JSON.stringify(rows, null, 2)}\n`,
        { encoding: 'utf8', flag: 'wx' },
      )
    }

    await writeFile(
      metadataTempPath,
      `${JSON.stringify(metadata, null, 2)}\n`,
      { encoding: 'utf8', flag: 'wx' },
    )
    await rename(metadataTempPath, metadataPath)
  } catch (error) {
    const cleanupErrors: unknown[] = []
    try {
      await removeTemporaryFile(metadataTempPath)
    } catch (cleanupError) {
      cleanupErrors.push(cleanupError)
    }
    if (snapshotCreated) {
      try {
        await rm(snapshotDirectory, { recursive: true, force: true })
      } catch (cleanupError) {
        cleanupErrors.push(cleanupError)
      }
    }

    if (cleanupErrors.length > 0) {
      throw new AggregateError(
        cleanupErrors,
        'Snapshot publication failed and temporary output cleanup was incomplete',
        { cause: error },
      )
    }
    throw error
  }

  return metadata
}
