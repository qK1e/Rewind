import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const GIT_ENV = {
  GIT_AUTHOR_NAME: 'Rewind E2E',
  GIT_AUTHOR_EMAIL: 'rewind-e2e@example.com',
  GIT_COMMITTER_NAME: 'Rewind E2E',
  GIT_COMMITTER_EMAIL: 'rewind-e2e@example.com',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_TERMINAL_PROMPT: '0',
}

/** Запускает git в каталоге и возвращает stdout без хвостового перевода строки. */
export function git(cwd, args) {
  return execFileSync(
    'git',
    ['-c', 'core.quotepath=false', '-c', 'core.autocrlf=false', ...args],
    {
      cwd,
      env: { ...process.env, ...GIT_ENV },
      encoding: 'utf8',
      windowsHide: true,
    },
  ).trim()
}

export function normalizePath(path) {
  return path.replace(/\\/g, '/')
}

/**
 * Создаёт git-проект с детерминированной историей. Возвращает путь проекта и
 * tree-хэши коммитов: снапшоты opencode адресуют состояние через tree-объекты.
 */
export function createProject({ root, name, commits }) {
  const path = join(root, name)
  mkdirSync(path, { recursive: true })
  git(path, ['init', '--quiet'])
  git(path, ['config', 'user.name', GIT_ENV.GIT_AUTHOR_NAME])
  git(path, ['config', 'user.email', GIT_ENV.GIT_AUTHOR_EMAIL])

  const trees = []
  for (const commit of commits) {
    for (const [relative, content] of Object.entries(commit.files ?? {})) {
      const file = join(path, relative)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, content)
    }
    for (const relative of commit.remove ?? []) {
      rmSync(join(path, relative), { force: true })
    }
    git(path, ['add', '-A'])
    git(path, ['commit', '--quiet', '--allow-empty', '-m', commit.message])
    trees.push(git(path, ['rev-parse', 'HEAD^{tree}']))
  }

  return {
    name,
    path: normalizePath(path),
    trees,
    gitObjects: normalizePath(join(path, '.git', 'objects')),
  }
}
