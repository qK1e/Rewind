import { describe, expect, it } from 'vitest'
import { parseSessionText } from '../adapters/generic'
import { mapTool } from '../adapters/tools'

describe('mapTool MultiEdit', () => {
  it('maps ordered edits to multi_edit', () => {
    expect(
      mapTool('MultiEdit', {
        file_path: 'src/a.ts',
        edits: [
          { old_string: 'a', new_string: 'b' },
          { old_string: 'c', new_string: 'd', replace_all: true },
        ],
      }),
    ).toEqual({
      name: 'multi_edit',
      path: 'src/a.ts',
      edits: [
        { oldString: 'a', newString: 'b', replaceAll: false },
        { oldString: 'c', newString: 'd', replaceAll: true },
      ],
    })
  })

  it('accepts camelCase input and empty edits', () => {
    expect(mapTool('multi_edit', { filePath: 'a.ts' })).toEqual({
      name: 'multi_edit',
      path: 'a.ts',
      edits: [],
    })
  })
})

describe('generic multi_edit', () => {
  it('reads multi_edit tool calls from session.v1', () => {    const session = parseSessionText(
      JSON.stringify({
        events: [
          {
            kind: 'tool',
            id: 'event-1',
            ts: 1,
            callId: 'call-1',
            status: 'completed',
            tool: {
              name: 'multi_edit',
              path: 'src/a.ts',
              edits: [
                { oldString: 'a', newString: 'b', replaceAll: false },
                { oldString: 'c', newString: 'd', replaceAll: true },
              ],
            },
          },
        ],
      }),
    )

    const event = session.events[0]
    expect(event.kind).toBe('tool')
    if (event.kind === 'tool') {
      expect(event.tool).toEqual({
        name: 'multi_edit',
        path: 'src/a.ts',
        edits: [
          { oldString: 'a', newString: 'b', replaceAll: false },
          { oldString: 'c', newString: 'd', replaceAll: true },
        ],
      })
    }
  })
})

describe('NotebookEdit', () => {
  it('maps a Claude NotebookEdit call', () => {
    expect(
      mapTool('NotebookEdit', {
        notebook_path: 'analysis.ipynb',
        cell_id: 'cell-1',
        cell_type: 'code',
        edit_mode: 'replace',
        new_source: 'print(1)',
      }),
    ).toEqual({
      name: 'notebook_edit',
      path: 'analysis.ipynb',
      cellId: 'cell-1',
      cellType: 'code',
      editMode: 'replace',
      newSource: 'print(1)',
      oldSource: undefined,
    })
  })

  it('defaults an unknown edit mode to replace', () => {
    expect(mapTool('NotebookEdit', { notebook_path: 'a.ipynb', edit_mode: 'unknown' })).toMatchObject(
      { name: 'notebook_edit', editMode: 'replace' },
    )
  })

  it('reads notebook_edit from session.v1', () => {
    const session = parseSessionText(
      JSON.stringify({
        events: [
          {
            kind: 'tool',
            id: 'event-1',
            ts: 1,
            status: 'completed',
            tool: {
              name: 'notebook_edit',
              path: 'analysis.ipynb',
              cellId: 'cell-1',
              editMode: 'delete',
              oldSource: 'print(1)',
            },
          },
        ],
      }),
    )

    const event = session.events[0]
    expect(event.kind === 'tool' && event.tool).toEqual({
      name: 'notebook_edit',
      path: 'analysis.ipynb',
      cellId: 'cell-1',
      cellType: undefined,
      editMode: 'delete',
      newSource: undefined,
      oldSource: 'print(1)',
    })
  })
})
