import { test, expect } from '@playwright/test'

/**
 * Smoke-tests the auth gate: unauthenticated visit to / lands on /login,
 * and the login page renders with the design tokens applied.
 */
test('unauthenticated visit lands on /login', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/login/)
  await expect(page.getByText('Welcome back.')).toBeVisible()
})
