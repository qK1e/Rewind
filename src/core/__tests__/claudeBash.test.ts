import { describe, expect, it } from 'vitest'
import { parseBashMutation } from '../adapters/claudeBash'

describe('parseBashMutation', () => {
  it('parses rm and git rm deletions', () => {
    expect(parseBashMutation('rm notes.txt')).toEqual({ kind: 'delete', paths: ['notes.txt'] })
    expect(parseBashMutation('rm -f a.txt b.txt')).toEqual({
      kind: 'delete',
      paths: ['a.txt', 'b.txt'],
    })
    expect(parseBashMutation("git rm -f 'old file.txt'")).toEqual({
      kind: 'delete',
      paths: ['old file.txt'],
    })
  })

  it('parses mv and git mv moves', () => {
    expect(parseBashMutation('mv a.ts b.ts')).toEqual({
      kind: 'move',
      from: 'a.ts',
      to: 'b.ts',
    })
    expect(parseBashMutation('git mv src/app.ts src/main.ts')).toEqual({
      kind: 'move',
      from: 'src/app.ts',
      to: 'src/main.ts',
    })
  })

  it('parses a heredoc write with the redirect first', () => {
    expect(parseBashMutation("cat > notes.md <<'EOF'\n# Notes\n\nBody\nEOF")).toEqual({
      kind: 'write',
      path: 'notes.md',
      content: '# Notes\n\nBody\n',
    })
  })

  it('parses a heredoc write with the redirect last', () => {
    expect(parseBashMutation("cat <<'EOF' > notes.md\nhello\nEOF")).toEqual({
      kind: 'write',
      path: 'notes.md',
      content: 'hello\n',
    })
  })

  it('parses an unquoted heredoc delimiter', () => {
    expect(parseBashMutation('cat > notes.md << EOF\ntext\nEOF')).toEqual({
      kind: 'write',
      path: 'notes.md',
      content: 'text\n',
    })
  })

  it('strips leading tabs for <<- heredocs', () => {
    expect(parseBashMutation("cat > make.sh <<-'EOF'\n\techo hi\n\tEOF")).toEqual({
      kind: 'write',
      path: 'make.sh',
      content: 'echo hi\n',
    })
  })

  it('rejects globs, variables and quoted expansions', () => {
    expect(parseBashMutation('rm *.log')).toBeNull()
    expect(parseBashMutation('rm "$f"')).toBeNull()
    expect(parseBashMutation('rm ${dir}/a.txt')).toBeNull()
    expect(parseBashMutation('rm `pwd`/a.txt')).toBeNull()
    expect(parseBashMutation('rm ~/a.txt')).toBeNull()
  })

  it('rejects compound commands and pipelines', () => {
    expect(parseBashMutation('cd x && rm a')).toBeNull()
    expect(parseBashMutation('rm a; rm b')).toBeNull()
    expect(parseBashMutation('rm a | tee log')).toBeNull()
    expect(parseBashMutation('rm a > out')).toBeNull()
    expect(parseBashMutation('rm a\nrm b')).toBeNull()
  })

  it('rejects other commands', () => {
    expect(parseBashMutation('cat a | tee b')).toBeNull()
    expect(parseBashMutation("sed -i 's/a/b/' src/app.ts")).toBeNull()
    expect(parseBashMutation('find . -delete')).toBeNull()
    expect(parseBashMutation('echo hi > a')).toBeNull()
    expect(parseBashMutation('git rm --cached a')).toBeNull()
    expect(parseBashMutation('rm -rf')).toBeNull()
    expect(parseBashMutation('')).toBeNull()
  })

  it('rejects unterminated heredocs and commands after them', () => {
    expect(parseBashMutation("cat > file <<'EOF'\nbody\n")).toBeNull()
    expect(parseBashMutation("cat > file <<'EOF'\nbody\nEOF\nrm a")).toBeNull()
  })
})
