import { expect, test } from '@playwright/test'

interface FrameStats {
  frames: number
  loadingFrames: number
}

declare global {
  interface Window {
    __pipelineFrames?: FrameStats
  }
}

test('prepares a big session without blocking animation frames', async ({ page }) => {
  await page.addInitScript(() => {
    const stats: FrameStats = { frames: 0, loadingFrames: 0 }
    window.__pipelineFrames = stats
    const tick = () => {
      stats.frames += 1
      if (document.querySelector('[data-testid="loading-badge"]')) {
        stats.loadingFrames += 1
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

  const stats = await page.evaluate(() => window.__pipelineFrames ?? { frames: 0, loadingFrames: 0 })
  expect(stats.frames).toBeGreaterThan(0)
  expect(stats.loadingFrames).toBeGreaterThan(0)
})
