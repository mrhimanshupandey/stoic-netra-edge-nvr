/** E2E smoke test: login -> live grid -> navigate -> settings. Run against a live stack.
 *  Requires: PLAYWRIGHT_BASE (default http://localhost:15000), ADMIN_USER/ADMIN_PASS.
 *
 *  Install once:  npm i -D @playwright/test && npx playwright install chromium
 *  Run:           npx playwright test e2e/smoke.spec.ts
 */
import { test, expect } from '@playwright/test'

const BASE = process.env.PLAYWRIGHT_BASE || 'http://127.0.0.1:15000'
const USER = process.env.ADMIN_USER || 'admin'
const PASS = process.env.ADMIN_PASS || 'netra-dev-123'

test('login -> live grid plays -> tabs navigate', async ({ page }) => {
  await page.goto(BASE)

  // login if the gate shows
  const signin = page.getByRole('button', { name: /sign in/i })
  if (await signin.count()) {
    await page.locator('input[type=text]').fill(USER)
    await page.locator('input[type=password]').fill(PASS)
    await signin.click()
  }

  // shell visible
  await expect(page.getByRole('button', { name: /sign out/i })).toBeVisible({ timeout: 10000 })

  // live grid renders tiles
  await expect(page.locator('main button.aspect-video').first()).toBeVisible()

  // navigate through hash routes
  for (const tab of ['review', 'events', 'record', 'settings']) {
    await page.evaluate((t) => { window.location.hash = `#${t}` }, tab)
    await expect(page.locator('main')).not.toBeEmpty()
  }

  // back to live
  await page.evaluate(() => { window.location.hash = '#live' })
  await expect(page.locator('main button.aspect-video').first()).toBeVisible()
})
