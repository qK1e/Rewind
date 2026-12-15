import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import { AboutDialog } from './components/AboutDialog'
import { ChatPanel } from './components/ChatPanel'
import { CodeViewer } from './components/CodeViewer'
import { CommentsDialog } from './components/CommentsDialog'
import { ExportSessionButton } from './components/ExportSessionButton'
import {
  FileHistoryControls,
  type ChangePosition,
  type FileViewMode,
} from './components/FileHistoryControls'
import { FileTree } from './components/FileTree'
import { ModelsDialog } from './components/ModelsDialog'
import { NotesDialog } from './components/NotesDialog'
import { SearchDialog } from './components/SearchDialog'
import { SessionPicker } from './components/SessionPicker'
import { ShareSessionButton } from './components/ShareSessionButton'
import { ShareViewerStatus } from './components/ShareViewerStatus'
import { TransportBar } from './components/TransportBar'
import type { NoteMarker } from './components/TransportBar'
import { UpdateBanner } from './components/UpdateBanner'
import { VersionButton } from './components/VersionButton'
import { WhatsNewDialog } from './components/WhatsNewDialog'
import {
  activeStepIndex,
  adjacentStepIndex,
  applyFsDelta,
  deltaFileForPath,
  deltaPaths,
  fileChangeIndices,
  filesAt,
  findChangeIndex,
  revealFraction,
  sessionChangeIndices,
  type Replay,
} from './core/engine/replay'
import {
  createWriteReveal,
  typedContent,
  writeRevealChunk,
  writeRevealContent,
} from './core/engine/typing'
import type { Comment, Note, NoteTarget, SessionMeta, SessionModelSwitch } from './core/model'
import {
  searchSession,
  type SearchHit,
  type SearchResults,
} from './core/search/sessionSearch'
import { isContentKnown, resolveDisplayPath } from './lib/codePanel'
import { buildUnifiedDiff, changedLineNumbers, unifiedDiffStats } from './lib/diff'
import { isAbortError, prepare } from './core/pipeline/client'
import type { PrepareRequest, PreparedSession } from './core/pipeline/protocol'
import {
  buildFocusTimeline,
  changeIndices,
  focusStartOf,
  nearestFocusIndex,
  timeAt,
  type FocusTimeline,
} from './lib/editsFocus'
import {
  createBigDemoRequest,
  createBigWriteDemoRequest,
  createClaudeDemoRequest,
  createCodexSessionRequest,
  createDemoRequest,
  createLegacyDemoRequest,
  createLiveSource,
  createOpencodeSessionRequest,
  createSessionRequest,
  createTextSessionRequest,
  detectSource,
  isTauriRuntime,
  listCodexSessions,
  listOpencodeSessions,
  pickSessionFile,
  readSessionText,
  sessionKeyId,
  sessionKeySource,
} from './core/sessionLoader'
import { detectSessionFormat } from './core/adapters/detect'
import {
  createLivePoller,
  browserVisibility,
  type LivePoller,
  type LiveStatus,
} from './core/live/liveController'
import { LiveSourceError, type LiveSessionSource, type LiveSourceDescriptor } from './core/live/types'
import { createLiveClient, type LiveClient } from './core/pipeline/liveClient'
import { usePlayer } from './hooks/usePlayer'
import { useDebouncedValue } from './hooks/useDebouncedValue'
import { useSessionSearch } from './hooks/useSessionSearch'
import { useFavorites } from './hooks/useFavorites'
import { useShortenToolPaths } from './hooks/useShortenToolPaths'
import { detectWorkspace } from './lib/toolPaths'
import { useAppUpdate } from './hooks/useAppUpdate'
import { useSharedSession } from './hooks/useSharedSession'
import { useSharedComments } from './hooks/useSharedComments'
import { useAppVersion } from './hooks/useAppVersion'
import { useWhatsNew } from './hooks/useWhatsNew'
import {
  MAX_NOTES_PER_SESSION,
  changeNotes,
  createNote,
  fileNoteCounts,
  mergeNotes,
  normalizeNoteText,
  stepNoteCounts,
} from './core/notes/notes'
import { readSessionNotes, writeSessionNotes } from './lib/notesStorage'
import {
  MAX_COMMENTS_PER_SHARE,
  changeComments,
  fileCommentCounts,
} from './core/comments/comments'
import { bundledChangelog } from './lib/changelog'
import { sessionKey, sessionModelLabel, sessionModelTitle, sessionSourceLabel } from './lib/sessionList'
import { buildModelSegments, modelTimeline } from './lib/modelSegments'
import { sessionMetricsLabel } from './lib/sessionMetrics'
import { STEP_END_EPSILON_MS } from './lib/timeline'

const TerminalPanel = lazy(() =>
  import('./components/TerminalPanel').then((module) => ({ default: module.TerminalPanel })),
)

const NO_CHANGED_LINES: number[] = []
const EMPTY_COMMENTS: Comment[] = []
const EMPTY_FOCUS_TIMELINE: FocusTimeline = { segments: [], totalMs: 0 }
const EMPTY_SEARCH_RESULTS: SearchResults = {
  hits: [],
  totalMatches: 0,
  totalHits: 0,
  truncated: false,
}
const CHANGELOG = bundledChangelog()
const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable="true"], .cm-editor'

function isEditableTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(EDITABLE_SELECTOR) !== null
}

function changePosition(indices: readonly number[], activeIndex: number): ChangePosition | null {
  const position = indices.indexOf(activeIndex)
  return position >= 0 ? { current: position + 1, total: indices.length } : null
}

function findLastBashIndex(replay: Replay | null, activeIndex: number): number {
  if (!replay) return -1
  for (let index = activeIndex; index >= 0; index -= 1) {
    const step = replay.steps[index]
    if (step.event.kind === 'tool' && step.event.tool.name === 'bash') return index
  }
  return -1
}

function formatShareExpiry(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function App({ shareId = null }: { shareId?: string | null }) {
  const player = usePlayer()
  const { index: searchIndex, building: searchIndexBuilding } = useSessionSearch(player.replay)
  const { loadSession } = player
  const shareMode = Boolean(shareId)
  const shared = useSharedSession(shareId ?? null)
  const sharedComments = useSharedComments(shareId ?? null)
  const comments =
    shareMode && sharedComments.state.kind === 'ready' ? sharedComments.state.comments : EMPTY_COMMENTS
  const commentsError =
    shareMode && sharedComments.state.kind === 'error' ? sharedComments.state.message : null
  const { favorites, toggleFavorite } = useFavorites(!shareMode)
  const { shortenPaths, toggleShortenPaths } = useShortenToolPaths(!shareMode)
  const appUpdate = useAppUpdate()
  const appVersion = useAppVersion()
  const whatsNew = useWhatsNew(appVersion, CHANGELOG, !shareMode)
  const isTauri = isTauriRuntime()
  const [aboutOpen, setAboutOpen] = useState(false)
  const [sessions, setSessions] = useState<SessionMeta[]>([])
  const [sessionsLoading, setSessionsLoading] = useState(isTauri)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dragActive, setDragActive] = useState(false)
  const [activeSessionKey, setActiveSessionKey] = useState<string | null>(null)
  const [selection, setSelection] = useState<{ path: string; autoPath: string | null } | null>(
    null,
  )
  const [viewMode, setViewMode] = useState<FileViewMode>('after')
  const [renderEpoch, setRenderEpoch] = useState(0)
  const [focusEdits, setFocusEdits] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchExact, setSearchExact] = useState(false)
  const [pendingFileSearch, setPendingFileSearch] = useState<{
    path: string
    stepIndex: number
  } | null>(null)
  const [notes, setNotes] = useState<Note[]>([])
  const [notesOpen, setNotesOpen] = useState(false)
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [modelsOpen, setModelsOpen] = useState(false)
  const [commentAuthor, setCommentAuthor] = useState('')
  const [notesStorageError, setNotesStorageError] = useState<string | null>(null)
  const notesRef = useRef<Note[]>([])
  const notesSessionRef = useRef<SessionMeta | null>(null)
  const debouncedSearchQuery = useDebouncedValue(searchQuery, 150)
  const demoRequested = useRef(false)
  const loadController = useRef<AbortController | null>(null)
  const loadingRef = useRef(false)
  const [liveStatus, setLiveStatus] = useState<LiveStatus>('off')
  const [liveMessage, setLiveMessage] = useState<string | null>(null)
  const [liveStopped, setLiveStopped] = useState(false)
  const [liveAvailable, setLiveAvailable] = useState(false)
  const liveOriginRef = useRef<LiveSourceDescriptor | null>(null)
  const liveSessionRef = useRef<{ poller: LivePoller; client: LiveClient } | null>(null)
  const liveTokenRef = useRef<symbol | null>(null)
  const applyLiveUpdateRef = useRef(player.applyLiveUpdate)

  useEffect(() => {
    applyLiveUpdateRef.current = player.applyLiveUpdate
  }, [player.applyLiveUpdate])

  const liveFollows = liveStatus !== 'off' && !liveStopped
  const setLiveMode = player.setLiveMode
  // В live-режиме плеер не останавливается на конце, а ждёт новые шаги.
  useEffect(() => {
    setLiveMode(liveFollows)
  }, [liveFollows, setLiveMode])

  const stopLive = useCallback(() => {
    liveTokenRef.current = null
    const current = liveSessionRef.current
    liveSessionRef.current = null
    if (current) {
      current.poller.dispose()
      current.client.close()
    }
    setLiveStatus('off')
    setLiveMessage(null)
    setLiveStopped(false)
  }, [])

  useEffect(() => () => stopLive(), [stopLive])

  const commitNotes = useCallback(
    (next: Note[]) => {
      notesRef.current = next
      setNotes(next)
      const session = notesSessionRef.current
      if (shareMode || !session) return
      const ok = writeSessionNotes(session, next)
      setNotesStorageError(
        ok
          ? null
          : 'Не удалось сохранить заметки локально. Сессия остаётся открытой.',
      )
    },
    [shareMode],
  )

  // Заметки из payload дополняются более свежими локальными записями.
  // В режиме ссылки локальное хранилище получателя не читается.
  const applySessionNotes = useCallback(
    (session: SessionMeta, fromPayload: readonly Note[] = []) => {
      notesSessionRef.current = session
      const next = mergeNotes(fromPayload, shareMode ? [] : readSessionNotes(session))
      notesRef.current = next
      setNotes(next)
      setNotesOpen(false)
      setNotesStorageError(null)
    },
    [shareMode],
  )

  const saveNote = useCallback(
    (target: NoteTarget, noteId: string | null, text: string) => {
      const normalized = normalizeNoteText(text)
      const current = notesRef.current
      if (!normalized) {
        if (noteId) commitNotes(current.filter((note) => note.id !== noteId))
        return
      }
      if (noteId) {
        const now = Date.now()
        commitNotes(
          current.map((note) =>
            note.id === noteId ? { ...note, text: normalized, updatedAt: now } : note,
          ),
        )
        return
      }
      if (current.length >= MAX_NOTES_PER_SESSION) return
      const note = createNote(target, normalized)
      if (note) commitNotes([...current, note])
    },
    [commitNotes],
  )

  const deleteNote = useCallback(
    (noteId: string) => {
      commitNotes(notesRef.current.filter((note) => note.id !== noteId))
    },
    [commitNotes],
  )

  const saveStepNote = useCallback(
    (eventId: string, noteId: string | null, text: string) => {
      saveNote({ kind: 'step', eventId }, noteId, text)
    },
    [saveNote],
  )

  const load = useCallback(
    async (
      request: () => PrepareRequest | Promise<PrepareRequest>,
      sessionKeyOverride: string | null = null,
      liveOrigin: LiveSourceDescriptor | null = null,
    ) => {
      loadController.current?.abort()
      stopLive()
      liveOriginRef.current = null
      setLiveAvailable(false)
      const controller = new AbortController()
      loadController.current = controller
      loadingRef.current = true
      setLoading(true)
      setError(null)
      try {
        const preparedRequest = await request()
        if (controller.signal.aborted) return
        const prepared = await prepare(preparedRequest, controller.signal)
        if (controller.signal.aborted) return
        loadSession(prepared)
        applySessionNotes(prepared.session, prepared.session.notes ?? [])
        setActiveSessionKey(sessionKeyOverride)
        liveOriginRef.current = liveOrigin
        setLiveAvailable(liveOrigin !== null)
        setRenderEpoch((epoch) => epoch + 1)
        setSelection(null)
        setViewMode('after')
        setFocusEdits(false)
        setSearchOpen(false)
        setSearchQuery('')
        setSearchExact(false)
        setPendingFileSearch(null)
      } catch (cause) {
        if (isAbortError(cause) || controller.signal.aborted) return
        setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        if (loadController.current === controller) {
          loadController.current = null
          loadingRef.current = false
          setLoading(false)
        }
      }
    },
    [loadSession, stopLive, applySessionNotes],
  )

  const appliedShareRef = useRef<PreparedSession | null>(null)
  const shareExpiresAt = shared.state.kind === 'ready' ? shared.state.expiresAt : null

  // Чтение списка сессий вынесено в переиспользуемый обработчик: его вызывают
  // и первичная загрузка, и кнопка обновления в окне выбора. Повторный запуск
  // блокируется, пока предыдущее чтение не завершилось.
  const sessionsLoadingRef = useRef(false)
  const refreshSessions = useCallback(async () => {
    if (sessionsLoadingRef.current) return
    sessionsLoadingRef.current = true
    setSessionsLoading(true)
    try {
      const [opencode, codex] = await Promise.allSettled([
        listOpencodeSessions(),
        listCodexSessions(),
      ])
      const merged: SessionMeta[] = []
      if (opencode.status === 'fulfilled') merged.push(...opencode.value)
      if (codex.status === 'fulfilled') merged.push(...codex.value)
      setSessions(merged)
      if (opencode.status === 'rejected') {
        const cause = opencode.reason
        setError(cause instanceof Error ? cause.message : String(cause))
      }
    } finally {
      sessionsLoadingRef.current = false
      setSessionsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!isTauri) return
    void refreshSessions()
  }, [isTauri, refreshSessions])

  useEffect(() => {
    if (shareId) return
    if (demoRequested.current) return
    const demo = new URLSearchParams(window.location.search).get('demo')
    if (demo === null) return
    demoRequested.current = true
    queueMicrotask(() => {
      void load(
        demo === 'claude'
          ? createClaudeDemoRequest
          : demo === 'legacy'
            ? createLegacyDemoRequest
            : demo === 'big'
              ? createBigDemoRequest
              : demo === 'big-write'
                ? createBigWriteDemoRequest
                : createDemoRequest,
      )
    })
  }, [load, shareId])

  const openFile = useCallback(async () => {
    const path = await pickSessionFile()
    if (!path) return
    const source = detectSource(path)
    const origin: LiveSourceDescriptor | null =
      source === 'codex'
        ? {
            source: 'codex',
            id: path,
            threadId: sessions.find((session) => session.id === path)?.threadId,
          }
        : source === 'claude'
          ? { source: 'claude', id: path }
          : null
    await load(() => createSessionRequest(path, source, sessions), null, origin)
  }, [load, sessions])

  // Перетаскивание в Tauri приходит с абсолютным путём: читаем его через Rust,
  // чтобы сохранить происхождение Codex, субагентов и live-источник.
  const openDroppedPath = useCallback(
    async (path: string) => {
      if (loadingRef.current) return
      try {
        const text = await readSessionText(path)
        if (loadingRef.current) return
        const source = detectSessionFormat(path, text)
        const origin: LiveSourceDescriptor | null =
          source === 'codex'
            ? {
                source: 'codex',
                id: path,
                threadId: sessions.find((session) => session.id === path)?.threadId,
              }
            : source === 'claude'
              ? { source: 'claude', id: path }
              : null
        await load(() => createTextSessionRequest(path, text, sessions), null, origin)
      } catch (cause) {
        if (isAbortError(cause)) return
        setError(cause instanceof Error ? cause.message : String(cause))
      }
    },
    [load, sessions],
  )

  // В браузере и e2e файл приходит как DOM File без пути: читаем текст сами.
  const importDroppedFile = useCallback(
    async (file: File) => {
      if (loadingRef.current) return
      let text: string
      try {
        text = await file.text()
        if (loadingRef.current) return
        detectSessionFormat(file.name, text)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
        return
      }
      await load(() => createTextSessionRequest(file.name, text, sessions))
    },
    [load, sessions],
  )

  const openSession = useCallback(
    (key: string) => {
      const source = sessionKeySource(key)
      const id = sessionKeyId(key)
      if (source === 'codex') {
        const origin: LiveSourceDescriptor = {
          source: 'codex',
          id,
          threadId: sessions.find((session) => session.id === id)?.threadId,
        }
        void load(() => createCodexSessionRequest(id, sessions), key, origin)
        return
      }
      if (source === 'claude') {
        void load(() => createSessionRequest(id, 'claude'), key, { source: 'claude', id })
        return
      }
      if (source === 'opencode' || source === null) {
        void load(() => createOpencodeSessionRequest(id), key, { source: 'opencode', id })
      }
    },
    [load, sessions],
  )

  const importDroppedFileRef = useRef(importDroppedFile)
  const openDroppedPathRef = useRef(openDroppedPath)
  useEffect(() => {
    importDroppedFileRef.current = importDroppedFile
    openDroppedPathRef.current = openDroppedPath
  }, [importDroppedFile, openDroppedPath])

  useEffect(() => {
    if (shareMode) return
    let depth = 0
    const hasFiles = (event: DragEvent) =>
      Array.from(event.dataTransfer?.types ?? []).includes('Files')

    const handleDragEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      depth += 1
      setDragActive(true)
    }
    const handleDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    }
    const handleDragLeave = (event: DragEvent) => {
      event.preventDefault()
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDragActive(false)
    }
    const handleDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      depth = 0
      setDragActive(false)
      const file = event.dataTransfer?.files?.[0]
      if (file) importDroppedFileRef.current(file)
    }

    window.addEventListener('dragenter', handleDragEnter)
    window.addEventListener('dragover', handleDragOver)
    window.addEventListener('dragleave', handleDragLeave)
    window.addEventListener('drop', handleDrop)
    return () => {
      window.removeEventListener('dragenter', handleDragEnter)
      window.removeEventListener('dragover', handleDragOver)
      window.removeEventListener('dragleave', handleDragLeave)
      window.removeEventListener('drop', handleDrop)
    }
  }, [shareMode])

  // В Tauri файлы приходят событием webview, а не DOM drag events.
  useEffect(() => {
    if (!isTauri || shareMode) return
    let disposed = false
    let unlisten: (() => void) | null = null
    void import('@tauri-apps/api/webview')
      .then(async ({ getCurrentWebview }) => {
        const stop = await getCurrentWebview().onDragDropEvent((event) => {
          if (disposed) return
          if (event.payload.type === 'enter' || event.payload.type === 'over') {
            setDragActive(true)
            return
          }
          if (event.payload.type === 'leave') {
            setDragActive(false)
            return
          }
          if (event.payload.type === 'drop') {
            setDragActive(false)
            const path = event.payload.paths[0]
            if (path) openDroppedPathRef.current(path)
          }
        })
        if (disposed) stop()
        else unlisten = stop
      })
      .catch(() => {
        // Browser или сборка без webview API: остаются DOM-обработчики.
      })
    return () => {
      disposed = true
      unlisten?.()
    }
  }, [isTauri, shareMode])

  const liveActive =
    liveStatus === 'connecting' || liveStatus === 'live' || liveStatus === 'idle'

  const toggleLive = useCallback(async () => {
    if (liveActive) {
      stopLive()
      return
    }
    const origin = liveOriginRef.current
    if (!origin) return

    const token = Symbol('live')
    liveTokenRef.current = token
    setLiveStatus('connecting')
    setLiveMessage(null)
    setLiveStopped(false)

    let client: LiveClient | null = null
    let source: LiveSessionSource | null = null
    try {
      source = createLiveSource(origin, sessions)
      if (!source) {
        setLiveStatus('off')
        setLiveAvailable(false)
        return
      }

      client = createLiveClient()
      const request = await source.initialRequest()
      if (liveTokenRef.current !== token) {
        source.close()
        client.close()
        return
      }
      await client.init(request)
      if (liveTokenRef.current !== token) {
        source.close()
        client.close()
        return
      }

      const poller = createLivePoller({
        source,
        client,
        onUpdate: (update) => applyLiveUpdateRef.current(update),
        onStatus: (status, message) => {
          setLiveStatus(status)
          setLiveMessage(message ?? null)
        },
        onStopped: () => {
          const current = liveSessionRef.current
          liveSessionRef.current = null
          current?.poller.dispose()
          current?.client.close()
          liveTokenRef.current = null
          setLiveStopped(true)
        },
        visibility: browserVisibility(),
      })
      liveSessionRef.current = { poller, client }
      poller.start()
    } catch (cause) {
      const error = LiveSourceError.from(cause)
      source?.close()
      client?.close()
      if (liveTokenRef.current !== token) return
      liveTokenRef.current = null
      setLiveStatus('error')
      setLiveMessage(error.message)
      setLiveStopped(true)
    }
  }, [liveActive, sessions, stopLive])

  const currentSessionKey = player.session
    ? activeSessionKey ?? sessionKey(player.session)
    : null
  const currentSessionFavorite = currentSessionKey
    ? favorites.has(currentSessionKey)
    : false

  const replay = player.replay

  const sessionMetrics = useMemo(
    () =>
      player.session
        ? sessionMetricsLabel({
            usage: player.session.usage,
            durationMs: player.session.durationMs,
            stepCount: replay?.steps.length,
            toolCount: player.session.events.filter((event) => event.kind === 'tool').length,
          })
        : '',
    [player.session, replay],
  )
  const modelLabel = player.session ? sessionModelLabel(player.session) : ''
  const modelTitle = player.session ? sessionModelTitle(player.session) : ''
  const modelSegments = useMemo(
    () => (player.session && replay ? buildModelSegments(player.session, replay.steps) : []),
    [player.session, replay],
  )
  const focusTimeline = useMemo(
    () =>
      replay
        ? buildFocusTimeline(replay.steps, changeIndices(replay.steps))
        : EMPTY_FOCUS_TIMELINE,
    [replay],
  )
  const hasEdits = focusTimeline.segments.length > 0
  const focusMode = focusEdits && hasEdits
  const workspace = useMemo(
    () => (player.session ? detectWorkspace(player.session) : undefined),
    [player.session],
  )
  const focusPoint = focusMode ? timeAt(focusTimeline, player.time) : null
  const focusFrontier = focusMode ? timeAt(focusTimeline, player.frontierTime) : null
  const activeIndex = focusMode
    ? (focusPoint?.realIndex ?? -1)
    : replay
      ? activeStepIndex(replay.steps, player.time)
      : -1
  const frontierIndex = focusMode
    ? (focusFrontier?.realIndex ?? -1)
    : replay
      ? activeStepIndex(replay.steps, player.frontierTime)
      : -1
  const activeStep = replay && activeIndex >= 0 ? replay.steps[activeIndex] : null
  const revealedFraction = focusMode
    ? (focusPoint?.fraction ?? 0)
    : activeStep
      ? revealFraction(activeStep, player.time)
      : 0
  // Пошаговая остановка стоит на миллисекунду раньше границы, но блок уже
  // раскрыт целиком: не показываем недопечатанный текст и бейдж «печатает…».
  const realStepEnd = activeStep ? activeStep.startMs + activeStep.durationMs : null
  const stepEnd = focusMode ? (focusPoint?.segment.focusEnd ?? null) : realStepEnd
  const atStepEnd =
    player.stepMode &&
    !player.playing &&
    stepEnd !== null &&
    Math.abs(stepEnd - player.time) <= STEP_END_EPSILON_MS
  const fraction = atStepEnd ? 1 : revealedFraction
  // ChatPanel раскрывает текст по времени шага, поэтому на остановке передаём
  // ему конец шага: иначе последний символ остаётся недопечатанным.
  const chatTime =
    atStepEnd && realStepEnd !== null
      ? realStepEnd
      : focusMode
        ? (focusPoint?.realTime ?? 0)
        : player.time
  const stepPosition = focusMode
    ? focusPoint
      ? { current: focusPoint.segmentIndex + 1, total: focusTimeline.segments.length }
      : null
    : replay && activeIndex >= 0
      ? { current: activeIndex + 1, total: replay.steps.length }
      : null
  const previousStep =
    !focusMode && replay ? adjacentStepIndex(replay.steps, activeIndex, -1) : null
  const nextStep = !focusMode && replay ? adjacentStepIndex(replay.steps, activeIndex, 1) : null
  // Конец таймлайна: воспроизведение завершено и стоит на паузе. В этом
  // состоянии пробел и ▶ не перезапускают сессию — это доступно только через ↺.
  const playbackEnded =
    Boolean(replay) &&
    player.totalMs > 0 &&
    !player.playing &&
    player.frontierTime >= player.totalMs
  const focusSegmentIndex = focusPoint?.segmentIndex ?? -1
  const canPrevStep = focusMode ? focusSegmentIndex > 0 : previousStep !== null
  const canNextStep = focusMode
    ? focusSegmentIndex >= 0 && focusSegmentIndex < focusTimeline.segments.length - 1
    : nextStep !== null
  const activeIndexRef = useRef(activeIndex)
  useEffect(() => {
    activeIndexRef.current = activeIndex
  }, [activeIndex])
  const focusSegmentIndexRef = useRef(focusSegmentIndex)
  useEffect(() => {
    focusSegmentIndexRef.current = focusSegmentIndex
  }, [focusSegmentIndex])

  const rows = useMemo(() => {
    if (!replay) return []
    if (!focusMode) return replay.steps.map((step, index) => ({ index, step }))
    return focusTimeline.segments.map((segment) => ({
      index: segment.realIndex,
      step: replay.steps[segment.realIndex],
    }))
  }, [replay, focusMode, focusTimeline])

  // Метки моделей привязываются к шагу по времени: исходная — к самому началу
  // ленты, каждая смена — к первому шагу (или правке), начиная с которого она
  // активна. В режиме «Только правки» метка встаёт перед первой правкой сегмента.
  const modelMarkers = useMemo(() => {
    const byStep = new Map<number, SessionModelSwitch[]>()
    const timeline = player.session ? modelTimeline(player.session) : []
    if (timeline.length === 0 || rows.length === 0) return byStep
    for (const marker of timeline) {
      const target =
        rows.find((row) => row.step.event.ts >= marker.ts) ?? rows[rows.length - 1]
      const list = byStep.get(target.index)
      if (list) list.push(marker)
      else byStep.set(target.index, [marker])
    }
    return byStep
  }, [player.session, rows])
  const searchAllowedSteps = useMemo(() => {
    if (!focusMode) return null
    return new Set(rows.map((row) => row.index))
  }, [focusMode, rows])
  const searchResults = useMemo<SearchResults>(() => {
    if (!searchIndex || !debouncedSearchQuery.trim()) return EMPTY_SEARCH_RESULTS
    return searchSession(searchIndex, debouncedSearchQuery, {
      phrase: searchExact,
      allowedSteps: searchAllowedSteps,
    })
  }, [searchIndex, debouncedSearchQuery, searchExact, searchAllowedSteps])
  const searchHighlight = debouncedSearchQuery.trim() ? debouncedSearchQuery : ''
  const visibleCount = focusMode
    ? focusFrontier
      ? focusFrontier.segmentIndex + 1
      : 0
    : frontierIndex + 1

  // Большой write раскрывается порциями: план строится один раз на шаг,
  // поэтому между границами порций строка содержимого не меняется.
  const writeReveal = useMemo(() => {
    if (!activeStep?.fs) return null
    const mutation = activeStep.fs
    const event = activeStep.event
    if (event.kind !== 'tool' || event.tool.name !== 'write_file') return null
    const delta = deltaFileForPath(activeStep.fsDelta, mutation.path)
    const before = delta ? (delta.before ?? '') : mutation.before
    const after = delta ? (delta.after ?? '') : mutation.after
    return createWriteReveal(before, after)
  }, [activeStep])
  const writeChunk = writeReveal ? writeRevealChunk(writeReveal, fraction) : 0
  const writeSlice = useMemo(
    () => (writeReveal ? writeRevealContent(writeReveal, writeChunk) : null),
    [writeReveal, writeChunk],
  )

  const fsContent = useMemo(() => {
    if (!activeStep?.fs) return null
    const mutation = activeStep.fs
    if (writeSlice) return writeSlice.content
    const delta = deltaFileForPath(activeStep.fsDelta, mutation.path)
    const before = delta ? (delta.before ?? '') : mutation.before
    const after = delta ? (delta.after ?? '') : mutation.after
    const settled = fraction >= 1 || (!player.playing && fraction === 0)
    return settled ? after : typedContent(before, after, fraction)
  }, [activeStep, writeSlice, fraction, player.playing])

  const files = useMemo(() => {
    if (!replay) return new Map<string, string>()
    const base = filesAt(replay, activeIndex < 0 ? 0 : activeIndex)
    if (activeStep?.seed) {
      base.set(activeStep.seed.path, activeStep.seed.content)
    }
    if (activeStep?.fsDelta) {
      applyFsDelta(base, activeStep.fsDelta)
    }
    if (activeStep?.fs && fsContent !== null) {
      base.set(activeStep.fs.path, fsContent)
    }
    return base
  }, [replay, activeIndex, activeStep, fsContent])

  const bashIndex = findLastBashIndex(replay, activeIndex)
  const bashStep = replay && bashIndex >= 0 ? replay.steps[bashIndex] : null
  const bashFraction =
    bashStep && bashIndex === activeIndex
      ? player.playing
        ? revealFraction(bashStep, chatTime)
        : 1
      : 1

  const bashEvent = bashStep?.event
  const command =
    bashEvent?.kind === 'tool' && bashEvent.tool.name === 'bash' ? bashEvent.tool.command : null
  const workdir =
    bashEvent?.kind === 'tool' && bashEvent.tool.name === 'bash' ? bashEvent.tool.workdir : undefined
  const output = bashEvent?.kind === 'tool' ? (bashEvent.output ?? null) : null
  const isError = bashEvent?.kind === 'tool' ? (bashEvent.isError ?? false) : false

  const patchOnlyPaths = useMemo(() => {
    if (!replay) return new Set<string>()
    const paths = new Set<string>()
    const last = activeIndex < 0 ? 0 : activeIndex
    for (let index = 0; index < last; index += 1) {
      const event = replay.steps[index].event
      if (event.kind !== 'tool') continue
      for (const change of event.patchChanges ?? []) {
        if (!files.has(change.path)) paths.add(change.path)
      }
    }
    const current = activeStep?.event
    if (current?.kind === 'tool') {
      for (const change of current.patchChanges ?? []) {
        if (!files.has(change.path)) paths.add(change.path)
      }
    }
    return paths
  }, [replay, activeIndex, activeStep, files])

  const filePaths = [...new Set([...files.keys(), ...patchOnlyPaths])].sort()
  const reconstructedPaths = deltaPaths(activeStep?.fsDelta ?? null)
  const hasReconstruction = reconstructedPaths.length > 0
  const fsPath = activeStep?.fs?.path ?? null
  const deltaPath =
    reconstructedPaths.find((path) => files.has(path)) ?? reconstructedPaths[0] ?? null
  const fsInDelta = fsPath !== null && reconstructedPaths.includes(fsPath)
  const activeFile =
    fsPath && (!hasReconstruction || fsInDelta)
      ? fsPath
      : (deltaPath ?? activeStep?.seed?.path ?? null)
  const autoPath = activeFile
  useEffect(() => {
    if (!pendingFileSearch) return
    if (activeIndex !== pendingFileSearch.stepIndex) return
    setSelection({ path: pendingFileSearch.path, autoPath })
    setPendingFileSearch(null)
  }, [pendingFileSearch, activeIndex, autoPath])
  const conflict = Boolean(activeStep?.conflict && !hasReconstruction)
  const stepEvent = activeStep?.event
  const stepPatch = stepEvent?.kind === 'tool' ? (stepEvent.patch ?? null) : null
  const stepPatchChanges = stepEvent?.kind === 'tool' ? (stepEvent.patchChanges ?? []) : []
  const patchCandidates = stepPatchChanges.map((change) => change.path)
  const patchAvailable = Boolean(stepPatch && (conflict || !activeStep?.fsDelta))
  const patchPath = patchAvailable
    ? (patchCandidates.find((path) => files.has(path)) ?? patchCandidates[0] ?? null)
    : null
  const autoDelta = deltaFileForPath(activeStep?.fsDelta ?? null, autoPath)
  const autoVisible = Boolean(
    autoPath && (files.has(autoPath) || conflict || autoDelta?.kind === 'delete'),
  )
  const selectedPath =
    selection && selection.autoPath === autoPath &&
    (files.has(selection.path) ||
      patchOnlyPaths.has(selection.path) ||
      patchCandidates.includes(selection.path))
      ? selection.path
      : null
  const displayPath = resolveDisplayPath({
    selectedPath,
    autoPath,
    autoVisible,
    patchPath,
    filePaths,
    hasContent: (path) => files.has(path),
  })
  const activeDelta = deltaFileForPath(activeStep?.fsDelta ?? null, displayPath)
  const patch = !patchAvailable
    ? null
    : stepPatchChanges.length > 0
      ? (stepPatchChanges.find((change) => change.path === displayPath)?.diff ?? null)
      : stepPatch
  const typing = Boolean(
    activeStep?.fs && !conflict && fraction < 1 && (player.playing || fraction > 0),
  )
  const activeChange = Boolean(
    activeDelta || (activeStep?.fs && activeStep.fs.path === displayPath) || patch,
  )
  // Конфликтный шаг без реконструкции показывает патч вместо пустой панели.
  const patchOnly = Boolean(
    patch &&
      !activeDelta &&
      (conflict || !(activeStep?.fs && activeStep.fs.path === displayPath)),
  )
  const beforeContent = activeChange
    ? activeDelta
      ? (activeDelta.before ?? '')
      : activeStep?.fs
        ? activeStep.fs.before
        : patch
          ? ''
          : null
    : null
  const effectiveMode: FileViewMode = patchOnly ? 'diff' : viewMode
  const contentKnown = isContentKnown(displayPath, files, beforeContent)
  const diffText = useMemo(() => {
    if (!activeChange || !displayPath) return null
    if (activeDelta) {
      if (activeDelta.binary) return null
      return buildUnifiedDiff(
        displayPath,
        activeDelta.before ?? '',
        activeDelta.after ?? '',
      )
    }
    if (patch) return patch
    if (!activeStep?.fs) return null
    return buildUnifiedDiff(displayPath, activeStep.fs.before, activeStep.fs.after)
  }, [activeChange, activeDelta, activeStep, displayPath, patch])
  const diff = diffText !== null ? unifiedDiffStats(diffText) : null
  const changedLines = useMemo(() => {
    if (!activeChange || !displayPath) return NO_CHANGED_LINES
    if (activeDelta) {
      if (activeDelta.binary || activeDelta.kind === 'delete') return NO_CHANGED_LINES
      return changedLineNumbers(files.get(displayPath) ?? '', activeDelta.before ?? '')
    }
    if (!activeStep?.fs || activeStep.conflict || activeStep.fs.path !== displayPath) {
      return NO_CHANGED_LINES
    }
    return changedLineNumbers(files.get(displayPath) ?? '', activeStep.fs.before)
  }, [activeChange, activeDelta, activeStep, displayPath, files])

  const noteFileCounts = useMemo(() => fileNoteCounts(notes), [notes])
  const noteStepCounts = useMemo(() => stepNoteCounts(notes), [notes])
  const activeEventId = activeStep?.event.id ?? null
  const activeChangeNotes = useMemo(
    () => changeNotes(notes, activeEventId ?? '', displayPath),
    [notes, activeEventId, displayPath],
  )
  const activeFileNoteCount = displayPath ? (noteFileCounts.get(displayPath) ?? 0) : 0
  const noteLimitReached = notes.length >= MAX_NOTES_PER_SESSION

  const commentFileCounts = useMemo(() => fileCommentCounts(comments), [comments])
  const activeChangeComments = useMemo(
    () => changeComments(comments, activeEventId ?? '', displayPath),
    [comments, activeEventId, displayPath],
  )
  const activeFileCommentCount = displayPath ? (commentFileCounts.get(displayPath) ?? 0) : 0
  const commentLimitReached = comments.length >= MAX_COMMENTS_PER_SHARE
  const addSharedComment = sharedComments.addComment
  const handleAddComment = useCallback(
    (target: NoteTarget, text: string) =>
      addSharedComment(target, text, commentAuthor.trim() || undefined),
    [addSharedComment, commentAuthor],
  )
  const handleAddChangeComment = useCallback(
    (text: string) => {
      if (!activeEventId || !displayPath) return Promise.resolve()
      return addSharedComment(
        { kind: 'change', eventId: activeEventId, path: displayPath },
        text,
        commentAuthor.trim() || undefined,
      )
    },
    [addSharedComment, activeEventId, displayPath, commentAuthor],
  )
  const sessionWithNotes = useMemo(() => {
    if (!player.session) return null
    return { ...player.session, notes: notes.length > 0 ? notes : undefined }
  }, [player.session, notes])
  const noteMarkers = useMemo<NoteMarker[]>(() => {
    if (!replay) return []
    const markers: NoteMarker[] = []
    replay.steps.forEach((step, index) => {
      const count = noteStepCounts.get(step.event.id)
      if (!count) return
      const time = focusMode ? focusStartOf(focusTimeline, index) : step.startMs
      if (time === null) return
      markers.push({ time, count, stepIndex: index })
    })
    return markers
  }, [replay, noteStepCounts, focusMode, focusTimeline])

  const fileChanges = useMemo(
    () => (replay ? fileChangeIndices(replay.steps, displayPath) : []),
    [replay, displayPath],
  )
  const sessionChanges = useMemo(
    () => (replay ? sessionChangeIndices(replay.steps) : []),
    [replay],
  )
  const filePosition = changePosition(fileChanges, activeIndex)
  const sessionPosition = changePosition(sessionChanges, activeIndex)
  const previousFileChange = findChangeIndex(fileChanges, activeIndex, -1)
  const nextFileChange = findChangeIndex(fileChanges, activeIndex, 1)
  const previousSessionChange = findChangeIndex(sessionChanges, activeIndex, -1)
  const nextSessionChange = findChangeIndex(sessionChanges, activeIndex, 1)

  const { pause, seekActive, seekStep, seekRetro, toggle, setTimeline } = player

  useEffect(() => {
    if (!shareMode || shared.state.kind !== 'ready') return
    if (appliedShareRef.current === shared.state.prepared) return
    appliedShareRef.current = shared.state.prepared
    loadSession(shared.state.prepared)
    applySessionNotes(
      shared.state.prepared.session,
      shared.state.prepared.session.notes ?? [],
    )
    // Страница просмотра открывается на первом шаге: play нажимает зритель.
    pause()
    setActiveSessionKey(null)
    setRenderEpoch((epoch) => epoch + 1)
  }, [shareMode, shared.state, loadSession, pause, applySessionNotes])
  const [stepJumpToken, setStepJumpToken] = useState(0)

  // Сжатый таймлайн правок должен учитывать live-обновления: новые правки
  // попадают в него, а текущая позиция и скорость сохраняются.
  useEffect(() => {
    if (!focusMode) return
    setTimeline(
      focusTimeline.totalMs,
      undefined,
      focusTimeline.segments.map((segment) => segment.focusEnd),
    )
  }, [focusMode, focusTimeline, setTimeline])
  const bumpStepJump = useCallback(() => setStepJumpToken((token) => token + 1), [])

  // Ретро-перемотка меняет только активный шаг, но панель «Диалог» должна
  // показать его, а не остаться у конца сессии. Переиспользуем токен перехода.
  const seekRetrospective = useCallback(
    (value: number) => {
      seekRetro(value)
      bumpStepJump()
    },
    [seekRetro, bumpStepJump],
  )

  const timeForStep = useCallback(
    (index: number): number | null => {
      if (!replay) return null
      if (focusMode) return focusStartOf(focusTimeline, index)
      return replay.steps[index]?.startMs ?? null
    },
    [replay, focusMode, focusTimeline],
  )

  const navigateToSearchHit = useCallback(
    (hit: SearchHit) => {
      const target = timeForStep(hit.stepIndex)
      if (target === null) return
      pause()
      seekStep(target)
      bumpStepJump()
      setPendingFileSearch(
        hit.scope === 'files' ? { path: hit.path, stepIndex: hit.stepIndex } : null,
      )
      setSearchOpen(false)
    },
    [timeForStep, pause, seekStep, bumpStepJump],
  )

  const openSearch = useCallback(() => {
    if (replay) setSearchOpen(true)
  }, [replay])

  const jumpToChange = useCallback(
    (index: number | null, resetSelection: boolean) => {
      if (index === null) return
      const target = timeForStep(index)
      if (target === null) return
      pause()
      seekActive(target)
      bumpStepJump()
      if (resetSelection) setSelection(null)
    },
    [timeForStep, pause, seekActive, bumpStepJump],
  )

  const selectStep = useCallback(
    (index: number | null) => {
      if (index === null) return
      const target = timeForStep(index)
      if (target === null) return
      pause()
      seekActive(target)
    },
    [timeForStep, pause, seekActive],
  )

  const jumpToNoteMarker = useCallback(
    (index: number) => {
      selectStep(index)
      bumpStepJump()
    },
    [selectStep, bumpStepJump],
  )

  const moveStep = useCallback(
    (direction: -1 | 1): boolean => {
      if (!replay) return false
      if (focusMode) {
        const target = focusTimeline.segments[focusSegmentIndexRef.current + direction]
        if (!target) return false
        pause()
        seekStep(target.focusStart)
        bumpStepJump()
        return true
      }
      const index = adjacentStepIndex(replay.steps, activeIndexRef.current, direction)
      if (index === null) return false
      pause()
      seekStep(replay.steps[index].startMs)
      bumpStepJump()
      return true
    },
    [replay, focusMode, focusTimeline, pause, seekStep, bumpStepJump],
  )

  const navigateStepTo = useCallback(
    (index: number): boolean => {
      if (!replay) return false
      if (focusMode) {
        const target = focusStartOf(focusTimeline, index)
        if (target === null) return false
        pause()
        seekStep(target)
        bumpStepJump()
        return true
      }
      const step = replay.steps[index]
      if (!step) return false
      pause()
      seekStep(step.startMs)
      bumpStepJump()
      return true
    },
    [replay, focusMode, focusTimeline, pause, seekStep, bumpStepJump],
  )

  const toggleFocusEdits = useCallback(() => {
    if (!replay || !hasEdits) return
    pause()

    if (!focusMode) {
      let segment = focusTimeline.segments.find(
        (candidate) => candidate.realIndex === activeIndex,
      )
      if (!segment) {
        const previous = nearestFocusIndex(focusTimeline, activeIndex, -1)
        const next = nearestFocusIndex(focusTimeline, activeIndex, 1)
        const targetIndex = previous ?? next
        segment = focusTimeline.segments.find(
          (candidate) => candidate.realIndex === targetIndex,
        )
      }
      if (!segment) return

      const shown = frontierIndex >= segment.realIndex
      setTimeline(
        focusTimeline.totalMs,
        {
          current: shown ? segment.focusEnd : segment.focusStart,
          retro: segment.focusStart,
        },
        focusTimeline.segments.map((candidate) => candidate.focusEnd),
      )
      setFocusEdits(true)
      bumpStepJump()
      return
    }

    const point = timeAt(focusTimeline, player.time)
    const realTime = point ? point.segment.realStart : 0
    setTimeline(null, { current: realTime, retro: realTime })
    setFocusEdits(false)
    bumpStepJump()
  }, [
    replay,
    hasEdits,
    focusMode,
    pause,
    activeIndex,
    focusTimeline,
    frontierIndex,
    player.time,
    setTimeline,
    bumpStepJump,
  ])

  // Переход из списка комментариев и заметок останавливает воспроизведение и
  // показывает целевой блок. Цель вне режима «Только правки» выводит из него,
  // чтобы шаг не остался скрытым.
  const navigateToTarget = useCallback(
    (target: NoteTarget) => {
      if (!replay) return
      const index = replay.steps.findIndex((step) => step.event.id === target.eventId)
      if (index < 0) return
      pause()
      const focusTarget = focusStartOf(focusTimeline, index)
      if (focusMode && focusTarget === null) {
        const real = replay.steps[index].startMs
        setFocusEdits(false)
        setTimeline(null, { current: real, retro: real })
      } else {
        const time = focusMode ? focusTarget : replay.steps[index].startMs
        if (time === null) return
        seekStep(time)
      }
      bumpStepJump()
      if (target.kind === 'change') {
        setPendingFileSearch({ path: target.path, stepIndex: index })
      } else {
        setPendingFileSearch(null)
      }
      setNotesOpen(false)
      setCommentsOpen(false)
    },
    [
      replay,
      focusMode,
      focusTimeline,
      pause,
      setTimeline,
      seekStep,
      bumpStepJump,
    ],
  )

  const navigateToNote = useCallback(
    (note: Note) => navigateToTarget(note.target),
    [navigateToTarget],
  )

  const navigateToComment = useCallback(
    (comment: Comment) => navigateToTarget(comment.target),
    [navigateToTarget],
  )

  // Переход из обзора моделей к первому шагу сегмента. Цель вне режима «Только
  // правки» выводит из него, чтобы шаг не остался скрытым.
  const navigateToModelSegment = useCallback(
    (index: number) => {
      if (!replay) return
      const step = replay.steps[index]
      if (!step) return
      pause()
      const focusTarget = focusStartOf(focusTimeline, index)
      if (focusMode && focusTarget === null) {
        setFocusEdits(false)
        setTimeline(null, { current: step.startMs, retro: step.startMs })
      } else {
        const time = focusMode ? focusTarget : step.startMs
        if (time === null) return
        seekStep(time)
      }
      bumpStepJump()
      setModelsOpen(false)
    },
    [replay, pause, focusMode, focusTimeline, setTimeline, seekStep, bumpStepJump],
  )

  useEffect(() => {
    if (!replay) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof Element && event.target.closest('[aria-modal="true"]')) return
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        (event.key === 'f' || event.key === 'F')
      ) {
        event.preventDefault()
        openSearch()
        return
      }
      if (event.ctrlKey || event.altKey || event.metaKey) return
      if (isEditableTarget(event.target)) return

      if (event.key === 'f' || event.key === 'F') {
        event.preventDefault()
        toggleFocusEdits()
        return
      }

      if (event.code === 'Space') {
        event.preventDefault()
        toggle()
        return
      }

      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return

      if (!moveStep(event.key === 'ArrowLeft' ? -1 : 1)) return
      event.preventDefault()
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [replay, moveStep, toggle, toggleFocusEdits, openSearch])

  if (shareMode && (!player.session || shared.state.kind !== 'ready')) {
    return (
      <div className="app">
        <header className="app-header">
          <div className="brand">
            Rewind <span className="version">MVP</span>
          </div>
          <span className="viewer-badge">публичная ссылка</span>
        </header>
        <main className="viewer-screen">
          <ShareViewerStatus state={shared.state} onRetry={shared.retry} />
        </main>
      </div>
    )
  }

  return (
    <div className="app">
      {!shareMode && dragActive ? (
        <div className="drop-overlay" data-testid="session-drop-zone" aria-hidden="true">
          <div className="drop-overlay-card">
            <strong>Отпустите файл</strong>
            <span>Codex rollout, Claude Code или JSON session.v1</span>
          </div>
        </div>
      ) : null}
      <header className="app-header">
        <div className="header-main">
          <div className="brand">
            Rewind
            {shareMode ? null : (
              <VersionButton version={appVersion} onClick={() => setAboutOpen(true)} />
            )}
          </div>
          {shareMode ? (
            <span className="viewer-badge">публичная ссылка</span>
          ) : (
            <SessionPicker
              sessions={sessions}
              isTauri={isTauri}
              loading={loading}
              sessionsLoading={sessionsLoading}
              favorites={favorites}
              onToggleFavorite={toggleFavorite}
              onDemo={() => load(createDemoRequest)}
              onOpenFile={openFile}
              onSelectSession={openSession}
              onRefreshSessions={refreshSessions}
            />
          )}
        </div>
        <div className="session-meta">
          {player.session ? (
            <>
              <span className="session-heading">
                {currentSessionKey && !shareMode ? (
                  <button
                    type="button"
                    className={`session-heading-favorite${currentSessionFavorite ? ' active' : ''}`}
                    aria-pressed={currentSessionFavorite}
                    aria-label={
                      currentSessionFavorite
                        ? 'Убрать из избранного'
                        : 'В избранное'
                    }
                    title={
                      currentSessionFavorite
                        ? 'Убрать из избранного'
                        : 'В избранное'
                    }
                    onClick={() => toggleFavorite(currentSessionKey)}
                  >
                    <span aria-hidden="true">
                      {currentSessionFavorite ? '★' : '☆'}
                    </span>
                  </button>
                ) : null}
                <span className="session-title" data-testid="session-title">
                  {player.session.title}
                </span>
              </span>
              <span className="session-source">
                {sessionSourceLabel(player.session)}
                {modelLabel ? (
                  <span className="session-model" title={modelTitle || undefined}>
                    {` · ${modelLabel}`}
                  </span>
                ) : null}
                {player.session.directory ? ` · ${player.session.directory}` : ''}
              </span>
              {sessionMetrics ? (
                <span
                  className="session-usage"
                  data-testid="session-usage"
                  title="Расход сессии: токены, стоимость в единицах провайдера, длительность и объём"
                >
                  {sessionMetrics}
                </span>
              ) : null}
              {shareMode && shareExpiresAt ? (
                <span className="session-source" data-testid="share-viewer-expiry">
                  Ссылка действует до {formatShareExpiry(shareExpiresAt)}
                </span>
              ) : null}
            </>
          ) : (
            <span className="session-source">сессия не загружена</span>
          )}
        </div>
        <div className="header-actions" role="group" aria-label="Действия с сессией">
          {sessionWithNotes && !shareMode ? (
            <ShareSessionButton
              session={sessionWithNotes}
              stepCount={replay?.steps.length}
            />
          ) : null}
          {isTauri && sessionWithNotes && !shareMode ? (
            <ExportSessionButton
              key={currentSessionKey ?? player.session?.id}
              session={sessionWithNotes}
            />
          ) : null}
          {shareMode && player.session ? (
            <button
              type="button"
              className="comments-toggle"
              onClick={() => setCommentsOpen(true)}
              disabled={!replay}
              aria-label={`Комментарии: ${comments.length}`}
              title="Список комментариев к ссылке"
              data-testid="comments-toggle"
            >
              <span aria-hidden="true">💬</span> Комментарии
              <span className="count" data-testid="comments-count">
                {comments.length}
              </span>
            </button>
          ) : null}
          {!shareMode && player.session ? (
            <button
              type="button"
              className="notes-toggle paths-toggle"
              onClick={toggleShortenPaths}
              disabled={!replay}
              aria-pressed={shortenPaths}
              aria-label="Сокращать пути в карточках инструментов"
              title={
                shortenPaths
                  ? 'Показывать полные пути в карточках инструментов'
                  : 'Сокращать пути в карточках инструментов относительно рабочего пространства'
              }
              data-testid="shorten-paths-toggle"
            >
              <span aria-hidden="true">⇥</span> Пути
            </button>
          ) : null}
          {player.session && modelSegments.length > 0 ? (
            <button
              type="button"
              className="notes-toggle models-toggle"
              onClick={() => setModelsOpen(true)}
              disabled={!replay}
              aria-label={`Модели сессии: ${modelSegments.length}`}
              title="Обзор моделей сессии: шаги, вызовы и расход по каждой"
              data-testid="models-toggle"
            >
              <span aria-hidden="true">❖</span> Модели
              <span className="count" data-testid="models-count">
                {modelSegments.length}
              </span>
            </button>
          ) : null}
          {player.session ? (
            <button
              type="button"
              className="notes-toggle"
              onClick={() => setNotesOpen(true)}
              disabled={!replay}
              aria-label={`Заметки: ${notes.length}`}
              title="Список всех заметок сессии"
              data-testid="notes-toggle"
            >
              <span aria-hidden="true">✦</span> Заметки
              <span className="count" data-testid="notes-count">
                {notes.length}
              </span>
            </button>
          ) : null}
        </div>
        <div className="header-status" role="group" aria-label="Состояние сессии">
          {loading ? (
            <span className="badge typing" data-testid="loading-badge">
              загрузка…
            </span>
          ) : null}
          {player.session?.reconstruction?.status === 'unavailable' ? (
            <span
              className="badge warn"
              data-testid="reconstruction-unavailable-badge"
              title={
                player.session.reconstruction.reason ??
                'git-снапшоты сессии недоступны, показан fallback по tool-вызовам'
              }
            >
              история изменений недоступна
            </span>
          ) : null}
        </div>
      </header>

      {shareMode ? null : <UpdateBanner update={appUpdate} />}

      {aboutOpen ? (
        <AboutDialog
          version={appVersion}
          entries={CHANGELOG}
          onClose={() => setAboutOpen(false)}
        />
      ) : null}

      {whatsNew.entries ? (
        <WhatsNewDialog entries={whatsNew.entries} onClose={whatsNew.dismiss} />
      ) : null}

      <TransportBar
        time={player.time}
        frontierTime={player.frontierTime}
        totalMs={player.totalMs}
        playing={player.playing}
        ended={playbackEnded}
        speed={player.speed}
        disabled={!replay}
        stepPosition={stepPosition}
        canPrevStep={canPrevStep}
        canNextStep={canNextStep}
        focusAvailable={hasEdits}
        focusActive={focusMode}
        onToggleFocus={toggleFocusEdits}
        searchAvailable={Boolean(replay)}
        onOpenSearch={openSearch}
        stepMode={player.stepMode}
        stepAvailable={Boolean(replay && replay.steps.length > 0)}
        onToggleStep={player.toggleStepMode}
        timingMode={player.timingMode}
        timingAvailable={player.timingAvailable}
        onTimingMode={player.setTimingMode}
        onToggle={player.toggle}
        onRestart={player.restart}
        onSeek={player.seek}
        onRetroSeek={seekRetrospective}
        onSpeed={player.setSpeed}
        onPrevStep={() => moveStep(-1)}
        onNextStep={() => moveStep(1)}
        liveAvailable={liveAvailable}
        liveActive={liveActive}
        liveStatus={liveStatus}
        liveMessage={liveMessage}
        liveVisible={!shareMode}
        newSteps={player.newSteps}
        onToggleLive={() => void toggleLive()}
        onSeekToNew={player.seekToNew}
        noteMarkers={noteMarkers}
        onNoteMarker={jumpToNoteMarker}
      />

      <SearchDialog
        open={searchOpen}
        query={searchQuery}
        exact={searchExact}
        building={searchIndexBuilding}
        results={searchResults}
        focusMode={focusMode}
        onQueryChange={setSearchQuery}
        onExactChange={setSearchExact}
        onNavigate={navigateToSearchHit}
        onClear={() => setSearchQuery('')}
        onClose={() => setSearchOpen(false)}
      />

      {modelsOpen && player.session ? (
        <ModelsDialog
          segments={modelSegments}
          onNavigate={navigateToModelSegment}
          onClose={() => setModelsOpen(false)}
        />
      ) : null}

      {notesOpen && player.session ? (
        <NotesDialog
          notes={notes}
          steps={replay?.steps ?? []}
          readOnly={shareMode}
          onNavigate={navigateToNote}
          onClose={() => setNotesOpen(false)}
        />
      ) : null}

      {shareMode && commentsOpen && player.session ? (
        <CommentsDialog
          comments={comments}
          steps={replay?.steps ?? []}
          onNavigate={navigateToComment}
          onClose={() => setCommentsOpen(false)}
        />
      ) : null}

      {error ? (
        <div className="error-banner" data-testid="load-error">
          {error}
        </div>
      ) : null}
      {notesStorageError ? (
        <div
          className="notes-storage-warning"
          role="status"
          data-testid="notes-storage-warning"
        >
          {notesStorageError}
        </div>
      ) : null}
      {commentsError ? (
        <div className="comments-error-banner" role="status" data-testid="comments-error">
          Комментарии недоступны: {commentsError}
        </div>
      ) : null}
      {liveStatus === 'error' && liveStopped && liveMessage ? (
        <div className="live-error-banner" data-testid="live-error">
          живое слежение остановлено: {liveMessage}
        </div>
      ) : null}

      <main className="workspace">
        <ChatPanel
          key={`${renderEpoch}:${focusMode ? 'edits' : 'all'}`}
          rows={rows}
          activeIndex={activeIndex}
          visibleCount={visibleCount}
          time={chatTime}
          playing={player.playing}
          emptyHint={focusMode ? 'В сессии нет правок.' : 'Нажмите Play, чтобы начать.'}
          highlightQuery={searchHighlight}
          highlightPhrase={searchExact}
          onStepSelect={selectStep}
          onNavigateStep={navigateStepTo}
          onTogglePlay={player.toggle}
          onPause={player.pause}
          onPlay={player.play}
          stepJumpToken={stepJumpToken}
          resetToken={renderEpoch}
          newSteps={player.newSteps}
          onSeekToNew={player.seekToNew}
          notes={notes}
          noteReadOnly={shareMode}
          noteLimitReached={noteLimitReached}
          onSaveNote={saveStepNote}
          onDeleteNote={deleteNote}
          workspace={workspace}
          shortenPaths={shortenPaths}
          modelMarkers={modelMarkers}
          comments={shareMode ? comments : undefined}
          canComment={shareMode}
          commentLimitReached={commentLimitReached}
          commentAuthor={commentAuthor}
          onCommentAuthorChange={setCommentAuthor}
          onAddComment={handleAddComment}
        />

        <div className="center-column">
          <CodeViewer
            files={files}
            path={displayPath}
            typing={typing && activeStep?.fs?.path === displayPath}
            conflict={conflict}
            diff={diff}
            changedLines={changedLines}
            mode={effectiveMode}
            before={beforeContent}
            diffText={diffText}
            contentUnavailable={patchOnly}
            searchQuery={searchHighlight}
            searchPhrase={searchExact}
            fileNoteCount={activeFileNoteCount}
            changeNotes={activeChangeNotes}
            showChangeNotes={Boolean(
              displayPath && (activeChange || activeChangeNotes.length > 0),
            )}
            changeEditable={Boolean(activeChange && activeEventId && !shareMode)}
            noteReadOnly={shareMode}
            noteLimitReached={noteLimitReached}
            onSaveChangeNote={(noteId, text) => {
              if (!activeEventId || !displayPath) return
              saveNote(
                { kind: 'change', eventId: activeEventId, path: displayPath },
                noteId,
                text,
              )
            }}
            onDeleteNote={deleteNote}
            fileCommentCount={activeFileCommentCount}
            changeComments={activeChangeComments}
            canComment={shareMode}
            commentLimitReached={commentLimitReached}
            commentAuthor={commentAuthor}
            onCommentAuthorChange={setCommentAuthor}
            onAddChangeComment={handleAddChangeComment}
            history={
              <FileHistoryControls
                changeAvailable={activeChange}
                contentAvailable={!patchOnly && contentKnown}
                mode={effectiveMode}
                onModeChange={setViewMode}
                filePosition={filePosition}
                sessionPosition={sessionPosition}
                canPrevFile={previousFileChange !== null}
                canNextFile={nextFileChange !== null}
                canPrevSession={previousSessionChange !== null}
                canNextSession={nextSessionChange !== null}
                onPrevFile={() => jumpToChange(previousFileChange, false)}
                onNextFile={() => jumpToChange(nextFileChange, false)}
                onPrevSession={() => jumpToChange(previousSessionChange, true)}
                onNextSession={() => jumpToChange(nextSessionChange, true)}
              />
            }
          />
          <Suspense fallback={<div className="terminal" />}>
            <TerminalPanel
              command={command}
              workdir={workdir}
              output={output}
              fraction={bashFraction}
              isError={isError}
            />
          </Suspense>
        </div>

        <div className="right-column">
          <FileTree
            files={files}
            patchOnlyPaths={patchOnlyPaths}
            selectedPath={displayPath}
            activePath={activeFile}
            noteCounts={noteFileCounts}
            commentCounts={shareMode ? commentFileCounts : undefined}
            onSelect={(path) => setSelection({ path, autoPath })}
          />
          {!player.session && !shareMode ? (
            <div className="onboarding">
              <h2>Воспроизведите сессию агента</h2>
              <p>
                Загрузите лог opencode, Codex, Claude Code или универсальный JSON и посмотрите, как
                код писался шаг за шагом. Файл можно перетащить прямо в окно.
              </p>
              <div className="onboarding-actions">
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => load(createDemoRequest)}
                >
                  Запустить демо
                </button>
                <button
                  type="button"
                  className="ghost-button"
                  onClick={() => load(createClaudeDemoRequest)}
                  data-testid="load-claude-demo"
                >
                  Демо Claude Code
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </main>
    </div>
  )
}

export default App
