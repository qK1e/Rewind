export interface TimelineCursors {
  /** Самая правая достигнутая точка: определяет, какие блоки диалога уже появились. */
  current: number
  /** Активная точка: определяет, какой блок подсвечен. Никогда не уходит вперёд current. */
  retro: number
}

/** Допуск, на который пошаговая остановка не доходит до границы шага. */
export const STEP_END_EPSILON_MS = 1

export interface StepTarget {
  /** Начало шага, который будет проигран. */
  start: number
  /** Граница шага, на которой воспроизведение остановится. */
  end: number
}

/**
 * Первый шаг, который ещё не проигран: его конец правее текущего времени
 * больше чем на допуск. Позиция удержания `end - 1` уже относится
 * к следующему шагу, поэтому повторное воспроизведение начинает его с начала.
 */
export function stepTargetAt(ends: readonly number[], time: number): StepTarget | null {
  let start = 0
  for (const end of ends) {
    if (end - time > STEP_END_EPSILON_MS) return { start, end }
    start = end
  }
  return null
}

function clamp(value: number, total: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(value, total))
}

/**
 * Перемещение «текущего» ползунка (границы появления блоков).
 * Вправо он тянет за собой ретроспективный, только если они стоят в одной точке.
 * Влево он начинает тянуть ретроспективный, как только касается его.
 */
export function moveCurrent(
  cursors: TimelineCursors,
  value: number,
  total: number,
): TimelineCursors {
  const current = clamp(value, total)
  let retro = cursors.retro

  if (current <= retro) {
    retro = current
  } else if (retro >= cursors.current) {
    retro = current
  }

  return { current, retro: Math.min(retro, current) }
}

/**
 * Перемещение обоих ползунков в одну точку: так работают кнопки перехода
 * по шагам и клавиши-стрелки.
 */
export function seekTo(value: number, total: number): TimelineCursors {
  const at = clamp(value, total)
  return { current: at, retro: at }
}

/**
 * Перемещение «ретроспективного» ползунка (активности).
 * Он не может уйти вправо дальше текущего.
 */
export function moveRetro(
  cursors: TimelineCursors,
  value: number,
  total: number,
): TimelineCursors {
  return {
    current: cursors.current,
    retro: Math.min(clamp(value, total), cursors.current),
  }
}

/**
 * Переход к конкретному шагу: делает его активным и при необходимости
 * расширяет текущую границу, чтобы шаг появился в диалоге.
 */
export function activate(
  cursors: TimelineCursors,
  value: number,
  total: number,
): TimelineCursors {
  const retro = clamp(value, total)
  return { current: Math.max(cursors.current, retro), retro }
}

/**
 * Воспроизведение: ретроспективный ползунок идёт вперёд и, догнав текущий,
 * начинает толкать его.
 */
export function advance(
  cursors: TimelineCursors,
  value: number,
  total: number,
): TimelineCursors {
  return activate(cursors, Math.max(cursors.retro, value), total)
}
