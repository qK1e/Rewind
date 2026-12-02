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

  it('marks recursive rm and git rm deletions', () => {
    expect(parseBashMutation('rm -r src')).toEqual({
      kind: 'delete',
      paths: ['src'],
      recursive: true,
    })
    expect(parseBashMutation('rm -rf src')).toEqual({
      kind: 'delete',
      paths: ['src'],
      recursive: true,
    })
    expect(parseBashMutation('rm -R src')).toEqual({
      kind: 'delete',
      paths: ['src'],
      recursive: true,
    })
    expect(parseBashMutation('git rm -r src')).toEqual({
      kind: 'delete',
      paths: ['src'],
      recursive: true,
    })
    expect(parseBashMutation('git rm -rf src')).toEqual({
      kind: 'delete',
      paths: ['src'],
      recursive: true,
    })
  })

  it('parses cp of a single literal file', () => {
    expect(parseBashMutation('cp src/a.ts src/b.ts')).toEqual({
      kind: 'copy',
      from: 'src/a.ts',
      to: 'src/b.ts',
    })
    expect(parseBashMutation('cp -f src/a.ts src/b.ts')).toEqual({
      kind: 'copy',
      from: 'src/a.ts',
      to: 'src/b.ts',
    })
    expect(parseBashMutation("cp -p 'old file.txt' 'new file.txt'")).toEqual({
      kind: 'copy',
      from: 'old file.txt',
      to: 'new file.txt',
    })
  })

  it('rejects directory, glob and multi-source copies', () => {
    expect(parseBashMutation('cp -r src backup')).toBeNull()
    expect(parseBashMutation('cp -R src backup')).toBeNull()
    expect(parseBashMutation('cp *.ts backup')).toBeNull()
    expect(parseBashMutation('cp src/a.ts backup/')).toBeNull()
    expect(parseBashMutation('cp src/ backup')).toBeNull()
    expect(parseBashMutation('cp src/a.ts src/a.ts')).toBeNull()
    expect(parseBashMutation('cp a.ts b.ts c.ts')).toBeNull()
    expect(parseBashMutation('cp src/a.ts')).toBeNull()
  })

  it('parses a literal sed -i substitution', () => {
    expect(parseBashMutation("sed -i 's/foo/bar/g' notes.txt")).toEqual({
      kind: 'sed',
      path: 'notes.txt',
      pattern: 'foo',
      replacement: 'bar',
      global: true,
    })
    expect(parseBashMutation("sed -i 's/foo/bar/' notes.txt")).toEqual({
      kind: 'sed',
      path: 'notes.txt',
      pattern: 'foo',
      replacement: 'bar',
      global: false,
    })
  })

  it('rejects unsafe or non-literal sed scripts', () => {
    expect(parseBashMutation("sed -i -E 's/[0-9]+/N/g' src/app.ts")).toBeNull()
    expect(parseBashMutation("sed -i '/start/,/end/d' notes.txt")).toBeNull()
    expect(parseBashMutation("sed -i.bak 's/a/b/' notes.txt")).toBeNull()
    expect(parseBashMutation("sed -i -e 's/a/b/' notes.txt")).toBeNull()
    expect(parseBashMutation("sed -n -i 's/a/b/' notes.txt")).toBeNull()
    expect(parseBashMutation("sed -i 's/a\\/b/c/' notes.txt")).toBeNull()
    expect(parseBashMutation("sed -i 's/a/b\\/c/' notes.txt")).toBeNull()
    expect(parseBashMutation("sed -i 's/a/b&c/' notes.txt")).toBeNull()
    expect(parseBashMutation("sed -i 's/a\\tb/c/' notes.txt")).toBeNull()
    expect(parseBashMutation("sed -i 's//x/' notes.txt")).toBeNull()
    expect(parseBashMutation("sed -i 's/a/b/2' notes.txt")).toBeNull()
  })

  it('parses git checkout and git restore of one literal path', () => {
    expect(parseBashMutation('git restore src/app.ts')).toEqual({
      kind: 'restore',
      paths: ['src/app.ts'],
    })
    expect(parseBashMutation('git restore -- src/app.ts')).toEqual({
      kind: 'restore',
      paths: ['src/app.ts'],
    })
    expect(parseBashMutation('git checkout -- src/app.ts')).toEqual({
      kind: 'restore',
      paths: ['src/app.ts'],
    })
  })

  it('rejects flagged, directory and multi-path restores', () => {
    expect(parseBashMutation('git restore --staged .')).toBeNull()
    expect(parseBashMutation('git restore --source=HEAD src/app.ts')).toBeNull()
    expect(parseBashMutation('git restore .')).toBeNull()
    expect(parseBashMutation('git restore src/')).toBeNull()
    expect(parseBashMutation('git restore a.ts b.ts')).toBeNull()
    expect(parseBashMutation('git checkout main -- src/app.ts')).toBeNull()
    expect(parseBashMutation('git checkout main -- .')).toBeNull()
    expect(parseBashMutation('git checkout src/app.ts')).toBeNull()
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
    expect(parseBashMutation("perl -pi -e 's/a/b/g' src/app.ts")).toBeNull()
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
