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
  it('reads multi_edit tool calls from session.v1', () => {
    const session = parseSessionText(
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
