import { describe, expect, it } from 'vitest'
import { createClaudeDemoSession, analysisAfter, analysisBefore } from '../demo/claudeDemo'
import { buildReplay, sessionChangeIndices } from '../engine/replay'

describe('Claude demo session', () => {
  const session = createClaudeDemoSession()
  const replay = buildReplay(session)
  const finalFiles = replay.finalFiles

  it('comes from the Claude adapter with reconstructed deltas', () => {
    expect(session.source).toBe('claude')
    expect(session.title).toContain('configurable step')
    expect(session.fsDeltas?.map((delta) => delta.files[0].kind)).toEqual([
      'modify',
      'modify',
      'create',
      'delete',
      'create',
      'create',
      'delete',
      'create',
      'modify',
      'create',
    ])
  })

  it('replays without conflicts and seeds the read file', () => {
    expect(replay.steps.some((step) => step.conflict)).toBe(false)
    const readStep = replay.steps.find(
      (step) => step.event.kind === 'tool' && step.event.callId === 'cd-read',
    )
    expect(readStep?.seed?.path).toBe('C:/work/claude-demo/src/Counter.tsx')
    expect(readStep?.seed?.content).toContain('export function Counter()')
  })

  it('contains all edit kinds in change navigation', () => {
    const changed = sessionChangeIndices(replay.steps)
    expect(changed).toHaveLength(11)
    const names = changed.map((index) => replay.steps[index].event).flatMap((event) =>
      event.kind === 'tool' ? [event.tool.name] : [],
    )
    expect(names).toEqual([
      'edit_file',
      'multi_edit',
      'write_file',
      'bash',
      'notebook_edit',
      'write_file',
      'write_file',
      'bash',
      'bash',
      'bash',
      'bash',
    ])
  })

  it('removes the snapshot deleted from Bash', () => {
    const snapshot = replay.steps.find(
      (step) => step.event.kind === 'tool' && step.event.callId === 'cd-rm',
    )
    expect(snapshot?.fsDelta?.files[0]).toMatchObject({
      path: 'C:/work/claude-demo/src/Counter.snapshot.tsx',
      kind: 'delete',
    })
  })

  it('removes the legacy directory recursively', () => {
    const legacy = replay.steps.find(
      (step) => step.event.kind === 'tool' && step.event.callId === 'cd-rm-legacy',
    )
    expect(legacy?.fsDelta?.files.map((file) => file.path).sort()).toEqual([
      'C:/work/claude-demo/src/legacy/Counter.legacy.tsx',
      'C:/work/claude-demo/src/legacy/config.ts',
    ])
    expect(finalFiles.has('C:/work/claude-demo/src/legacy/Counter.legacy.tsx')).toBe(false)
    expect(finalFiles.has('C:/work/claude-demo/src/legacy/config.ts')).toBe(false)
  })

  it('copies and renames the component with cp and sed', () => {
    const copy = replay.steps.find(
      (step) => step.event.kind === 'tool' && step.event.callId === 'cd-cp',
    )
    expect(copy?.fsDelta?.files[0]).toMatchObject({
      path: 'C:/work/claude-demo/src/CounterCopy.tsx',
      kind: 'create',
    })

    const sed = replay.steps.find(
      (step) => step.event.kind === 'tool' && step.event.callId === 'cd-sed',
    )
    expect(sed?.fsDelta?.files[0]).toMatchObject({
      path: 'C:/work/claude-demo/src/CounterCopy.tsx',
      kind: 'modify',
    })

    const copied = finalFiles.get('C:/work/claude-demo/src/CounterCopy.tsx') ?? ''
    expect(copied).toContain('export function CounterCopy({ step = 1 }: CounterCopyProps)')
    expect(copied).not.toContain('export function Counter(')
  })

  it('restores the deleted snapshot with git restore', () => {
    const restore = replay.steps.find(
      (step) => step.event.kind === 'tool' && step.event.callId === 'cd-restore',
    )
    expect(restore?.fsDelta?.files[0]).toMatchObject({
      path: 'C:/work/claude-demo/src/Counter.snapshot.tsx',
      kind: 'create',
      after: "export const counterSnapshot = 'Count is 1'\n",
    })
    expect(finalFiles.get('C:/work/claude-demo/src/Counter.snapshot.tsx')).toBe(
      "export const counterSnapshot = 'Count is 1'\n",
    )
  })

  it('keeps the NotebookEdit cell sources', () => {
    const notebook = replay.steps.find(
      (step) => step.event.kind === 'tool' && step.event.callId === 'cd-notebook',
    )
    expect(notebook?.event.kind === 'tool' && notebook.event.tool).toMatchObject({
      name: 'notebook_edit',
      path: 'C:/work/claude-demo/notebooks/analysis.ipynb',
      cellId: 'cell-analysis',
      editMode: 'replace',
      oldSource: analysisBefore,
      newSource: analysisAfter,
    })
  })

  it('ends with the edited component and the new test', () => {
    const counter = finalFiles.get('C:/work/claude-demo/src/Counter.tsx') ?? ''
    expect(counter).toContain('export function Counter({ step = 1 }: CounterProps)')
    expect(counter).toContain('setCount((value) => value + step)')
    expect(counter).toContain('Count is {count} (step {step})')

    const test = finalFiles.get('C:/work/claude-demo/src/Counter.test.tsx') ?? ''
    expect(test).toContain('render(<Counter step={2} />)')
  })
})
