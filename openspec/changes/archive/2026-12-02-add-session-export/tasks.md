# Tasks

## 1. Сериализация и санитизация

- [x] 1.1 Создать `src/core/export/sessionExport.ts` с `sanitizeSession`, `serializeSession` и `sessionExportFileName`: копировать сессию без мутации, удалять `origin`, `threadId`, `threadSource`, `agent`, заменять `directory` именем проекта, а абсолютный `id` — именем файла
- [x] 1.2 Реализовать нормализатор путей Windows/POSIX: пути внутри проекта становятся относительными, вне проекта — только именем файла; применить к `ToolCall.path`, `bash.workdir`, `fsDeltas.files[].path`, `patchChanges[].path` и `movePath`
- [x] 1.3 Переписывать абсолютные префиксы в `patch`, `patchChanges[].diff`, `bash.command`, `output` и `reconstruction.reason`, чтобы заголовки `---`/`+++` совпадали с санитизированными путями; домашние каталоги заменять на `~`
- [x] 1.4 Покрыть unit-тестами пути `C:\Users\anna\work\shop\src\cart.ts` и `/home/anna/project/src/main.ts`, путь вне проекта, согласованность diff, отсутствие домашнего каталога и неизменность исходной сессии
- [x] 1.5 Проверить детерминированность JSON и наличие завершающего перевода строки

## 2. Повторное открытие

- [x] 2.1 Расширить `parseGenericSession`: сохранять `source`, `fsDeltas`, `reconstruction`, `patch`, `patchChanges` и `durationMs` tool-событий
- [x] 2.2 Проверить round-trip: `parseSessionText(serializeSession(session))` даёт то же число шагов, тайминги и итоговое состояние файлов
- [x] 2.3 Проверить, что шаги без реконструкции сохраняют diff через `patch`/`patchChanges`

## 3. Сохранение из desktop-клиента

- [x] 3.1 Реализовать `src/core/export/saveSessionExport.ts`: проверка Tauri, `save()` с предлагаемым именем и фильтром `.json`, запись `writeTextFile`, результат `saved | cancelled`
- [x] 3.2 Добавить `fs:allow-write-text-file` в `src-tauri/capabilities/default.json`; путь из диалога попадает в runtime scope автоматически
- [x] 3.3 Создать `src/components/ExportSessionButton.tsx` со стадиями `idle → saving → saved | error`, блокировкой повторного нажатия, подтверждением и сообщением об ошибке через `role="alert"`
- [x] 3.4 Добавить кнопку в шапку `src/App.tsx` только при `isTauri` и открытой сессии; сбрасывать статус при смене сессии через `key`
- [x] 3.5 Добавить стили `.session-export`, `.session-export-status`, `.session-export-error` в `src/App.css`
- [x] 3.6 Покрыть component-тестами прогресс, успех, отмену и ошибку

## 4. Документация

- [x] 4.1 Добавить экспорт в раздел возможностей `README.md` и отметить ограничение: действие доступно в desktop-сборке
- [x] 4.2 Обновить `docs/ROADMAP.md`: отметить, что у `add-session-export` появились спецификация, дизайн и задачи

## 5. Проверки

- [x] 5.1 Прогнать `npm run lint`, `npm run typecheck`, `npm test`
- [x] 5.2 Прогнать `npm run build`
- [x] 5.3 Вручную проверить в `npm run tauri dev`: экспорт, отмена диалога, открытие файла через «Открыть файл…» и совпадение таймлайна

## Workflow follow-up

- Заархивировать change после ревью и ручной проверки desktop-сборки.
