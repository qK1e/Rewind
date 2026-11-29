import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import { ChatPanel } from './components/ChatPanel'
import { CodeViewer } from './components/CodeViewer'
import {
  FileHistoryControls,
  type ChangePosition,
  type FileViewMode,
} from './components/FileHistoryControls'
import { FileTree } from './components/FileTree'
import { SessionPicker } from './components/SessionPicker'
import { TransportBar } from './components/TransportBar'
import { UpdateBanner } from './components/UpdateBanner'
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
import { typedContent } from './core/engine/typing'
import type { SessionMeta } from './core/model'
import { isContentKnown, resolveDisplayPath } from './lib/codePanel'
import { buildUnifiedDiff, changedLineNumbers, unifiedDiffStats } from './lib/diff'
import { isAbortError, prepare } from './core/pipeline/client'
import type { PrepareRequest } from './core/pipeline/protocol'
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
  createClaudeDemoRequest,
  createCodexSessionRequest,
  createDemoRequest,
  createLegacyDemoRequest,
  createOpencodeSessionRequest,
  createSessionRequest,
  detectSource,
  isTauriRuntime,
  listCodexSessions,
  listOpencodeSessions,
  pickSessionFile,
  sessionKeyId,
  sessionKeySource,
} from './core/sessionLoader'
import { usePlayer } from './hooks/usePlayer'
import { useFavorites } from './hooks/useFavorites'
import { useAppUpdate } from './hooks/useAppUpdate'
import { sessionKey, sessionSourceLabel } from './lib/sessionList'
import { STEP_END_EPSILON_MS } from './lib/timeline'

const TerminalPanel = lazy(() =>
  import('./components/TerminalPanel').then((module) => ({ default: module.TerminalPanel })),
)

const NO_CHANGED_LINES: number[] = []
const EMPTY_FOCUS_TIMELINE: FocusTimeline = { segments: [], totalMs: 0 }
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

function App() {
  const player = usePlayer()
  const { loadSession } = player
  const { favorites, toggleFavorite } = useFavorites()
  const appUpdate = useAppUpdate()
  const isTauri = isTauriRuntime()
  const [sessions, setSessions] = useState<SessionMeta[]>([])
  const [sessionsLoading, setSessionsLoading] = useState(isTauri)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [activeSessionKey, setActiveSessionKey] = useState<string | null>(null)
  const [selection, setSelection] = useState<{ path: string; autoPath: string | null } | null>(
    null,
  )
  const [viewMode, setViewMode] = useState<FileViewMode>('after')
  const [renderEpoch, setRenderEpoch] = useState(0)
  const [focusEdits, setFocusEdits] = useState(false)
  const demoRequested = useRef(false)
  const loadController = useRef<AbortController | null>(null)

  const load = useCallback(
    async (
      request: () => PrepareRequest | Promise<PrepareRequest>,
      sessionKeyOverride: string | null = null,
    ) => {
      loadController.current?.abort()
      const controller = new AbortController()
      loadController.current = controller
      setLoading(true)
      setError(null)
      try {
        const preparedRequest = await request()
        if (controller.signal.aborted) return
        const prepared = await prepare(preparedRequest, controller.signal)
        if (controller.signal.aborted) return
        loadSession(prepared)
        setActiveSessionKey(sessionKeyOverride)
        setRenderEpoch((epoch) => epoch + 1)
        setSelection(null)
        setViewMode('after')
        setFocusEdits(false)
      } catch (cause) {
        if (isAbortError(cause) || controller.signal.aborted) return
        setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        if (loadController.current === controller) {
          loadController.current = null
          setLoading(false)
        }
      }
    },
    [loadSession],
  )

  useEffect(() => {
    if (!isTauri) return
    const loadSessions = async () => {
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
        setSessionsLoading(false)
      }
    }
    void loadSessions()
  }, [isTauri])

  useEffect(() => {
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
              : createDemoRequest,
      )
    })
  }, [load])

  const openFile = useCallback(async () => {
    const path = await pickSessionFile()
    if (!path) return
    await load(() => createSessionRequest(path, detectSource(path), sessions))
  }, [load, sessions])

  const openSession = useCallback(
    (key: string) => {
      const source = sessionKeySource(key)
      const id = sessionKeyId(key)
      if (source === 'codex') {
        void load(() => createCodexSessionRequest(id, sessions), key)
        return
      }
      if (source === 'opencode' || source === null) {
        void load(() => createOpencodeSessionRequest(id), key)
      }
    },
    [load, sessions],
  )

  const currentSessionKey = player.session
    ? activeSessionKey ?? sessionKey(player.session)
    : null
  const currentSessionFavorite = currentSessionKey
    ? favorites.has(currentSessionKey)
    : false

  const replay = player.replay
  const focusTimeline = useMemo(
    () =>
      replay
        ? buildFocusTimeline(replay.steps, changeIndices(replay.steps))
        : EMPTY_FOCUS_TIMELINE,
    [replay],
  )
  const hasEdits = focusTimeline.segments.length > 0
  const focusMode = focusEdits && hasEdits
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
  const visibleCount = focusMode
    ? focusFrontier
      ? focusFrontier.segmentIndex + 1
      : 0
    : frontierIndex + 1

  const files = useMemo(() => {
    if (!replay) return new Map<string, string>()
    const base = filesAt(replay, activeIndex < 0 ? 0 : activeIndex)
    if (activeStep?.seed) {
      base.set(activeStep.seed.path, activeStep.seed.content)
    }
    if (activeStep?.fsDelta) {
      applyFsDelta(base, activeStep.fsDelta)
    }
    if (activeStep?.fs) {
      const delta = deltaFileForPath(activeStep.fsDelta, activeStep.fs.path)
      const before = delta ? (delta.before ?? '') : activeStep.fs.before
      const after = delta ? (delta.after ?? '') : activeStep.fs.after
      const settled = fraction >= 1 || (!player.playing && fraction === 0)
      const content = settled ? after : typedContent(before, after, fraction)
      base.set(activeStep.fs.path, content)
    }
    return base
  }, [replay, activeIndex, activeStep, fraction, player.playing])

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
  const [stepJumpToken, setStepJumpToken] = useState(0)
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

  useEffect(() => {
    if (!replay) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return
      if (event.target instanceof Element && event.target.closest('[aria-modal="true"]')) return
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
  }, [replay, moveStep, toggle, toggleFocusEdits])

  return (
    <div className="app">
      <header className="app-header">
        <div className="brand">
          Rewind <span className="version">MVP</span>
        </div>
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
        />
        <div className="session-meta">
          {player.session ? (
            <>
              <span className="session-heading">
                {currentSessionKey ? (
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
                {player.session.directory ? ` · ${player.session.directory}` : ''}
              </span>
            </>
          ) : (
            <span className="session-source">сессия не загружена</span>
          )}
        </div>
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
      </header>

      <UpdateBanner update={appUpdate} />

      <TransportBar
        time={player.time}
        frontierTime={player.frontierTime}
        totalMs={player.totalMs}
        playing={player.playing}
        speed={player.speed}
        disabled={!replay}
        stepPosition={stepPosition}
        canPrevStep={canPrevStep}
        canNextStep={canNextStep}
        focusAvailable={hasEdits}
        focusActive={focusMode}
        onToggleFocus={toggleFocusEdits}
        stepMode={player.stepMode}
        stepAvailable={Boolean(replay && replay.steps.length > 0)}
        onToggleStep={player.toggleStepMode}
        onToggle={player.toggle}
        onRestart={player.restart}
        onSeek={player.seek}
        onRetroSeek={seekRetrospective}
        onSpeed={player.setSpeed}
        onPrevStep={() => moveStep(-1)}
        onNextStep={() => moveStep(1)}
      />

      {error ? <div className="error-banner">{error}</div> : null}

      <main className="workspace">
        <ChatPanel
          key={`${renderEpoch}:${focusMode ? 'edits' : 'all'}`}
          rows={rows}
          activeIndex={activeIndex}
          visibleCount={visibleCount}
          time={chatTime}
          playing={player.playing}
          emptyHint={focusMode ? 'В сессии нет правок.' : 'Нажмите Play, чтобы начать.'}
          onStepSelect={selectStep}
          stepJumpToken={stepJumpToken}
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
            onSelect={(path) => setSelection({ path, autoPath })}
          />
          {!player.session ? (
            <div className="onboarding">
              <h2>Воспроизведите сессию агента</h2>
              <p>
                Загрузите лог opencode, Codex, Claude Code или универсальный JSON и посмотрите, как
                код писался шаг за шагом.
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
