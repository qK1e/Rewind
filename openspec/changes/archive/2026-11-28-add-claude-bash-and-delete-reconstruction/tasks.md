# Tasks

## 1. Разбор безопасного подмножества Bash

- [x] 1.1 Добавить `src/core/adapters/claudeBash.ts` с токенизатором команд (одинарные и двойные кавычки, экранирование) и `parseBashMutation(command)`: `rm`/`git rm` → `delete`, `mv`/`git mv` → `move`, heredoc-форма `cat` → `write` с телом. Всё остальное — `null`. Проверка: `npm run typecheck` зелёный.
- [x] 1.2 Добавить `src/core/__tests__/claudeBash.test.ts`: `rm a.txt`, `git rm -f a.txt`, `mv a b`, `git mv a b`, три формы heredoc (включая `<<-` и `<<` без кавычек); отказ для `rm *.log`, `rm "$f"`, `cd x && rm a`, `cat a | tee b`, `sed -i`, `find . -delete`, составных команд с `;` и конвейером. Проверка: `npm test` зелёный.

## 2. Дельты удалений, перемещений и записи

- [x] 2.1 В `src/core/adapters/claudeDeltas.ts` применить `parseBashMutation` на шагах `bash` со статусом `completed` без ошибки: удаление и перемещение — только для известных путей, запись — `create`/`modify` от содержимого heredoc; обновлять `known` (удалённые пути убирать, созданные добавлять). Проверка: `npm run typecheck` зелёный.
- [x] 2.2 Расширить `src/core/__tests__/claudeDeltas.test.ts`: `rm` известного файла даёт `delete` с содержимым до и убирает файл из следующих шагов; `rm` неизвестного файла не даёт изменения; `mv` даёт `delete` + `create`; heredoc даёт `create`/`modify`; ошибка команды и нераспознанная команда не дают изменения. Проверка: `npm test` зелёный.

## 3. NotebookEdit

- [x] 3.1 Добавить в `src/core/model.ts` вариант `notebook_edit` в `ToolCall` и распознавание `NotebookEdit` в `src/core/adapters/tools.ts` (`path`, `cellId`, `cellType`, `editMode`, `newSource`, `oldSource`). Проверка: `npm run typecheck` зелёный.
- [x] 3.2 Поддержать `notebook_edit` в `src/core/adapters/generic.ts` (fallback через виртуальную ФС без изменения файла) и в `src/lib/toolInfo.ts` (путь блокнота, ячейка, режим). Проверка: `npm test` зелёный, карточка в демо отображает режим.
- [x] 3.3 В `src/core/adapters/claudeDeltas.ts` строить изменение уровня ячейки (`oldSource` → `newSource`) и, если блокнот известен, изменение файла `.ipynb` с заменой `source` ячейки и сериализацией в исходном отступе; для неизвестного блокнота, ненайденной ячейки и `insert`/`delete` файл не менять. Проверка: unit-тесты на `replace` известного блокнота, неизвестный блокнот и удаление ячейки проходят.

## 4. Демо, документация и проверка

- [x] 4.1 Добавить в `src/core/demo/claudeDemo.ts` шаг `Bash` с `rm` удаляемого файла и шаг `NotebookEdit`; обновить `src/core/__tests__/claudeDemo.test.ts`. Проверка: `npm test` зелёный.
- [x] 4.2 Добавить в `e2e/claude-demo.spec.ts` проверку: после перемотки к шагу `rm` удалённый файл исчезает из дерева, а шаг показывает удаление в diff. Проверка: `npm run test:e2e` зелёный.
- [x] 4.3 Обновить README: описать, что реконструируется из `Bash` и `NotebookEdit`, а что остаётся в fallback, и поправить раздел «Известные ограничения» Claude Code. Проверка: README не противоречит `openspec/specs/claude-sessions/spec.md` и фактическому поведению.
- [x] 4.4 Прогнать `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run test:e2e`. Проверка: всё зелёное.

## Workflow follow-up

- Archive the change after review.
- Verify that the delta requirements appear under `openspec/specs/claude-sessions/spec.md`.
