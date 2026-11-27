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
import { buildUnifiedDiff, changedLineNumbers, unifiedDiffStats } from './lib/diff'
import { isAbortError, prepare } from './core/pipeline/client'
import type { PrepareRequest } from './core/pipeline/protocol'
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
import { sessionSourceLabel } from './lib/sessionList'

const TerminalPanel = lazy(() =>
  import('./components/TerminalPanel').then((module) => ({ default: module.TerminalPanel })),
)

const NO_CHANGED_LINES: number[] = []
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
  const [sessions, setSessions] = useState<SessionMeta[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selection, setSelection] = useState<{ path: string; autoPath: string | null } | null>(
    null,
  )
  const [viewMode, setViewMode] = useState<FileViewMode>('after')
  const [renderEpoch, setRenderEpoch] = useState(0)
  const demoRequested = useRef(false)
  const loadController = useRef<AbortController | null>(null)
  const isTauri = isTauriRuntime()

  const load = useCallback(
    async (request: () => PrepareRequest | Promise<PrepareRequest>) => {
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
        setRenderEpoch((epoch) => epoch + 1)
        setSelection(null)
        setViewMode('after')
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
        void load(() => createCodexSessionRequest(id, sessions))
        return
      }
      if (source === 'opencode' || source === null) {
        void load(() => createOpencodeSessionRequest(id))
      }
    },
    [load, sessions],
  )

  const replay = player.replay
  const activeIndex = replay ? activeStepIndex(replay.steps, player.time) : -1
  const frontierIndex = replay ? activeStepIndex(replay.steps, player.frontierTime) : -1
  const activeStep = replay && activeIndex >= 0 ? replay.steps[activeIndex] : null
  const fraction = activeStep ? revealFraction(activeStep, player.time) : 0
  const stepPosition =
    replay && activeIndex >= 0
      ? { current: activeIndex + 1, total: replay.steps.length }
      : null
  const previousStep = replay ? adjacentStepIndex(replay.steps, activeIndex, -1) : null
  const nextStep = replay ? adjacentStepIndex(replay.steps, activeIndex, 1) : null
  const activeIndexRef = useRef(activeIndex)
  useEffect(() => {
    activeIndexRef.current = activeIndex
  }, [activeIndex])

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
        ? revealFraction(bashStep, player.time)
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
  const patchPath =
    patchCandidates.find((path) => files.has(path)) ?? patchCandidates[0] ?? null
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
  const displayPath =
    selectedPath ??
    (autoVisible
      ? autoPath
      : (patchPath ??
        filePaths.find((path) => files.has(path)) ??
        patchCandidates[0] ??
        filePaths[0] ??
        null))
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
  const patchOnly = Boolean(
    patch && !activeDelta && !(activeStep?.fs && activeStep.fs.path === displayPath),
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

  const { pause, seekActive, seekStep, toggle } = player
  const [stepJumpToken, setStepJumpToken] = useState(0)
  const bumpStepJump = useCallback(() => setStepJumpToken((token) => token + 1), [])

  const jumpToChange = useCallback(
    (index: number | null, resetSelection: boolean) => {
      if (!replay || index === null) return
      const step = replay.steps[index]
      pause()
      seekActive(step.startMs)
      bumpStepJump()
      if (resetSelection) setSelection(null)
    },
    [replay, pause, seekActive, bumpStepJump],
  )

  const jumpToStep = useCallback(
    (index: number | null) => {
      if (!replay || index === null) return
      pause()
      seekStep(replay.steps[index].startMs)
      bumpStepJump()
    },
    [replay, pause, seekStep, bumpStepJump],
  )

  const selectStep = useCallback(
    (index: number | null) => {
      if (!replay || index === null) return
      pause()
      seekActive(replay.steps[index].startMs)
    },
    [replay, pause, seekActive],
  )

  useEffect(() => {
    if (!replay) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return
      if (event.target instanceof Element && event.target.closest('[aria-modal="true"]')) return
      if (isEditableTarget(event.target)) return

      if (event.code === 'Space') {
        event.preventDefault()
        toggle()
        return
      }

      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return

      const direction = event.key === 'ArrowLeft' ? -1 : 1
      const index = adjacentStepIndex(replay.steps, activeIndexRef.current, direction)
      if (index === null) return

      event.preventDefault()
      pause()
      seekStep(replay.steps[index].startMs)
      bumpStepJump()
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [replay, pause, seekStep, toggle, bumpStepJump])

  return (
    <div className="app">
      <header className="app-header">
        <div className="brand">
          ReviewViewer <span className="version">MVP</span>
        </div>
        <SessionPicker
          sessions={sessions}
          isTauri={isTauri}
          loading={loading}
          onDemo={() => load(createDemoRequest)}
          onOpenFile={openFile}
          onSelectSession={openSession}
        />
        <div className="session-meta">
          {player.session ? (
            <>
              <span className="session-title" data-testid="session-title">
                {player.session.title}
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
      </header>

      <TransportBar
        time={player.time}
        frontierTime={player.frontierTime}
        totalMs={player.totalMs}
        playing={player.playing}
        speed={player.speed}
        disabled={!replay}
        stepPosition={stepPosition}
        canPrevStep={previousStep !== null}
        canNextStep={nextStep !== null}
        onToggle={player.toggle}
        onRestart={player.restart}
        onSeek={player.seek}
        onRetroSeek={player.seekRetro}
        onSpeed={player.setSpeed}
        onPrevStep={() => jumpToStep(previousStep)}
        onNextStep={() => jumpToStep(nextStep)}
      />

      {error ? <div className="error-banner">{error}</div> : null}

      <main className="workspace">
        <ChatPanel
          key={renderEpoch}
          steps={replay?.steps ?? []}
          activeIndex={activeIndex}
          visibleIndex={frontierIndex}
          time={player.time}
          playing={player.playing}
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
                contentAvailable={!patchOnly}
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
