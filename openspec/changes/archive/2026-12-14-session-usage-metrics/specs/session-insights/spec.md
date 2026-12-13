# Spec Delta

## Purpose

Показать расход сессии и стоимость ходов там, где источник сообщает их достоверно: итоговые токены и стоимость из opencode v2, пер-ходовую стоимость ассистентских сообщений, usage Codex при наличии, а также длительность и объём сессии. Расширение обратно совместимо с `session.v1` и не подставляет отсутствующие значения.

## ADDED Requirements

### Requirement: Итоговый расход сессии opencode

Адаптер opencode SHALL брать итоговый расход v2-сессии из `session_v2` (`tokens_input`, `tokens_output`, `tokens_reasoning`, `tokens_cache_read`, `tokens_cache_write`, `cost`) и переносить в `Session.usage`. Пустой расход (все значения нулевые или отсутствуют) MUST NOT создавать `Session.usage`. Для устаревшей v1-схемы, где этих колонок нет, `Session.usage` SHALL отсутствовать.

#### Scenario: Итог есть
- **WHEN** v2-сессия opencode содержит ненулевые `tokens_input`, `tokens_output`, `cost` и другие счётчики
- **THEN** `Session.usage` содержит эти значения

#### Scenario: Расход нулевой или отсутствует
- **WHEN** счётчики расхода сессии равны нулю или недоступны (старая схема)
- **THEN** `Session.usage` отсутствует, а сессия загружается без ошибок

### Requirement: Стоимость и токены хода opencode

Адаптер SHALL читать стоимость и токены ассистентского сообщения v2 из `data.cost` и `data.tokens` и прикладывать полученный `usage` к последнему событию, порождённому этим сообщением. Интерфейс SHALL показывать пометку стоимости там, где у события есть `usage.cost`, и SHALL NOT показывать её иначе.

#### Scenario: Ход со стоимостью
- **WHEN** ассистентское сообщение содержит `cost` и `tokens`
- **THEN** последнее событие этого сообщения получает `usage`, а интерфейс показывает пометку стоимости у соответствующего блока

#### Scenario: Ход без стоимости
- **WHEN** ассистентское сообщение не содержит `cost`/`tokens`
- **THEN** события не получают `usage`, пометка не показывается

### Requirement: Расход сессии Codex

Адаптер Codex SHALL читать итог из `event_msg.token_count` → `info.total_token_usage` (`input_tokens`, `cached_input_tokens`, `output_tokens`, `reasoning_output_tokens`) и переносить в `Session.usage`, используя последнюю такую запись. Если запись `token_count` отсутствует, `Session.usage` SHALL отсутствовать, а значения MUST NOT синтезироваться.

#### Scenario: token_count присутствует
- **WHEN** rollout содержит `event_msg` типа `token_count` с `info.total_token_usage`
- **THEN** `Session.usage` содержит вход, кэш-чтение, выход и reasoning из этой записи

#### Scenario: token_count отсутствует
- **WHEN** rollout не содержит `token_count`
- **THEN** `Session.usage` отсутствует, а сессия загружается без ошибок

### Requirement: Длительность сессии

Для opencode система SHALL брать длительность как размах событий сессии (от первого до последнего timestamp) — `time_busy` и `time_idle` являются метками времени, а не длительностью; для Codex SHALL суммировать `duration_ms` записей `task_complete`. При отсутствии данных `Session.durationMs` SHALL отсутствовать.

#### Scenario: У открытой сессии opencode есть события
- **WHEN** сессия opencode содержит не менее двух событий с положительными timestamp'ами
- **THEN** `Session.durationMs` равен разности последнего и первого timestamp'а

#### Scenario: Событий недостаточно
- **WHEN** у сессии opencode меньше двух событий с timestamp'ами или размах нулевой
- **THEN** `Session.durationMs` отсутствует, а длительность не показывается

#### Scenario: Длительность Codex
- **WHEN** rollout содержит `task_complete` с `duration_ms`
- **THEN** `Session.durationMs` равен сумме длительностей задач

### Requirement: Показ метрик сессии

Интерфейс SHALL показывать в шапке строку метрик с известными значениями: токены (вход, выход, reasoning, кэш), стоимость, длительность, число шагов и вызовов инструментов. Отсутствующие значения SHALL NOT подставляться и SHALL NOT показываться как ноль. Если известных метрик нет, строка SHALL NOT отображаться.

#### Scenario: Метрики известны
- **WHEN** у сессии есть `usage` и/или `durationMs`
- **THEN** в шапке показаны соответствующие значения, а число шагов и вызовов инструментов выведено из загруженной сессии

#### Scenario: Метрик нет
- **WHEN** у сессии нет `usage` и `durationMs`
- **THEN** строка метрик не отображается

### Requirement: Переносимость расхода в session.v1

Поля `usage` и `durationMs` SHALL быть необязательным расширением `session.v1`; версия формата SHALL NOT меняться. Санитизация SHALL сохранять их без изменений, а импорт SHALL читать `usage` обратно. Сессия без `usage` SHALL оставаться валидной.

#### Scenario: Экспорт и повторный импорт
- **WHEN** сессия с `usage` и `durationMs` сериализуется и импортируется снова
- **THEN** импортированная сессия содержит те же значения

#### Scenario: Сессия без расхода
- **WHEN** сессия без `usage` сериализуется и импортируется
- **THEN** импорт проходит без ошибок, поле `usage` остаётся отсутствующим
