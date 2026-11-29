import { invoke } from '@tauri-apps/api/core'
import type { OpencodeSnapshotPlan } from '../adapters/opencode'
import type { FileDelta } from '../model'
import type { OpencodeRawSession } from './types'
import type { FileVersion, OpencodeSessionDelta, OpencodeVersion } from './types'

export interface SnapshotStepDelta {
  eventId: string
  files: FileDelta[]
}

export interface SnapshotDeltaBatch {
  steps: SnapshotStepDelta[]
  unavailable?: string | null
}

export interface TailChunk {
  text: string
  offset: number
  eof: boolean
}

/** Низкоуровневые операции чтения live-источника. `invoke` остаётся в главном потоке. */
export interface LiveTransport {
  probeFile(path: string): Promise<FileVersion>
  readTail(path: string, offset: number): Promise<TailChunk>
  opencodeVersion(sessionId: string): Promise<OpencodeVersion>
  opencodeSince(sessionId: string, since: OpencodeVersion): Promise<OpencodeSessionDelta>
  loadOpencode(sessionId: string): Promise<OpencodeRawSession>
  snapshotDeltas(plan: OpencodeSnapshotPlan): Promise<SnapshotDeltaBatch>
}

const DELTA_BUDGET_MS = 5_000

export const tauriLiveTransport: LiveTransport = {
  probeFile(path) {
    return invoke<FileVersion>('session_live_probe', { path })
  },

  readTail(path, offset) {
    return invoke<TailChunk>('session_live_read_tail', { path, offset })
  },

  opencodeVersion(sessionId) {
    return invoke<OpencodeVersion>('opencode_session_version', { sessionId })
  },

  async opencodeSince(sessionId, since) {
    return invoke<OpencodeSessionDelta>('opencode_load_session_since', { sessionId, since })
  },

  loadOpencode(sessionId) {
    return invoke<OpencodeRawSession>('opencode_load_session', { sessionId })
  },

  async snapshotDeltas(plan) {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), DELTA_BUDGET_MS)
    })

    try {
      const response = await Promise.race([
        invoke<SnapshotDeltaBatch>('opencode_snapshot_deltas', {
          projectId: plan.projectId,
          worktree: plan.worktree,
          steps: plan.steps.map((step) => ({
            eventId: step.eventId,
            worktree: step.worktree ?? plan.worktree,
            beforeTree: step.beforeTree,
            afterTree: step.afterTree,
          })),
        }),
        timeout,
      ])

      if (response === 'timeout') {
        return {
          steps: [],
          unavailable: `подготовка изменений заняла больше ${DELTA_BUDGET_MS} мс`,
        }
      }
      return response
    } catch (cause) {
      return {
        steps: [],
        unavailable: cause instanceof Error ? cause.message : String(cause),
      }
    } finally {
      clearTimeout(timer)
    }
  },
}