# Tasks

## 1. Парсер Bash-команд

- [x] 1.1 Расширить `BashMutation` в `src/core/adapters/claudeBash.ts`: добавить `recursive` для `delete`, варианты `copy`, `sed` и `restore`; научить `splitFlags` возвращать набор использованных флагов, чтобы отличать `rm -r` от `rm`. Проверка: `npm run typecheck`.
- [x] 1.2 Разобрать `cp [-f] [-p] <from> <to>`: только буквальные пути, один источник, файловая цель без завершающего `/`, отказ при `-r`/`-R` и при известном каталоге-цели (проверка потомков выполняется при применении дельты). Проверка: unit-тесты в `src/core/__tests__/claudeBash.test.ts`.
- [x] 1.3 Разобрать `sed -i <script> <file>` для скрипта `s/<шаблон>/<замена>/[g]`: буквальные шаблон и замена, только разделитель `/`, отказ при regex-метасимволах, `\`, `&`, адресах, диапазонах, `-e`/`-E`, других флагах и `-i.bak`. Проверка: unit-тесты в `claudeBash.test.ts`.
- [x] 1.4 Разобрать `git checkout -- <path>` и `git restore [--] <path>`: один буквальный путь, отказ при `--staged`, `--source`, каталоге, шаблоне и нескольких путях. Проверка: unit-тесты в `claudeBash.test.ts`.
- [x] 1.5 Разобрать рекурсивные `rm -r`/`rm -rf`/`rm -R` и `git rm -r`, сохранив запрет на glob-шаблоны, переменные, конвейеры и составные команды. Проверка: unit-тесты в `claudeBash.test.ts`.

## 2. Применение новых мутаций к виртуальной ФС

- [x] 2.1 Добавить в `src/core/engine/virtualFs.ts` функцию `applySedSubstitution(before, pattern, replacement, global)`: замена по строкам, без `g` — первое вхождение в строке, с `g` — все вхождения, сохранение хвостового перевода строки. Проверка: unit-тесты в `src/core/__tests__/virtualFs.test.ts`.
- [x] 2.2 В `src/core/adapters/claudeDeltas.ts` применить `copy`: `create` для неизвестной цели и `modify` для известной; отказ, если источник неизвестен, цель совпадает с источником или под целью уже известны файлы (каталог). Проверка: unit-тесты в `claudeDeltas.test.ts`.
- [x] 2.3 Применить `sed` через `applySedSubstitution`; при отсутствии совпадений не создавать дельту, при неизвестном файле оставлять шаг в fallback. Проверка: unit-тесты в `claudeDeltas.test.ts`.
- [x] 2.4 Применить рекурсивное удаление: удалять известные ключи `path === target` и `path.startsWith(target + '/')`, не затрагивать соседние каталоги с общим префиксом; при отсутствии известных файлов дельту не создавать. Проверка: unit-тесты в `claudeDeltas.test.ts`.
- [x] 2.5 Добавить карту `baseline` в `buildClaudeDeltas`: заполнять при полном `Read` и при `originalFile` из результата `Write`/`Edit`/`MultiEdit`; применять `restore` как `modify` для существующего файла и `create` для удалённого; при отсутствии baseline оставлять fallback. Проверка: unit-тесты в `claudeDeltas.test.ts`.

## 3. Демо, UI-проверки и документация

- [x] 3.1 Добавить в демо-сессию `src/core/demo/claudeDemo.ts` шаги с `cp`, `sed -i`, рекурсивным `rm` и `git restore`, чтобы история файлов показывала новые формы. Проверка: `src/core/__tests__/claudeDemo.test.ts`.
- [x] 3.2 Расширить `e2e/claude-demo.spec.ts`: открыть демо-сессию и убедиться, что новые шаги показывают реконструированные изменения файлов, а не fallback. Проверка: `npm run test:e2e`.
- [x] 3.3 Обновить README: в разделе ограничений перечислить поддержанные `cp`, `sed -i`, рекурсивный `rm` и `git checkout`/`git restore`, а также оставшиеся fallback-формы (регулярные выражения, каталоги, сложные скрипты). Проверка: README не противоречит `openspec/specs/claude-sessions/spec.md`.

## 4. Итоговые проверки

- [x] 4.1 Выполнить `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run test:e2e`. Проверка: все команды завершаются успешно.
- [x] 4.2 Проверить `openspec validate extend-claude-bash-reconstruction --strict` и устранить замечания. Проверка: валидация проходит.
- [x] 4.3 Заархивировать change после ревью и убедиться, что delta-требования попали в `openspec/specs/claude-sessions/spec.md`.
