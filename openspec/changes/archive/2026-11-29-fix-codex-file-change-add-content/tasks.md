# Tasks

## 1. Передача содержимого FileChange

- [x] 1.1 Добавить `content?: string` в `ToolPatch` (`src/core/model.ts`) и `CodexPatchChange` (`src/core/adapters/codex.ts`), проверить `npm run typecheck`
- [x] 1.2 В `patchChanges` включать записи с `content` и передавать его дальше; в `collectPatchResults` сохранять `content` при нормализации пути — unit-тест `patchChanges` в `src/core/__tests__/codex.test.ts` проходит
- [x] 1.3 В обработчике `FileChange` (`buildCodexSession`) читать `change.content` в `ToolPatch` — unit-тест проверяет, что `patchChanges` события содержит `content`

## 2. Реконструкция

- [x] 2.1 В `applyPatchChanges` (`src/core/adapters/codexPatches.ts`) для `create` брать `content`, иначе содержимое из diff; при отсутствии обоих не создавать изменение
- [x] 2.2 Unit-тест `FileChange add` с `content` и последующим `FileChange update` даёт непустое содержимое и корректный `modify` (`src/core/__tests__/codexPatches.test.ts`)
- [x] 2.3 Unit-тест `FileChange add` без `content` и без diff не создаёт реконструированного изменения (файл «только diff»)

## 3. Документация и проверка

- [x] 3.1 Обновить `README.md`: созданные через `FileChange` файлы восстанавливаются по `content`
- [x] 3.2 Запустить `npm run check` и убедиться, что typecheck, lint и unit-тесты проходят
- [x] 3.3 Проверить `openspec validate fix-codex-file-change-add-content --strict`

## Workflow follow-up

- Archive the change after the project's review requirements are satisfied.
