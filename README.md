# ReviewViewer

Desktop-приложение для просмотра истории сессий ИИ-агента: код пишется на экране по шагам, с чатом, файлами, терминалом и таймлайном.

Стек: Tauri 2 (Rust) + React 19 + TypeScript + Vite. Всё работает локально, без сети.

## Текущий статус

Рабочий MVP. Проверено на реальных сессиях opencode и на демо-сессии.

Последние коммиты:

```
047e0cd Fix replay of real opencode sessions
7e86e81 Initial commit: ReviewViewer MVP
```

## Что сделано

### Ядро
- Нормализованная модель сессии `session.v1`: `user_message`, `assistant_message`, `reasoning`, `tool` (`src/core/model.ts`).
- Адаптеры источников:
  - opencode — прямое чтение SQLite (`session` / `message` / `part`) через Tauri-команды;
  - Claude Code — JSONL с объединением `tool_use` / `tool_result`;
  - универсальный JSON (`session.v1`).
- Replay-движок:
  - виртуальная ФС: `write_file`, `edit_file` (first/all), детект конфликтов;
  - снапшоты каждые 40 шагов и перемотка к любому моменту;
  - тайминги: режимы `cinematic` (синтетическая печать) и `real` (по timestamp с ограничением простоев);
  - посимвольная выдача контента и `textPatch` для инкрементального обновления редактора.
- Засев файлов из `read`-тулов opencode: правки файлов, существовавших до сессии, больше не падают в конфликт, если агент их читал.

### Desktop и Rust
- Tauri 2 shell, иконки приложения, capability для `dialog`/`fs`.
- `opencode_list_sessions`, `opencode_load_session` — read-only доступ к `~/.local/share/opencode/opencode.db`.
- Переопределение пути к БД: `REVIEWVIEWER_OPENCODE_DB`.
- `load_text_session` + диалог выбора файла для JSONL/JSON.

### UI
- Таймлайн: play/pause, рестарт, перемотка, скорости 0.5×/1×/2×/4×; переход по шагам кнопками ‹ › и счётчик `N/M`.
- Горячие клавиши: `space` — play/pause, `←`/`→` — предыдущий/следующий шаг; в полях ввода и редакторе кода не перехватываются.
- Клик по неактивному блоку диалога перематывает к его шагу, останавливает воспроизведение, подсвечивает блок и оставляет его видимым.
- Чат: сообщения, reasoning, tool-карточки со статусами и выводом.
- Автоследование панели «Диалог» и tool-вывода за новым контентом: залипание у нижней границы, пауза после ручной прокрутки вверх.
- CodeMirror 6: подсветка для ts/tsx/js/jsx, html, css/scss, json, markdown; read-only; дерево файлов.
- Diff-статистика `+N/−N` для активного изменения.
- История файлов: режимы «После / Diff / До» для активного шага и навигация по изменениям выбранного файла и всей сессии со счётчиками позиции.
- Fallback для конфликтов: unified diff из `state.metadata.filediff.patch` вместо пустого/устаревшего файла.
- Подсветка изменённых строк в CodeMirror (decorations), в том числе по ходу посимвольной печати.
- xterm.js: команды bash и их вывод без перерисовки всего экрана.
- Демо-сессия, автозапуск через `?demo=1`.

### Тесты и качество
- 49 unit-тестов (Vitest): адаптеры, VirtualFS, replay, история изменений, навигация по шагам, typing, diff, скролл, подсветка строк.
- 19 Playwright e2e (системный Edge): онбординг, полный прогон демо, посимвольная печать, режимы истории, навигация по изменениям, шагам и клику по блоку, горячие клавиши, подсветка активного размышления и автоскролл.
- 1 Rust-тест: чтение opencode БД и контракт JSON-ключей.
- `npm run typecheck`, `npm run lint` (0 warnings), `npm run build` — зелёные.

## Запуск

Требования: Node.js 20+, Rust (rustup), MSVC Build Tools, WebView2.

```bash
npm install
npm run tauri dev
```

Только UI в браузере (демо):

```bash
npm run dev
# http://127.0.0.1:1420
```

Тесты:

```bash
npm test            # unit
npm run test:e2e    # Playwright, нужен установленный Edge
npm run typecheck
npm run lint
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
```

## Архитектура

```
src-tauri/            Rust: окно, SQLite opencode, чтение файлов
src/core/model.ts     session.v1
src/core/adapters/    opencode.ts, claude.ts, generic.ts, tools.ts
src/core/engine/      virtualFs.ts, replay.ts, timing.ts, typing.ts
src/core/demo/        демо-сессия
src/components/       ChatPanel, CodeEditor/CodeViewer, FileHistoryControls, DiffView, TerminalPanel, FileTree, TransportBar
src/hooks/usePlayer.ts
e2e/                  Playwright-сценарии
```

Поток: источник → адаптер → `Session` → `buildReplay` → шаги с мутациями ФС и таймингом → UI.

## Известные ограничения

- Правки файлов, которые агент ни разу не читал и не создавал, всё ещё дают конфликт: показывается unified diff из метаданных opencode, но состояние ФС не восстанавливается.
- Тайминги внутри сообщений синтетические: реального посимвольного ввода в логах нет.
- Огромные сессии: весь JSON грузится и парсится в main thread; нет виртуализации чата и worker'а.
- Большие `write` растягивают таймлайн (десятки минут в cinematic-режиме).
- Diff строится по общему префиксу и суффиксу (без LCS), поэтому далёкие изменения попадают в один крупный хунк.
- Claude Code: контент `read` не используется для засева ФС.
- Путь к БД opencode фиксирован (кроме env override); схема может меняться между версиями opencode.
- Нет установщиков, автообновления и CI.
- Браузерный режим умеет только демо; локальные сессии — только в Tauri.

## План

### Данные и корректность
- Использовать git-снапшоты opencode (`~/.local/share/opencode/snapshot`) для полной реконструкции ФС без конфликтов.
- Засев файлов из `read` в Claude Code-адаптере.
- Поддержка `MultiEdit` / `apply_patch` и других tool-форм.
- Толерантность к версиям схемы opencode (миграции/фолбэки).
- Импорт drag&drop, автоопределение формата.

### Производительность
- Парсинг и построение replay в Web Worker.
- Виртуализация чата и дерева файлов для больших сессий.
- Инкрементальная выдача больших `write` (чанками), ограничение длины шага.

### UX
- Режим «реального времени» в UI (переключатель cinematic/real).
- Markdown-рендер сообщений ассистента.
- Поиск по сессии и по коду.
- Экспорт/шеринг сессии в `session.v1`.

### Релиз
- `tauri build` → NSIS/MSI, автоподпись и автообновление.
- CI (GitHub Actions): typecheck, lint, unit, e2e, cargo test, сборка.
- Desktop e2e через `tauri-driver` + msedgedriver (реальные invoke-команды и SQLite).
