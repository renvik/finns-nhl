import { useEffect, useState } from 'react'
import {
  fetchPublishedMetadata,
  fetchSkaterRows,
  getDefaultNationality,
} from './data/skaterData.ts'
import type { PublishedMetadata, SkaterRow } from './data/skaterData.ts'

type SkaterDataState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | {
    status: 'ready'
    metadata: PublishedMetadata
    nationalityCode: string
    rows: SkaterRow[]
  }

export function useSkaterData() {
  const [state, setState] = useState<SkaterDataState>({ status: 'loading' })
  const [requestedNationality, setRequestedNationality] = useState<string | null>(null)
  const [retryCount, setRetryCount] = useState(0)

  useEffect(() => {
    let active = true
    setState({ status: 'loading' })

    async function load(): Promise<void> {
      try {
        const metadata = await fetchPublishedMetadata()
        const nationalityCode = requestedNationality
          ?? getDefaultNationality(metadata)
        const rows = await fetchSkaterRows(metadata, nationalityCode)

        if (active) {
          setState({
            status: 'ready',
            metadata,
            nationalityCode,
            rows,
          })
        }
      } catch (error) {
        if (active) {
          setState({
            status: 'error',
            message: error instanceof Error
              ? error.message
              : 'An unexpected error occurred while loading skater data.',
          })
        }
      }
    }

    void load()
    return () => {
      active = false
    }
  }, [requestedNationality, retryCount])

  return {
    state,
    selectNationality: setRequestedNationality,
    retry: () => setRetryCount((count) => count + 1),
  }
}
