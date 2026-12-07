import { expect, test } from '@playwright/test'

interface FrameStats {
  frames: number
  loadingFrames: number
  maxLoadingGapMs: number
  workers: string[]
}

declare global {
  interface Window {
    __pipelineFrames?: FrameStats
  }
}

test('prepares a big session in a worker without blocking animation frames', async ({ page }) => {
  await page.addInitScript(() => {
    const stats: FrameStats = {
      frames: 0,
      loadingFrames: 0,
      maxLoadingGapMs: 0,
      workers: [],
    }
    window.__pipelineFrames = stats

    const NativeWorker = window.Worker
    class RecordingWorker extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        stats.workers.push(String(url))
      }
    }
    window.Worker = RecordingWorker

    let previous = performance.now()
    const tick = () => {
      const now = performance.now()
      const gap = now - previous
      previous = now
      stats.frames += 1
      if (document.querySelector('[data-testid="loading-badge"]')) {
        stats.loadingFrames += 1
        stats.maxLoadingGapMs = Math.max(stats.maxLoadingGapMs, gap)
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })

  await page.goto('/?demo=big')

  await expect(page.getByTestId('session-title')).toContainText('Big demo', {
    timeout: 60_000,
  })
  await expect(page.getByTestId('loading-badge')).toHaveCount(0)
  await expect(page.getByTestId('step-position')).toContainText('/5000')

  const stats = await page.evaluate(
    () => window.__pipelineFrames ?? { frames: 0, loadingFrames: 0, maxLoadingGapMs: 0, workers: [] },
  )
  expect(stats.frames).toBeGreaterThan(0)
  expect(stats.loadingFrames).toBeGreaterThan(0)
  expect(stats.maxLoadingGapMs).toBeLessThan(1000)
  // Регрессия вернёт синхронную подготовку, если сессия перестанет уходить в worker.
  expect(stats.workers.some((url) => url.includes('session-pipeline.worker'))).toBe(true)
})
