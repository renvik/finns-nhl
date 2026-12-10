import { execFileSync } from 'node:child_process'
import { access, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const METADATA_PATH = 'public/data/metadata.json'

export async function stageSnapshot(repositoryRoot: string): Promise<void> {
  const git = (...args: string[]): string => execFileSync('git', args, {
    cwd: repositoryRoot,
    encoding: 'utf8',
  })

  if (git('diff', '--cached', '--name-only').trim() !== '') {
    throw new Error('Cannot stage a snapshot with existing staged changes')
  }

  const metadata: unknown = JSON.parse(
    await readFile(resolve(repositoryRoot, METADATA_PATH), 'utf8'),
  )
  if (typeof metadata !== 'object' || metadata === null || Array.isArray(metadata)) {
    throw new Error('Snapshot metadata must be an object')
  }
  if (
    !('snapshotId' in metadata)
    || typeof metadata.snapshotId !== 'string'
    || !/^[A-Za-z0-9-]+$/.test(metadata.snapshotId)
    || !('availableNationalities' in metadata)
    || !Array.isArray(metadata.availableNationalities)
    || metadata.availableNationalities.length === 0
    || metadata.availableNationalities.some(
      (code: unknown) => typeof code !== 'string' || !/^[A-Z]{3}$/.test(code),
    )
    || new Set(metadata.availableNationalities).size !== metadata.availableNationalities.length
  ) {
    throw new Error('Snapshot metadata has an invalid snapshot ID or nationalities')
  }

  const snapshotFiles = metadata.availableNationalities.map(
    (code: string) => `public/data/snapshots/${metadata.snapshotId}/${code}-skaters.json`,
  )
  for (const path of snapshotFiles) {
    await access(resolve(repositoryRoot, path))
  }

  git('add', '--', METADATA_PATH, ...snapshotFiles)
  const changes = git('diff', '--cached', '--name-status', '--no-renames')
    .trim()
    .split('\n')
    .map((line) => line.split('\t'))
  const expected = new Map([
    [METADATA_PATH, new Set(['A', 'M'])],
    ...snapshotFiles.map((path): [string, Set<string>] => [path, new Set(['A'])]),
  ])
  if (
    changes.length !== expected.size
    || changes.some(([status, path]) => !expected.get(path)?.has(status))
  ) {
    throw new Error('Staged changes do not contain exactly the new complete snapshot and metadata')
  }
}

if (
  process.argv[1] !== undefined
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  stageSnapshot(process.cwd()).catch((error: unknown) => {
    console.error(
      'Snapshot staging failed:',
      error instanceof Error ? error.message : error,
    )
    process.exitCode = 1
  })
}
