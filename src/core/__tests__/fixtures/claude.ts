const TS = '2026-11-24T09:00:01.000Z'

export function claudeUser(text: string, cwd = '/work/app'): unknown {
  return {
    type: 'user',
    sessionId: 'claude-session',
    cwd,
    uuid: 'u-user',
    timestamp: TS,
    message: { role: 'user', content: text },
  }
}

export function claudeToolUse(
  callId: string,
  name: string,
  input: Record<string, unknown>,
  cwd?: string,
): unknown {
  return {
    type: 'assistant',
    uuid: `a-${callId}`,
    timestamp: TS,
    ...(cwd ? { cwd } : {}),
    message: {
      role: 'assistant',
      content: [{ type: 'tool_use', id: callId, name, input }],
    },
  }
}

export function claudeToolResult(
  callId: string,
  toolUseResult: unknown,
  options: { isError?: boolean; extraResults?: number; text?: string } = {},
): unknown {
  const results = [
    {
      type: 'tool_result',
      tool_use_id: callId,
      content: options.text ?? 'ok',
      ...(options.isError ? { is_error: true } : {}),
    },
    ...Array.from({ length: options.extraResults ?? 0 }, (_, index) => ({
      type: 'tool_result',
      tool_use_id: `${callId}-extra-${index}`,
      content: 'ok',
    })),
  ]
  return {
    type: 'user',
    uuid: `u-${callId}`,
    timestamp: TS,
    message: { role: 'user', content: results },
    ...(toolUseResult === undefined ? {} : { toolUseResult }),
  }
}

export function claudeReadResult(content: string, overrides: Record<string, unknown> = {}): unknown {
  const lines = content === '' ? 0 : content.replace(/\n$/, '').split('\n').length
  return {
    type: 'text',
    file: {
      filePath: '/work/app/src/a.ts',
      content,
      numLines: lines,
      startLine: 1,
      totalLines: lines,
      ...overrides,
    },
  }
}
