import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { fetchSkaterBios, fetchSkaterSummaries, validateNationalityCode, validateSeasonId } from './api-client.ts'
import { normalizeSkaters } from './normalize.ts'
import { publishSnapshot } from './publish.ts'
import type { ApiClientOptions } from './api-client.ts'
import type { PublishedMetadata, SkaterRow } from './types.ts'

const DEFAULT_SEASON_ID = '20262027'
const DEFAULT_NATIONALITY = 'FIN'
const OUTPUT_DIRECTORY = resolve('public', 'data')

export interface IngestionOptions {
  seasonId: string
  nationalityCodes: string[]
  outputDirectory: string
  apiOptions?: ApiClientOptions
  now?: () => Date
}

export interface CliOptions {
  seasonId: string
  nationalityCodes: string[]
  outputDirectory: string
}

const USAGE = 'Usage: npm run ingest -- [--season-id YYYYyyyy] [--nationality ISO3 ...]'

export function parseCliArguments(args: string[]): CliOptions | null {
  let seasonId = DEFAULT_SEASON_ID
  const nationalityCodes: string[] = []
  let nationalityWasProvided = false

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index]
    if (argument === '--help') {
      console.log(USAGE)
      return null
    }
    if (argument === '--season-id' || argument === '--nationality') {
      const value = args[index + 1]
      if (value === undefined || value.startsWith('--')) {
        throw new Error(`${argument} requires a value\n${USAGE}`)
      }
      index += 1

      if (argument === '--season-id') {
        seasonId = value
      } else {
        nationalityWasProvided = true
        nationalityCodes.push(value)
      }
      continue
    }

    throw new Error(`Unknown argument: ${argument}\n${USAGE}`)
  }

  if (!nationalityWasProvided) {
    nationalityCodes.push(DEFAULT_NATIONALITY)
  }

  validateSeasonId(seasonId)
  nationalityCodes.forEach(validateNationalityCode)
  if (new Set(nationalityCodes).size !== nationalityCodes.length) {
    throw new Error('Nationality codes must be unique')
  }

  return {
    seasonId,
    nationalityCodes,
    outputDirectory: OUTPUT_DIRECTORY,
  }
}

export async function runIngestion(
  options: IngestionOptions,
): Promise<PublishedMetadata> {
  validateSeasonId(options.seasonId)
  options.nationalityCodes.forEach(validateNationalityCode)
  if (
    options.nationalityCodes.length === 0
    || new Set(options.nationalityCodes).size !== options.nationalityCodes.length
  ) {
    throw new Error('Provide one or more unique nationality codes')
  }

  const skatersByNationality = new Map<string, SkaterRow[]>()
  for (const nationalityCode of options.nationalityCodes) {
    const [summaries, bios] = await Promise.all([
      fetchSkaterSummaries(
        options.seasonId,
        nationalityCode,
        options.apiOptions,
      ),
      fetchSkaterBios(
        options.seasonId,
        nationalityCode,
        options.apiOptions,
      ),
    ])
    skatersByNationality.set(
      nationalityCode,
      normalizeSkaters(summaries, bios, nationalityCode),
    )
  }

  return publishSnapshot({
    outputDirectory: options.outputDirectory,
    seasonId: options.seasonId,
    skatersByNationality,
    now: options.now,
  })
}

async function runFromCli(): Promise<void> {
  const options = parseCliArguments(process.argv.slice(2))
  if (options === null) {
    return
  }

  const metadata = await runIngestion(options)
  console.log(
    `Published ${metadata.availableNationalities.join(', ')} for ${metadata.season} as snapshot ${metadata.snapshotId}`,
  )
}

if (
  process.argv[1] !== undefined
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  runFromCli().catch((error: unknown) => {
    console.error(
      'NHL skater ingestion failed:',
      error instanceof Error ? error.message : error,
    )
    process.exitCode = 1
  })
}
