export type BashMutation =
  | { kind: 'delete'; paths: string[] }
  | { kind: 'move'; from: string; to: string }
  | { kind: 'write'; path: string; content: string }

const UNSAFE_PATH = /[*?[\]$`~;|<>()&{}!#]/

interface ParsedArgs {
  paths: string[]
}

function isLiteralPath(token: string): boolean {
  if (token.length === 0) return false
  if (token.startsWith('-')) return false
  return !UNSAFE_PATH.test(token)
}

export function tokenizeBashCommand(command: string): string[] | null {
  const tokens: string[] = []
  let current = ''
  let started = false
  let index = 0

  const push = () => {
    if (!started) return
    tokens.push(current)
    current = ''
    started = false
  }

  while (index < command.length) {
    const char = command[index]

    if (char === ' ' || char === '\t' || char === '\r' || char === '\n') {
      push()
      index += 1
      continue
    }

    if (char === "'") {
      const end = command.indexOf("'", index + 1)
      if (end < 0) return null
      current += command.slice(index + 1, end)
      started = true
      index = end + 1
      continue
    }

    if (char === '"') {
      index += 1
      let closed = false
      while (index < command.length) {
        const next = command[index]
        if (next === '\\' && index + 1 < command.length) {
          current += command[index + 1]
          index += 2
          continue
        }
        if (next === '"') {
          closed = true
          index += 1
          break
        }
        current += next
        index += 1
      }
      if (!closed) return null
      started = true
      continue
    }

    if (char === '\\') {
      if (index + 1 >= command.length) return null
      current += command[index + 1]
      started = true
      index += 2
      continue
    }

    current += char
    started = true
    index += 1
  }

  push()
  return tokens
}

function splitFlags(args: string[], allowed: ReadonlySet<string>): ParsedArgs | null {
  const paths: string[] = []
  let endOfFlags = false

  for (const arg of args) {
    if (!endOfFlags && arg === '--') {
      endOfFlags = true
      continue
    }
    if (!endOfFlags && arg.startsWith('-')) {
      const letters = arg.slice(1)
      if (letters.length === 0) return null
      for (const letter of letters) {
        if (!allowed.has(letter)) return null
      }
      continue
    }
    if (!isLiteralPath(arg)) return null
    paths.push(arg)
  }

  return { paths }
}

const RM_FLAGS = new Set(['f', 'r', 'R'])
const MV_FLAGS = new Set(['f', 'n'])

function parsePathCommand(tokens: string[]): BashMutation | null {
  const [command, ...args] = tokens

  if (command === 'rm') {
    const parsed = splitFlags(args, RM_FLAGS)
    if (!parsed || parsed.paths.length === 0) return null
    return { kind: 'delete', paths: parsed.paths }
  }

  if (command === 'mv') {
    const parsed = splitFlags(args, MV_FLAGS)
    if (!parsed || parsed.paths.length !== 2) return null
    const [from, to] = parsed.paths
    if (from === to) return null
    return { kind: 'move', from, to }
  }

  if (command === 'git' && (args[0] === 'rm' || args[0] === 'mv')) {
    const subcommand = args[0]
    const parsed = splitFlags(args.slice(1), subcommand === 'rm' ? RM_FLAGS : MV_FLAGS)
    if (!parsed) return null
    if (subcommand === 'rm') {
      if (parsed.paths.length === 0) return null
      return { kind: 'delete', paths: parsed.paths }
    }
    if (parsed.paths.length !== 2) return null
    const [from, to] = parsed.paths
    if (from === to) return null
    return { kind: 'move', from, to }
  }

  return null
}

interface HeredocHeader {
  path: string
  delimiter: string
  stripTabs: boolean
}

const HEREDOC_DELIMITER = "(?:'([^']+)'|\"([^\"]+)\"|([A-Za-z0-9_]+))"
const HEREDOC_WRITE_FIRST = new RegExp(
  `^cat\\s+>\\s*(\\S+)\\s+<<(-?)\\s*${HEREDOC_DELIMITER}\\s*$`,
)
const HEREDOC_REDIRECT_LAST = new RegExp(
  `^cat\\s+<<(-?)\\s*${HEREDOC_DELIMITER}\\s+>\\s*(\\S+)\\s*$`,
)

function isLiteralRedirectPath(path: string): boolean {
  return isLiteralPath(path) && !path.includes('"') && !path.includes("'")
}

function parseHeredocHeader(line: string): HeredocHeader | null {
  const first = line.trim().match(HEREDOC_WRITE_FIRST)
  if (first) {
    const path = first[1]
    const delimiter = first[3] ?? first[4] ?? first[5]
    if (!path || !delimiter || !isLiteralRedirectPath(path)) return null
    return { path, delimiter, stripTabs: first[2] === '-' }
  }

  const last = line.trim().match(HEREDOC_REDIRECT_LAST)
  if (last) {
    const path = last[5]
    const delimiter = last[2] ?? last[3] ?? last[4]
    if (!path || !delimiter || !isLiteralRedirectPath(path)) return null
    return { path, delimiter, stripTabs: last[1] === '-' }
  }

  return null
}

function parseHeredocWrite(command: string): BashMutation | null {
  const normalized = command.replace(/\r\n/g, '\n')
  const lines = normalized.split('\n')
  if (lines.length < 2) return null

  const header = parseHeredocHeader(lines[0])
  if (!header) return null

  const body: string[] = []
  let terminated = false
  let index = 1

  for (; index < lines.length; index += 1) {
    const line = header.stripTabs ? lines[index].replace(/^\t+/, '') : lines[index]
    if (line === header.delimiter) {
      terminated = true
      break
    }
    body.push(header.stripTabs ? lines[index].replace(/^\t+/, '') : lines[index])
  }

  if (!terminated) return null
  if (lines.slice(index + 1).some((line) => line.trim().length > 0)) return null

  return {
    kind: 'write',
    path: header.path,
    content: body.length > 0 ? `${body.join('\n')}\n` : '',
  }
}

export function parseBashMutation(command: string): BashMutation | null {
  if (!command.trim()) return null

  const heredoc = parseHeredocWrite(command)
  if (heredoc) return heredoc
  if (command.includes('\n')) return null

  const tokens = tokenizeBashCommand(command)
  if (!tokens || tokens.length === 0) return null

  return parsePathCommand(tokens)
}
