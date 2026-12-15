import { describe, expect, it } from 'vitest'
import type { SessionMeta } from '../../core/model'
import {
  availableEnvironments,
  availableProjects,
  availableSources,
  defaultSessionCount,
  environmentCounts,
  environmentKey,
  environmentLabel,
  favoriteCount,
  filterSessions,
  groupSessions,
  matchesQuery,
  normalizeSessionPath,
  projectCounts,
  projectKey,
  sessionKey,
  sessionModelLabel,
  sessionModelTitle,
  sessionSourceLabel,
  sourceCounts,
  subagentSessionCount,
} from '../sessionList'

function session(
  overrides: Partial<SessionMeta> & Pick<SessionMeta, 'id' | 'source' | 'title'>,
): SessionMeta {
  return {
    directory: 'C:/work/project',
    updatedAt: 1_000,
    ...overrides,
  }
}

const opencode = session({
  id: 'opencode-1',
  source: 'opencode',
  title: 'Snapshot replay',
  directory: 'C:/work/rewind',
  updatedAt: 5_000,
})
const codexWindows = session({
  id: 'C:/Users/user/.codex/rollout-windows.jsonl',
  source: 'codex',
  title: 'Fix login bug',
  directory: 'C:/work/login',
  updatedAt: 4_000,
  origin: { platform: 'windows' },
})
const codexUbuntu = session({
  id: '\\\\wsl.localhost\\Ubuntu\\home\\user\\.codex\\rollout-ubuntu.jsonl',
  source: 'codex',
  title: 'Sendsay contacts',
  directory: '\\\\wsl.localhost\\Ubuntu\\home\\user\\project',
  updatedAt: 3_000,
  origin: { platform: 'wsl', distro: 'Ubuntu' },
})
const codexUbuntuOlder = session({
  id: '\\\\wsl.localhost\\Ubuntu\\home\\user\\.codex\\rollout-ubuntu-old.jsonl',
  source: 'codex',
  title: 'Older Ubuntu session',
  directory: '\\\\wsl.localhost\\Ubuntu\\home\\user\\old',
  updatedAt: 1_000,
  origin: { platform: 'wsl', distro: 'Ubuntu' },
})
const codexDebian = session({
  id: '\\\\wsl$-\\Debian\\home\\user\\.codex\\rollout-debian.jsonl',
  source: 'codex',
  title: 'Debian session',
  directory: '\\\\wsl$\\Debian\\home\\user\\project',
  updatedAt: 2_000,
  origin: { platform: 'wsl', distro: 'Debian' },
})
const claude = session({
  id: 'claude-1',
  source: 'claude',
  title: 'Refactor adapter',
  directory: 'C:/work/claude',
  updatedAt: 500,
})

const all = [
  opencode,
  codexWindows,
  codexUbuntu,
  codexUbuntuOlder,
  codexDebian,
  claude,
]

describe('sessionList', () => {
  it('matches queries by title and directory without case sensitivity', () => {
    expect(matchesQuery(codexWindows, 'LOGIN')).toBe(true)
    expect(matchesQuery(codexWindows, 'fix login')).toBe(true)
    expect(matchesQuery(codexUbuntu, 'ubuntu')).toBe(true)
    expect(matchesQuery(opencode, 'missing')).toBe(false)
    expect(matchesQuery(opencode, '   ')).toBe(true)
  })

  it('normalizes verbatim paths for matching', () => {
    const verbatim = session({
      id: '\\\\?\\C:\\Users\\illia\\project\\rollout.jsonl',
      source: 'codex',
      title: 'Verbatim session',
      directory: '\\\\?\\C:\\Users\\illia\\project',
      origin: { platform: 'windows' },
    })

    expect(normalizeSessionPath('\\\\?\\C:\\Users\\illia\\project')).toBe(
      'C:/Users/illia/project',
    )
    expect(normalizeSessionPath('\\\\?\\UNC\\server\\share\\project')).toBe(
      '\\\\server\\share\\project',
    )
    expect(normalizeSessionPath('/home/user/project')).toBe('/home/user/project')
    expect(matchesQuery(verbatim, 'c:/users/illia')).toBe(true)
    expect(matchesQuery(verbatim, '\\\\?\\C:\\Users')).toBe(true)
  })

  it('filters by source, environment and query', () => {
    expect(
      filterSessions(all, { query: '', source: 'codex', environment: 'all' }),
    ).toHaveLength(4)
    expect(
      filterSessions(all, { query: '', source: 'all', environment: 'wsl:Ubuntu' }),
    ).toHaveLength(2)
    expect(
      filterSessions(all, { query: 'debian', source: 'codex', environment: 'all' }),
    ).toHaveLength(1)
    expect(
      filterSessions(all, { query: '', source: 'all', environment: 'windows' }),
    ).toEqual([codexWindows])
    expect(
      filterSessions(all, { query: '', source: 'all', environment: 'local' }),
    ).toEqual([opencode, claude])
  })

  it('hides subagent sessions unless explicitly requested', () => {
    const child = session({
      id: 'child-rollout',
      source: 'codex',
      title: 'writer task',
      origin: { platform: 'windows' },
      agent: {
        threadId: 'child-thread',
        parentThreadId: 'root-thread',
        path: '/root/writer',
      },
    })
    const sessions = [codexWindows, child]

    expect(
      filterSessions(sessions, { query: '', source: 'all', environment: 'all' }),
    ).toEqual([codexWindows])
    expect(
      filterSessions(sessions, {
        query: '',
        source: 'all',
        environment: 'all',
        includeSubagents: true,
      }),
    ).toHaveLength(2)
    expect(
      sourceCounts(sessions, { query: '', source: 'all', environment: 'all' }),
    ).toMatchObject({ codex: 1 })
    expect(
      sourceCounts(sessions, {
        query: '',
        source: 'all',
        environment: 'all',
        includeSubagents: true,
      }),
    ).toMatchObject({ codex: 2 })
  })

  it('counts default sessions and hidden subagents', () => {
    const child = session({
      id: 'child-rollout',
      source: 'codex',
      title: 'writer task',
      origin: { platform: 'windows' },
      agent: { threadId: 'child-thread', parentThreadId: 'root-thread' },
    })
    const grandchild = session({
      id: 'grandchild-rollout',
      source: 'codex',
      title: 'nested task',
      origin: { platform: 'windows' },
      agent: { threadId: 'grandchild-thread', parentThreadId: 'child-thread' },
    })

    expect(defaultSessionCount(all)).toBe(all.length)
    expect(subagentSessionCount(all)).toBe(0)

    const withAgents = [...all, child, grandchild]
    expect(defaultSessionCount(withAgents)).toBe(all.length)
    expect(subagentSessionCount(withAgents)).toBe(2)
  })

  it('labels origins and environments', () => {
    expect(environmentKey(opencode)).toBe('local')
    expect(environmentKey(codexWindows)).toBe('windows')
    expect(environmentKey(codexUbuntu)).toBe('wsl:Ubuntu')
    expect(environmentLabel('wsl:Ubuntu')).toBe('Ubuntu')
    expect(sessionSourceLabel(codexUbuntu)).toBe('codex · WSL Ubuntu')
    expect(sessionSourceLabel(codexWindows)).toBe('codex · Windows')
    expect(sessionSourceLabel(opencode)).toBe('opencode')
  })

  it('labels the session model and omits it when unknown', () => {
    expect(sessionModelLabel(opencode)).toBe('')
    expect(
      sessionModelLabel(
        session({
          id: 'opencode-model',
          source: 'opencode',
          title: 'Model',
          model: { id: 'deepseek/deepseek-v4.1-flash', provider: 'devhands' },
        }),
      ),
    ).toBe('deepseek/deepseek-v4.1-flash (devhands)')
    expect(
      sessionModelLabel(
        session({
          id: 'opencode-model-bare',
          source: 'opencode',
          title: 'Model',
          model: { id: 'gpt-6.2-sol' },
        }),
      ),
    ).toBe('gpt-6.2-sol')
  })

  it('shows a model chain for several models and truncates after three', () => {
    const models = [
      { id: 'a', provider: 'p1' },
      { id: 'b', provider: 'p2' },
      { id: 'c', provider: 'p3' },
      { id: 'd', provider: 'p4' },
    ]
    expect(
      sessionModelLabel(
        session({ id: 'm2', source: 'opencode', title: 'M', models: models.slice(0, 2) }),
      ),
    ).toBe('a → b')
    expect(
      sessionModelLabel(
        session({ id: 'm3', source: 'opencode', title: 'M', models: models.slice(0, 3) }),
      ),
    ).toBe('a → b → c')
    expect(
      sessionModelLabel(session({ id: 'm4', source: 'opencode', title: 'M', models })),
    ).toBe('a → b → c +1')
  })

  it('builds a full model tooltip only for several models', () => {
    expect(
      sessionModelTitle(
        session({
          id: 'one',
          source: 'opencode',
          title: 'M',
          model: { id: 'a', provider: 'p' },
        }),
      ),
    ).toBe('')
    expect(
      sessionModelTitle(
        session({
          id: 'two',
          source: 'opencode',
          title: 'M',
          models: [
            { id: 'a', provider: 'p1' },
            { id: 'b' },
          ],
        }),
      ),
    ).toBe('a (p1)\nb')
  })

  it('groups sessions by source and environment in a stable order', () => {
    const groups = groupSessions(all)

    expect(groups.map((group) => group.label)).toEqual([
      'opencode',
      'Codex · Windows',
      'Codex · Debian',
      'Codex · Ubuntu',
      'Claude Code',
    ])
    const ubuntu = groups.find((group) => group.key === 'codex:wsl:Ubuntu')
    expect(ubuntu?.sessions.map((item) => item.id)).toEqual([
      codexUbuntu.id,
      codexUbuntuOlder.id,
    ])
  })

  it('sorts sessions inside a group by update time, newest first', () => {
    const groups = groupSessions([
      { ...codexUbuntuOlder, updatedAt: 9_000 },
      codexUbuntu,
    ])
    expect(groups[0].sessions.map((item) => item.id)).toEqual([
      codexUbuntuOlder.id,
      codexUbuntu.id,
    ])
  })

  it('lists available sources and environments', () => {
    expect(availableSources(all)).toEqual(['opencode', 'codex', 'claude'])
    expect(availableEnvironments(all)).toEqual(['windows', 'wsl:Debian', 'wsl:Ubuntu', 'local'])
  })

  it('counts sources and environments independently of their own filter', () => {
    const sources = sourceCounts(all, {
      query: '',
      source: 'opencode',
      environment: 'all',
    })
    expect(sources).toEqual({ opencode: 1, codex: 4, claude: 1, generic: 0 })

    const environments = environmentCounts(all, {
      query: '',
      source: 'codex',
      environment: 'all',
    })
    expect(environments).toEqual({
      windows: 1,
      'wsl:Ubuntu': 2,
      'wsl:Debian': 1,
    })
  })

  it('builds project keys from normalized directories and a separate key for none', () => {
    const paths = [
      'C:\\work\\app',
      'C:/work/app',
      '\\\\?\\C:\\work\\app',
      'C:\\work\\app\\',
    ]
    for (const directory of paths) {
      const item = session({
        id: directory,
        source: 'codex',
        title: directory,
        directory,
      })
      expect(projectKey(item)).toBe('C:/work/app')
    }

    const withoutDirectory = session({
      id: 'no-directory',
      source: 'opencode',
      title: 'No directory',
      directory: undefined,
    })
    expect(projectKey(withoutDirectory)).toBe('none')
  })

  it('filters by project, including sessions without a project', () => {
    const withoutDirectory = session({
      id: 'no-directory',
      source: 'opencode',
      title: 'No directory',
      directory: undefined,
    })
    const sessions = [...all, withoutDirectory]
    const base = { query: '', source: 'all', environment: 'all' } as const

    expect(
      filterSessions(sessions, { ...base, project: 'C:/work/rewind' }),
    ).toEqual([opencode])
    expect(filterSessions(sessions, { ...base, project: 'none' })).toEqual([
      withoutDirectory,
    ])
    expect(filterSessions(sessions, { ...base, project: 'all' })).toHaveLength(
      sessions.length,
    )
    expect(filterSessions(sessions, base)).toHaveLength(sessions.length)
  })

  it('lists projects and counts sessions per project with other filters applied', () => {
    const withoutDirectory = session({
      id: 'no-directory',
      source: 'opencode',
      title: 'No directory',
      directory: undefined,
    })
    const sessions = [
      session({ id: 'a1', source: 'opencode', title: 'A', directory: 'C:/b' }),
      session({ id: 'a2', source: 'opencode', title: 'B', directory: 'C:/a' }),
      session({ id: 'a3', source: 'codex', title: 'A2', directory: 'C:/a/' }),
      withoutDirectory,
    ]
    const base = { query: '', source: 'all', environment: 'all' } as const

    expect(availableProjects(sessions, base)).toEqual(['C:/a', 'C:/b', 'none'])
    expect(projectCounts(sessions, base)).toEqual({
      'C:/b': 1,
      'C:/a': 2,
      none: 1,
    })
    expect(
      availableProjects(sessions, { ...base, source: 'codex' }),
    ).toEqual(['C:/a'])
    expect(projectCounts(sessions, { ...base, source: 'codex' })).toEqual({
      'C:/a': 1,
    })
  })

  it('counts favorites except when the favorites filter is active', () => {
    const favorites = new Set([sessionKey(opencode), sessionKey(claude)])
    const base = { query: '', source: 'all', environment: 'all' } as const

    expect(favoriteCount(all, { ...base, favorites })).toBe(2)
    expect(
      favoriteCount(all, { ...base, source: 'opencode', favorites }),
    ).toBe(1)
    expect(
      favoriteCount(all, { ...base, project: 'C:/work/claude', favorites }),
    ).toBe(1)
    expect(
      favoriteCount(all, { ...base, environment: 'windows', favorites }),
    ).toBe(0)
    expect(
      favoriteCount(all, { ...base, favoritesOnly: true, favorites }),
    ).toBe(2)
    expect(favoriteCount(all, { ...base, query: 'claude', favorites })).toBe(1)
  })

  it('combines project, favorites, source, environment and query filters', () => {
    const favorites = new Set([sessionKey(opencode), sessionKey(claude)])
    const base = { query: '', source: 'all', environment: 'all' } as const

    expect(
      filterSessions(all, {
        ...base,
        project: 'C:/work/claude',
        favoritesOnly: true,
        favorites,
      }),
    ).toEqual([claude])

    expect(
      filterSessions(all, {
        ...base,
        project: 'C:/work/rewind',
        favoritesOnly: true,
        favorites,
      }),
    ).toEqual([opencode])

    expect(
      filterSessions(all, {
        ...base,
        favoritesOnly: true,
        favorites,
      }),
    ).toEqual([opencode, claude])

    expect(
      filterSessions(all, { ...base, favoritesOnly: true }),
    ).toHaveLength(0)
  })

  it('keeps counters aware of project and favorites filters', () => {
    const favorites = new Set([sessionKey(claude), sessionKey(codexUbuntu)])
    const base = { query: '', source: 'all', environment: 'all' } as const

    expect(
      sourceCounts(all, { ...base, project: 'C:/work/claude', favorites }),
    ).toEqual({ opencode: 0, codex: 0, claude: 1, generic: 0 })
    expect(
      environmentCounts(all, {
        ...base,
        project: '\\\\wsl.localhost\\Ubuntu\\home\\user\\project',
        favorites,
      }),
    ).toEqual({ 'wsl:Ubuntu': 1 })
    expect(
      projectCounts(all, { ...base, favoritesOnly: true, favorites }),
    ).toEqual({
      'C:/work/claude': 1,
      '\\\\wsl.localhost\\Ubuntu\\home\\user\\project': 1,
    })
  })
})
