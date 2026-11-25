import { SESSION_FORMAT_VERSION, type Session, type SessionEvent } from '../model'

const STEP_COUNT = 5000
const t0 = Date.UTC(2026, 10, 26, 9, 0, 0)

/**
 * Дешёвая синтетическая сессия на несколько тысяч шагов: нужна, чтобы e2e
 * проверял отзывчивость интерфейса во время фоновой подготовки.
 */
export function createBigDemoSession(): Session {
  const events: SessionEvent[] = []

  for (let index = 0; index < STEP_COUNT; index += 1) {
    const id = `big-${index + 1}`
    const ts = t0 + index * 1000
    if (index === 0) {
      events.push({
        kind: 'user_message',
        id,
        ts,
        text: 'Сгенерируй большой проект и покажи, как меняется код шаг за шагом.',
      })
      continue
    }

    if (index % 3 === 0) {
      events.push({
        kind: 'reasoning',
        id,
        ts,
        text: `Шаг ${index}: проверяю текущее состояние файлов и планирую следующую правку, чтобы не сломать уже написанные тесты.`,
      })
      continue
    }

    events.push({
      kind: 'assistant_message',
      id,
      ts,
      text: `Шаг ${index}: обновляю реализацию и тесты. Это синтетическое сообщение имитирует длинную сессию агента без тяжёлых фикстур.`,
    })
  }

  return {
    version: SESSION_FORMAT_VERSION,
    id: 'demo-big',
    source: 'generic',
    title: 'Big demo: 5000 steps',
    directory: 'C:/work/big-demo',
    createdAt: t0,
    updatedAt: t0 + STEP_COUNT * 1000,
    events,
  }
}
