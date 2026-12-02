import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { git, normalizePath } from './project.mjs'

/**
 * Готовит snapshot-репозиторий opencode: bare-репозиторий в
 * `<snapshotRoot>/<projectId>/<name>`, `config` с worktree и alternates на
 * объекты рабочего проекта — так снапшот видит tree-объекты, не копируя их.
 */
export function createSnapshotRepo({ snapshotRoot, projectId, name, worktree, gitObjects }) {
  const repo = join(snapshotRoot, projectId, name)
  mkdirSync(repo, { recursive: true })
  git(repo, ['init', '--bare', '--quiet'])

  mkdirSync(join(repo, 'objects', 'info'), { recursive: true })
  writeFileSync(join(repo, 'objects', 'info', 'alternates'), `${normalizePath(gitObjects)}\n`)
  writeFileSync(
    join(repo, 'config'),
    `[core]\n\tworktree = ${normalizePath(worktree)}\n`,
  )

  return normalizePath(repo)
}
