export type BashMutation =
  | { kind: 'delete'; paths: string[]; recursive?: boolean }
  | { kind: 'move'; from: string; to: string }
  | { kind: 'write'; path: string; content: string }
  | { kind: 'copy'; from: string; to: string }
  | { kind: 'sed'; path: string; pattern: string; replacement: string; global: boolean }
  | { kind: 'restore'; paths: string[] }

const UNSAFE_PATH = /[*?[\]$`~;|<>()&{}!#]/

interface ParsedArgs {
  paths: string[]
  flags: Set<string>
}

function isLiteralPath(token: string): boolean {
  if (token.length === 0) return false
  if (token.startsWith('-')) return false
  return !UNSAFE_PATH.test(token)
}

function isDirectoryTarget(path: string): boolean {
  return path === '.' || path === '..' || path.endsWith('/') || path.endsWith('\\')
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
  const flags = new Set<string>()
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
        flags.add(letter)
      }
      continue
    }
    if (!isLiteralPath(arg)) return null
    paths.push(arg)
  }

  return { paths, flags }
}

const RM_FLAGS = new Set(['f', 'r', 'R'])
const MV_FLAGS = new Set(['f', 'n'])
const CP_FLAGS = new Set(['f', 'p'])

const SED_SCRIPT = /^s\/([^/]*)\/([^/]*)\/(g?)$/
const SED_PATTERN_UNSAFE = /[\\.[\]^$*+?(){}|]/
const SED_REPLACEMENT_UNSAFE = /[\\&]/

function deleteMutation(parsed: ParsedArgs): BashMutation {
  const recursive = parsed.flags.has('r') || parsed.flags.has('R')
  return recursive
    ? { kind: 'delete', paths: parsed.paths, recursive: true }
    : { kind: 'delete', paths: parsed.paths }
}

function parseSed(args: string[]): BashMutation | null {
  if (args.length !== 3) return null
  const [flag, script, path] = args
  if (flag !== '-i') return null
  if (!isLiteralPath(path)) return null

  const match = script.match(SED_SCRIPT)
  if (!match) return null

  const [, pattern, replacement, globalFlag] = match
  if (pattern.length === 0) return null
  if (SED_PATTERN_UNSAFE.test(pattern)) return null
  if (SED_REPLACEMENT_UNSAFE.test(replacement)) return null

  return {
    kind: 'sed',
    path,
    pattern,
    replacement,
    global: globalFlag === 'g',
  }
}

function parseCopy(args: string[]): BashMutation | null {
  const parsed = splitFlags(args, CP_FLAGS)
  if (!parsed || parsed.paths.length !== 2) return null
  const [from, to] = parsed.paths
  if (from === to) return null
  if (isDirectoryTarget(from) || isDirectoryTarget(to)) return null
  return { kind: 'copy', from, to }
}

function parseRestore(args: string[]): BashMutation | null {
  const index = args[0] === '--' ? 1 : 0
  if (args.length - index !== 1) return null
  const path = args[index]
  if (!isLiteralPath(path) || isDirectoryTarget(path)) return null
  return { kind: 'restore', paths: [path] }
}

function parsePathCommand(tokens: string[]): BashMutation | null {
  const [command, ...args] = tokens

  if (command === 'rm') {
    const parsed = splitFlags(args, RM_FLAGS)
    if (!parsed || parsed.paths.length === 0) return null
    return deleteMutation(parsed)
  }

  if (command === 'mv') {
    const parsed = splitFlags(args, MV_FLAGS)
    if (!parsed || parsed.paths.length !== 2) return null
    const [from, to] = parsed.paths
    if (from === to) return null
    return { kind: 'move', from, to }
  }

  if (command === 'cp') {
    return parseCopy(args)
  }

  if (command === 'sed') {
    return parseSed(args)
  }

  if (command === 'git' && (args[0] === 'rm' || args[0] === 'mv')) {
    const subcommand = args[0]
    const parsed = splitFlags(args.slice(1), subcommand === 'rm' ? RM_FLAGS : MV_FLAGS)
    if (!parsed) return null
    if (subcommand === 'rm') {
      if (parsed.paths.length === 0) return null
      return deleteMutation(parsed)
    }
    if (parsed.paths.length !== 2) return null
    const [from, to] = parsed.paths
    if (from === to) return null
    return { kind: 'move', from, to }
  }

  if (command === 'git' && args[0] === 'checkout') {
    const rest = args.slice(1)
    if (rest.length !== 2 || rest[0] !== '--') return null
    return parseRestore([rest[1]])
  }

  if (command === 'git' && args[0] === 'restore') {
    return parseRestore(args.slice(1))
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
