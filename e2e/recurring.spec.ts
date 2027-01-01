import { expect, test } from '@playwright/test'

import { startDemo } from './helpers'

// The same day of the month, `months` back (clamped like the app does).
function monthsAgo(months: number) {
  const now = new Date()
  const target = new Date(
    Date.UTC(now.getFullYear(), now.getMonth() - months, 1),
  )
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate()
  target.setUTCDate(Math.min(now.getDate(), lastDay))
  return target.toISOString().slice(0, 10)
}

test('a recurring payment records what is due, once, and can be paused', async ({
  page,
}) => {
  await startDemo(page)
  await page.goto('/recurring')
  await expect(page.getByRole('heading', { name: 'Recurring' })).toBeVisible()
  // The demo comes with salary, rent and subscriptions.
  await expect(page.getByRole('listitem').first()).toBeVisible()

  await page.getByRole('button', { name: 'New', exact: true }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel(/Amount in/).fill('30')
  await sheet.getByLabel('Category').selectOption({ label: 'Health' })
  await sheet.getByLabel(/Paid to/).fill('E2E Gym')
  await sheet.getByLabel('First payment').fill(monthsAgo(2))
  await expect(sheet.getByText(/Every month on the/)).toBeVisible()
  await sheet.getByRole('button', { name: 'Create recurring payment' }).click()
  await expect(page.getByText('Recurring payment created')).toBeVisible()

  const gym = page.getByRole('button', { name: /E2E Gym/ })
  await expect(gym).toContainText(/Next/)

  // Two months back, one month back and today.
  await page.goto('/activity?q=E2E%20Gym')
  await expect(page.getByRole('button', { name: /E2E Gym/ })).toHaveCount(3)
  await page.reload()
  await expect(page.getByRole('button', { name: /E2E Gym/ })).toHaveCount(3)

  await page.goto('/recurring')
  await gym.click()
  await page.getByRole('dialog').getByRole('button', { name: 'Pause' }).click()
  await expect(page.getByText('Paused', { exact: true })).toBeVisible()
  await expect(gym).toContainText('Paused')
})

test('a first payment far in the past is refused', async ({ page }) => {
  await startDemo(page)
  await page.goto('/recurring')
  await page.getByRole('button', { name: 'New', exact: true }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel(/Amount in/).fill('3')
  await sheet.getByLabel('Category').selectOption({ label: 'Health' })
  await sheet.getByLabel(/Paid to/).fill('E2E Daily')
  await sheet.getByLabel('Unit').selectOption('daily')
  const create = sheet.getByRole('button', { name: 'Create recurring payment' })

  await sheet.getByLabel('First payment').fill('2010-01-01')
  await create.click()
  await expect(page.getByText(/too many missed payments/)).toBeVisible()

  await sheet.getByLabel('First payment').fill('0202-01-01')
  await create.click()
  await expect(page.getByText(/between 1970 and 2100/)).toBeVisible()

  // The space still opens, and three years of daily payments are booked in one go.
  await sheet.getByLabel('First payment').fill(monthsAgo(36))
  await create.click()
  await expect(page.getByText('Recurring payment created')).toBeVisible()
  await page.goto('/activity?q=E2E%20Daily')
  await expect(
    page.getByRole('button', { name: /E2E Daily/ }).first(),
  ).toBeVisible()
})

test('a payment entered by hand every month is offered as a recurring rule', async ({
  page,
}) => {
  await startDemo(page)
  await page.goto('/recurring')
  await expect(
    page.getByText(/Recurring expenses cost .* a year/),
  ).toBeVisible()
  const suggestions = page.getByRole('region', {
    name: 'Looks like a subscription',
  })
  await suggestions
    .getByRole('button', { name: 'Make recurring: City Transit' })
    .click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Paid to (optional)')).toHaveValue(
    'City Transit',
  )
  await dialog.getByRole('button', { name: 'Create recurring payment' }).click()
  await expect(page.getByText('Recurring payment created')).toBeVisible()
  await expect(suggestions).toBeHidden()
})

test('archiving a wallet pauses its recurring payments', async ({ page }) => {
  await startDemo(page)
  await page.goto('/wallets')
  await page.getByRole('button', { name: 'New wallet' }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel('Name').fill('Forint')
  await sheet.getByLabel('Currency').selectOption('HUF')
  await sheet.getByRole('button', { name: 'Create wallet' }).click()
  await expect(page.getByText('Wallet created')).toBeVisible()

  await page.goto('/recurring')
  await page.getByRole('button', { name: 'New', exact: true }).click()
  await sheet.getByLabel('Wallet').selectOption({ label: 'Forint' })
  await sheet.getByLabel('Amount in HUF').fill('15000')
  await sheet.getByLabel('Category').selectOption({ label: 'Health' })
  await sheet.getByLabel(/Paid to/).fill('E2E Rent')
  await sheet.getByRole('button', { name: 'Create recurring payment' }).click()
  await expect(page.getByText('Recurring payment created')).toBeVisible()

  await page.goto('/wallets')
  await page.getByRole('button', { name: /^Forint/ }).click()
  await sheet.getByRole('button', { name: 'Archive' }).click()
  await expect(page.getByText('Wallet archived')).toBeVisible()

  // The rule keeps its own wallet and currency, in the list and in the form.
  await page.goto('/recurring')
  const rent = page.getByRole('button', { name: /E2E Rent/ })
  await expect(rent).toContainText('Paused')
  await expect(rent).toContainText('HUF 15,000')
  await rent.click()
  await expect(sheet.getByLabel('Amount in HUF')).toHaveValue('15000')
  await expect(sheet.getByLabel('Wallet').locator('option:checked')).toHaveText(
    'Forint',
  )
  await sheet.getByRole('button', { name: 'Resume' }).click()
  await expect(
    page.getByText(/wallet of this payment is archived/),
  ).toBeVisible()

  // Moved to an open wallet it can run again.
  await sheet.getByLabel('Wallet').selectOption({ label: 'Cash' })
  await sheet.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('Recurring payment updated')).toBeVisible()
  await rent.click()
  await sheet.getByRole('button', { name: 'Resume' }).click()
  await expect(rent).toContainText('Next')
})
