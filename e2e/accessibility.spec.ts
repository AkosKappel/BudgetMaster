import { expect, test } from '@playwright/test'

import { expectNoAxeViolations, startDemo } from './helpers'

test('sign-in and sign-up pages have no axe violations', async ({ page }) => {
  await page.goto('/sign-in')
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await expectNoAxeViolations(page)
  await page.goto('/sign-up')
  await expect(
    page.getByRole('heading', { name: 'Create account' }),
  ).toBeVisible()
  await expectNoAxeViolations(page)
})

test('app pages have no axe violations', async ({ page }) => {
  // Eighteen pages, each loaded and scanned.
  test.setTimeout(170_000)
  await startDemo(page)
  for (const [path, heading] of [
    ['/', /Over budget by|Left to spend|Spent since/],
    ['/activity', 'Activity'],
    ['/budgets', 'Budgets'],
    ['/categories', 'Categories'],
    ['/wallets', 'Wallets'],
    ['/recurring', 'Recurring'],
    ['/reports', 'Reports'],
    ['/monthly-report', /Monthly report/],
    ['/goals', 'Goals'],
    ['/year-in-review', /in money/],
    ['/tags', 'Tags'],
    ['/import', 'Import'],
    ['/rules', 'Rules'],
    ['/spaces', 'Spaces'],
    ['/more', 'More'],
    ['/settings', 'Settings'],
    ['/ask', 'Ask your money'],
  ] as const) {
    await page.goto(path)
    await expect(
      page.getByRole('heading', { level: 1, name: heading }),
    ).toBeVisible()
    await expectNoAxeViolations(page)
  }
  // A space's own page, with its members and recent changes.
  await page.goto('/spaces')
  await page.getByRole('link', { name: /Personal/ }).click()
  await expect(
    page.getByRole('heading', { level: 1, name: /Personal/ }),
  ).toBeVisible()
  await expectNoAxeViolations(page)
})

test('open sheets and panels have no axe violations', async ({ page }) => {
  await startDemo(page)
  const addButton = page
    .getByRole('button', { name: 'Add transaction' })
    .filter({ visible: true })
  await addButton.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expectNoAxeViolations(page)
  // Escape closes the sheet and returns focus to the button that opened it.
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(addButton).toBeFocused()

  await page.goto('/activity')
  await page.getByRole('button', { name: /Filters/ }).click()
  await expect(page.getByLabel('Min amount')).toBeVisible()
  await expectNoAxeViolations(page)

  await page.goto('/categories')
  await page.getByRole('button', { name: 'New category' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expectNoAxeViolations(page)
})

// WCAG 1.4.10: content reflows at 320 CSS pixels (400 % zoom) without sideways scrolling.
test('pages reflow at 320 px without horizontal scrolling', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await startDemo(page)
  for (const path of ['/', '/activity', '/budgets', '/categories', '/more']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    // Charts measure their container after the first paint, so wait for layout to settle.
    await expect
      .poll(
        () =>
          page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth,
          ),
        { message: path },
      )
      .toBeLessThanOrEqual(0)
  }
})

test.describe('dark mode', () => {
  // The default theme follows the system, so this checks the dark tokens' contrast.
  test.use({ colorScheme: 'dark' })

  test('app pages have no axe violations in dark mode', async ({ page }) => {
    await startDemo(page)
    for (const path of ['/', '/activity', '/budgets', '/wallets', '/more']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await expectNoAxeViolations(page)
    }
  })
})

test('the welcome page has no axe violations', async ({ page }) => {
  await page.goto('/sign-up')
  await page.getByLabel('Name').fill('Axe User')
  await page.getByLabel('Email').fill(`axe-${Date.now()}@example.com`)
  await page.getByLabel('Password', { exact: true }).fill('a-long-password-1')
  await page.getByRole('button', { name: /create account/i }).click()
  await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible()
  await expectNoAxeViolations(page)
})

test('public pages have no axe violations', async ({ page }) => {
  for (const [path, heading] of [
    ['/start', /Know what you can still spend/],
    ['/about', 'About BudgetMaster'],
    ['/faq', 'Frequently asked questions'],
    ['/privacy', 'Privacy'],
    ['/terms', 'Terms of use'],
    ['/security', 'Security'],
    ['/two-factor', 'Two-step sign-in'],
    ['/forgot-password', 'Forgot password'],
    // Without a token the reset link reads as expired.
    ['/reset-password', 'Link expired'],
  ] as const) {
    await page.goto(path)
    await expect(
      page.getByRole('heading', { level: 1, name: heading }),
    ).toBeVisible()
    await expectNoAxeViolations(page)
  }
  const robots = await (await page.request.get('/robots.txt')).text()
  expect(robots).toMatch(/^Sitemap: http.*\/sitemap\.xml$/m)
  const sitemap = await (await page.request.get('/sitemap.xml')).text()
  expect(sitemap).toContain('/about</loc>')
  const securityTxt = await page.request.get('/.well-known/security.txt')
  expect(await securityTxt.text()).toContain('Contact: https://')
})

test('the language picker switches the public pages to Hungarian and Slovak', async ({
  page,
}) => {
  await page.goto('/start')
  // The picker only works once the page is hydrated, which also enables this button.
  await expect(
    page.getByRole('button', { name: 'Try the demo' }).first(),
  ).toBeEnabled()
  await page.getByLabel('Language').selectOption('hu')
  await expect(
    page.getByRole('heading', { level: 1, name: /Tudd, mennyit költhetsz/ }),
  ).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'hu')
  await expect(
    page.getByRole('button', { name: 'Demó kipróbálása' }).first(),
  ).toBeEnabled()
  await expectNoAxeViolations(page)

  await page.getByLabel('Nyelv').selectOption('sk')
  await page.goto('/faq')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Často kladené otázky' }),
  ).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'sk')
  await expectNoAxeViolations(page)
})

test('? opens the keyboard shortcuts help', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Keyboard shortcuts are for desktop')
  await startDemo(page)
  await page.keyboard.press('Shift+Slash')
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Add a transaction')
  await expectNoAxeViolations(page)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

test('signed-out visitors at the bare address get the landing page', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/start$/)
  await page.getByRole('button', { name: 'Try the demo' }).first().click()
  await expect(page.getByText(/Demo data, deleted in/)).toBeVisible()
  // Signed in (as a demo), the bare address is the app again.
  await page.goto('/')
  await expect(page).not.toHaveURL(/start/)
})

test('keyboard users can skip the navigation and keep focus after deleting', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'Keyboard walkthrough is for desktop')
  await startDemo(page)
  await page.goto('/activity')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.keyboard.press('Tab')
  const skip = page.getByRole('link', { name: 'Skip to content' })
  await expect(skip).toBeFocused()
  await expect(skip).toBeInViewport()
  await page.keyboard.press('Enter')
  await expect(page.locator('main')).toBeFocused()

  // The deleted row is gone, so focus returns to the page rather than to nothing.
  await page
    .getByRole('button', { name: /^Billa/ })
    .first()
    .focus()
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Delete transaction' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Transaction deleted')).toBeVisible()
  await expect(page.locator('main')).toBeFocused()
})

test('charts that take focus are named', async ({ page }) => {
  await startDemo(page)
  await page.goto('/reports')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  const charts = page.locator('svg.recharts-surface[tabindex="0"]')
  await expect(charts.first()).toBeVisible()
  for (const chart of await charts.all()) {
    await expect(chart).toHaveAccessibleName(/\S/)
  }
})

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })

  test('sheets appear without sliding in', async ({ page }) => {
    await startDemo(page)
    await page
      .getByRole('button', { name: /add transaction|add expense/i })
      .first()
      .click()
    await expect(page.getByRole('dialog')).toBeVisible()
    const sliding = await page.evaluate(() =>
      document
        .getAnimations()
        .filter((a) => (a as CSSAnimation).animationName?.startsWith('slide'))
        .map((a) => a.effect?.getComputedTiming().duration),
    )
    expect(sliding.every((duration) => duration === 0)).toBe(true)
  })
})
