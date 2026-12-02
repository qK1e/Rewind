import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { createProject, normalizePath } from './project.mjs'
import { createSnapshotRepo } from './snapshotRepo.mjs'
import { createEmptyOpencodeDb, writeOpencodeFixture } from './opencodeDb.mjs'
import { createCodexFixture } from './codex.mjs'
import { createClaudeFixture } from './claude.mjs'

export const SESSION_TITLES = {
  opencodeV1: 'Desktop opencode v1',
  opencodeV2: 'Desktop opencode v2',
  opencodeLocation: 'Desktop location switch',
  codex: 'Desktop Codex session',
  claude: 'Desktop Claude session',
}

export const PROJECT_ID = 'proj-desktop-e2e'

const APP_V1 = 'export const value = 1\n'
const APP_V2 = 'export const value = 2\n'
const APP_V3 = 'export const value = 3\n'
const APP_V4 = 'export const value = 4\n'
const APP_V5 = 'export const value = 5\n'
const FEATURE_OLD = "export const feature = 'old'\n"
const FEATURE_NEW = "export const feature = 'new'\n"

const BASE = 1_764_700_000_000
const T = {
  v1: BASE,
  v2: BASE + 10_000,
  location: BASE + 20_000,
}

function workspaceChild(name) {
  return join(workspaceRoot(), name)
}

function resetDirs() {
  for (const name of ['opencode', 'codex', 'claude', 'project', 'project-b']) {
    rmSync(workspaceChild(name), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
  mkdirSync(workspaceChild('opencode'), { recursive: true })
  mkdirSync(workspaceChild('codex'), { recursive: true })
}

export function workspaceRoot() {
  const root = process.env.REWIND_DESKTOP_E2E_TEMP
  if (!root) {
    throw new Error('REWIND_DESKTOP_E2E_TEMP не задан: фикстуры запускаются только из wdio.desktop.conf.ts')
  }
  return root
}

export function opencodeDbPath() {
  return join(workspaceRoot(), 'opencode', 'opencode.db')
}

/**
 * Пустой, но валидный источник: приложение стартует без ошибок и показывает
 * пустой список сессий. onPrepare вызывает это до первого запуска приложения.
 */
export function prepareSkeleton() {
  resetDirs()
  createEmptyOpencodeDb(opencodeDbPath())
}

function patch(from, to) {
  return `@@ -1 +1 @@\n-${from.trimEnd()}\n+${to.trimEnd()}\n`
}

export function seedEmptyWorkspace() {
  resetDirs()
  createEmptyOpencodeDb(opencodeDbPath())
  return { root: workspaceRoot(), empty: true }
}

function toolPartData(callId, path, content, patchText, start, end) {
  return {
    type: 'tool',
    id: callId,
    name: 'write',
    state: {
      status: 'completed',
      input: { path, content },
      output: 'ok',
      time: { start, end },
      metadata: {
        files: [{ file: path, status: 'modified', patch: patchText }],
      },
    },
  }
}

function opencodeSessions({ projectA, projectB, trees }) {
  const a = projectA.path
  const b = projectB.path

  return [
    {
      schema: 'v1',
      id: 'ses-desktop-v1',
      projectId: PROJECT_ID,
      title: SESSION_TITLES.opencodeV1,
      directory: a,
      timeCreated: T.v1,
      timeUpdated: T.v1 + 5_000,
      messages: [
        { id: 'v1-user', timeCreated: T.v1 + 1_000, data: { role: 'user' } },
        { id: 'v1-assistant', timeCreated: T.v1 + 2_000, data: { role: 'assistant' } },
      ],
      parts: [
        {
          id: 'v1-user-text',
          messageId: 'v1-user',
          timeCreated: T.v1 + 1_000,
          data: { type: 'text', text: 'Покажи изменение' },
        },
        {
          id: 'v1-step-start',
          messageId: 'v1-assistant',
          timeCreated: T.v1 + 2_000,
          data: { type: 'step-start', snapshot: trees.a1 },
        },
        {
          id: 'v1-tool',
          messageId: 'v1-assistant',
          timeCreated: T.v1 + 2_001,
          data: {
            type: 'tool',
            id: 'v1-tool',
            name: 'write',
            state: {
              status: 'completed',
              input: { filePath: 'src/app.ts', content: APP_V2 },
              output: 'ok',
              time: { start: T.v1 + 2_001, end: T.v1 + 2_002 },
              metadata: {
                files: [
                  {
                    file: 'src/app.ts',
                    status: 'modified',
                    patch: patch(APP_V1, APP_V2),
                  },
                ],
              },
            },
          },
        },
        {
          id: 'v1-patch',
          messageId: 'v1-assistant',
          timeCreated: T.v1 + 2_002,
          data: { type: 'patch', hash: trees.a2, files: ['src/app.ts'] },
        },
        {
          id: 'v1-step-finish',
          messageId: 'v1-assistant',
          timeCreated: T.v1 + 2_003,
          data: { type: 'step-finish', snapshot: trees.a2 },
        },
        {
          id: 'v1-assistant-text',
          messageId: 'v1-assistant',
          timeCreated: T.v1 + 2_004,
          data: { type: 'text', text: 'Изменение готово' },
        },
      ],
    },
    {
      schema: 'v2',
      id: 'ses-desktop-v2',
      projectId: PROJECT_ID,
      title: SESSION_TITLES.opencodeV2,
      directory: a,
      timeCreated: T.v2,
      timeUpdated: T.v2 + 5_000,
      messages: [
        {
          id: 'v2-user',
          type: 'user',
          seq: 0,
          timeCreated: T.v2 + 1_000,
          timeUpdated: T.v2 + 1_000,
          data: { text: 'Покажи v2 изменение', time: { created: T.v2 + 1_000 } },
        },
        {
          id: 'v2-assistant',
          type: 'assistant',
          seq: 1,
          timeCreated: T.v2 + 2_000,
          timeUpdated: T.v2 + 3_000,
          data: {
            content: [],
            snapshot: { start: trees.a2, end: trees.a3, files: ['src/app.ts'] },
          },
        },
      ],
      parts: [
        {
          messageId: 'v2-assistant',
          ordinal: 0,
          type: 'text',
          timeCreated: T.v2 + 2_000,
          timeUpdated: T.v2 + 2_000,
          data: { type: 'text', text: 'Сейчас обновлю файл.' },
        },
        {
          messageId: 'v2-assistant',
          ordinal: 1,
          type: 'tool',
          callId: 'v2-call',
          timeCreated: T.v2 + 2_001,
          timeUpdated: T.v2 + 2_002,
          data: toolPartData(
            'v2-call',
            'src/app.ts',
            APP_V3,
            patch(APP_V2, APP_V3),
            T.v2 + 2_001,
            T.v2 + 2_002,
          ),
        },
      ],
    },
    {
      schema: 'v2',
      id: 'ses-desktop-location',
      projectId: PROJECT_ID,
      title: SESSION_TITLES.opencodeLocation,
      directory: a,
      timeCreated: T.location,
      timeUpdated: T.location + 8_000,
      messages: [
        {
          id: 'loc-user',
          type: 'user',
          seq: 0,
          timeCreated: T.location + 1_000,
          timeUpdated: T.location + 1_000,
          data: {
            text: 'Переключим рабочую директорию',
            time: { created: T.location + 1_000 },
          },
        },
        {
          id: 'loc-a',
          type: 'assistant',
          seq: 1,
          timeCreated: T.location + 2_000,
          timeUpdated: T.location + 2_500,
          data: {
            content: [],
            snapshot: { start: trees.a3, end: trees.a4, files: ['src/app.ts'] },
          },
        },
        {
          id: 'loc-switch-b',
          type: 'location-switched',
          seq: 2,
          timeCreated: T.location + 3_000,
          timeUpdated: T.location + 3_000,
          data: {
            time: T.location + 3_000,
            previous: { location: { directory: a } },
            location: { directory: b },
          },
        },
        {
          id: 'loc-b',
          type: 'assistant',
          seq: 3,
          timeCreated: T.location + 4_000,
          timeUpdated: T.location + 4_500,
          data: {
            content: [],
            snapshot: { start: trees.b1, end: trees.b2, files: ['src/feature.ts'] },
          },
        },
        {
          id: 'loc-switch-back',
          type: 'location-switched',
          seq: 4,
          timeCreated: T.location + 5_000,
          timeUpdated: T.location + 5_000,
          data: {
            time: T.location + 5_000,
            previous: { location: { directory: b } },
            location: { directory: a },
          },
        },
        {
          id: 'loc-c',
          type: 'assistant',
          seq: 5,
          timeCreated: T.location + 6_000,
          timeUpdated: T.location + 6_500,
          data: {
            content: [],
            snapshot: { start: trees.a4, end: trees.a5, files: ['src/app.ts'] },
          },
        },
      ],
      parts: [
        {
          messageId: 'loc-a',
          ordinal: 0,
          type: 'text',
          timeCreated: T.location + 2_000,
          timeUpdated: T.location + 2_000,
          data: { type: 'text', text: 'Обновляю файл в основном worktree.' },
        },
        {
          messageId: 'loc-a',
          ordinal: 1,
          type: 'tool',
          callId: 'loc-call-a',
          timeCreated: T.location + 2_001,
          timeUpdated: T.location + 2_002,
          data: toolPartData(
            'loc-call-a',
            'src/app.ts',
            APP_V4,
            patch(APP_V3, APP_V4),
            T.location + 2_001,
            T.location + 2_002,
          ),
        },
        {
          messageId: 'loc-b',
          ordinal: 0,
          type: 'text',
          timeCreated: T.location + 4_000,
          timeUpdated: T.location + 4_000,
          data: { type: 'text', text: 'Теперь правлю второй worktree.' },
        },
        {
          messageId: 'loc-b',
          ordinal: 1,
          type: 'tool',
          callId: 'loc-call-b',
          timeCreated: T.location + 4_001,
          timeUpdated: T.location + 4_002,
          data: toolPartData(
            'loc-call-b',
            'src/feature.ts',
            FEATURE_NEW,
            patch(FEATURE_OLD, FEATURE_NEW),
            T.location + 4_001,
            T.location + 4_002,
          ),
        },
        {
          messageId: 'loc-c',
          ordinal: 0,
          type: 'text',
          timeCreated: T.location + 6_000,
          timeUpdated: T.location + 6_000,
          data: { type: 'text', text: 'Вернулся в основной worktree.' },
        },
        {
          messageId: 'loc-c',
          ordinal: 1,
          type: 'tool',
          callId: 'loc-call-c',
          timeCreated: T.location + 6_001,
          timeUpdated: T.location + 6_002,
          data: toolPartData(
            'loc-call-c',
            'src/app.ts',
            APP_V5,
            patch(APP_V4, APP_V5),
            T.location + 6_001,
            T.location + 6_002,
          ),
        },
      ],
    },
  ]
}

/**
 * Готовит полный набор фикстур. Вызывается в `before` каждого сценария:
 * так каждый сценарий начинает с детерминированного состояния.
 */
export function seedWorkspace({ snapshots = true, codex = true } = {}) {
  resetDirs()
  const root = workspaceRoot()

  const projectA = createProject({
    root,
    name: 'project',
    commits: [
      { message: 'one', files: { 'src/app.ts': APP_V1 } },
      { message: 'two', files: { 'src/app.ts': APP_V2 } },
      { message: 'three', files: { 'src/app.ts': APP_V3 } },
      { message: 'four', files: { 'src/app.ts': APP_V4 } },
      { message: 'five', files: { 'src/app.ts': APP_V5 } },
    ],
  })

  const projectB = createProject({
    root,
    name: 'project-b',
    commits: [
      { message: 'b-one', files: { 'src/feature.ts': FEATURE_OLD } },
      { message: 'b-two', files: { 'src/feature.ts': FEATURE_NEW } },
    ],
  })

  const trees = {
    a1: projectA.trees[0],
    a2: projectA.trees[1],
    a3: projectA.trees[2],
    a4: projectA.trees[3],
    a5: projectA.trees[4],
    b1: projectB.trees[0],
    b2: projectB.trees[1],
  }

  const snapshotRoot = join(root, 'opencode', 'snapshot')
  if (snapshots) {
    createSnapshotRepo({
      snapshotRoot,
      projectId: PROJECT_ID,
      name: 'repo-main',
      worktree: projectA.path,
      gitObjects: projectA.gitObjects,
    })
    createSnapshotRepo({
      snapshotRoot,
      projectId: PROJECT_ID,
      name: 'repo-worktree-b',
      worktree: projectB.path,
      gitObjects: projectB.gitObjects,
    })
  }

  const dbPath = opencodeDbPath()
  writeOpencodeFixture({
    dbPath,
    sessions: opencodeSessions({ projectA, projectB, trees }),
  })

  const codexFixture = codex
    ? createCodexFixture({
        root,
        directory: projectA.path,
        title: SESSION_TITLES.codex,
      })
    : null

  const claudeFixture = createClaudeFixture({ root, directory: projectA.path })

  return {
    root: normalizePath(root),
    dbPath: normalizePath(dbPath),
    snapshotRoot: normalizePath(snapshotRoot),
    projectId: PROJECT_ID,
    projectA: projectA.path,
    projectB: projectB.path,
    trees,
    opencode: {
      v1: {
        id: 'ses-desktop-v1',
        title: SESSION_TITLES.opencodeV1,
        directory: projectA.path,
        file: `${projectA.path}/src/app.ts`,
        before: APP_V1,
        after: APP_V2,
      },
      v2: {
        id: 'ses-desktop-v2',
        title: SESSION_TITLES.opencodeV2,
        directory: projectA.path,
        file: `${projectA.path}/src/app.ts`,
        before: APP_V2,
        after: APP_V3,
      },
      location: {
        id: 'ses-desktop-location',
        title: SESSION_TITLES.opencodeLocation,
        directory: projectA.path,
        mainFile: `${projectA.path}/src/app.ts`,
        mainAfter: APP_V4,
        backFile: `${projectA.path}/src/app.ts`,
        backAfter: APP_V5,
        worktreeFile: `${projectB.path}/src/feature.ts`,
        worktreeAfter: FEATURE_NEW,
      },
    },
    codex: codexFixture,
    claude: claudeFixture,
  }
}
