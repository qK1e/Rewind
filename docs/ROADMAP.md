# Бэклог

После MVP оставшиеся задачи разбиты на отдельные OpenSpec-changes. Каждый change описывает одну связную область, чтобы его можно было спроектировать, реализовать и заархивировать независимо.

Сейчас у большинства changes готов только `proposal.md`. У `add-session-export`, `add-desktop-e2e` и `share-session-via-web-link` уже есть спецификация, дизайн, задачи и реализация; остальные артефакты появятся при переходе к соответствующему change.

## Данные и корректность

| Change | Область |
| --- | --- |
| [extend-claude-bash-reconstruction](../openspec/changes/extend-claude-bash-reconstruction/proposal.md) | `cp`, `sed -i`, рекурсивное удаление, `git checkout`/`git restore` для Claude Code |
| [add-session-drag-and-drop-import](../openspec/changes/add-session-drag-and-drop-import/proposal.md) | Импорт сессии перетаскиванием и автоопределение формата |

## Производительность

| Change | Область |
| --- | --- |
| [offload-session-preparation](../openspec/changes/offload-session-preparation/proposal.md) | Разбор лога и построение replay полностью вне потока интерфейса |
| [cap-long-write-steps](../openspec/changes/cap-long-write-steps/proposal.md) | Порционная выдача больших `write` и предел длительности шага |

## UX

| Change | Область |
| --- | --- |
| [add-playback-tempo-switch](../openspec/changes/add-playback-tempo-switch/proposal.md) | Переключатель темпа `cinematic` / `real` |
| [render-markdown-messages](../openspec/changes/render-markdown-messages/proposal.md) | Markdown в сообщениях ассистента |
| [add-session-search](../openspec/changes/add-session-search/proposal.md) | Поиск по диалогу и содержимому файлов |
| [add-session-export](../openspec/changes/add-session-export/proposal.md) | Экспорт и шеринг сессии в `session.v1` |
| [share-session-via-web-link](../openspec/changes/share-session-via-web-link/proposal.md) | Публикация сессии по ссылке и веб-просмотр в режиме только для чтения |

## Релиз и качество

| Change | Область |
| --- | --- |
| [add-desktop-e2e](../openspec/changes/add-desktop-e2e/proposal.md) | Desktop e2e через `tauri-driver` + msedgedriver |
| [require-signed-installers](../openspec/changes/require-signed-installers/proposal.md) | Обязательная Authenticode-подпись релизных установщиков |

## Порядок работы

1. Выберите change и сгенерируйте его `specs`, `design` и `tasks`.
2. Реализуйте задачи и обновите статус change.
3. Заархивируйте change, когда поведение закреплено в основной спецификации.
