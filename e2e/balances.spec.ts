import { expect, test } from '@playwright/test'

import { confirmEmail, expectNoAxeViolations, startDemo } from './helpers'

test('an expense paid by one member shows who owes whom, and can be settled', async ({
  page,
  browser,
}) => {
  await startDemo(page)
  await page.goto('/spaces')
  await page.getByRole('button', { name: 'New space' }).click()
  await page.getByLabel('Name').fill('E2E Split')
  await page.getByRole('button', { name: 'Create space' }).click()
  await expect(
    page.getByRole('heading', { level: 1, name: 'E2E Split' }),
  ).toBeVisible()
  const email = `split-${Date.now()}@example.com`
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByRole('button', { name: 'Create invite link' }).click()
  const link = await page.getByLabel('Invite link').inputValue()

  // The flatmate signs up and joins.
  const other = await browser.newContext()
  const flatmate = await other.newPage()
  const invitePath = new URL(link).pathname
  await flatmate.goto(
    `/sign-up?${new URLSearchParams({ redirect: invitePath })}`,
  )
  await flatmate.getByLabel('Name').fill('Flatmate')
  await flatmate.getByLabel('Email').fill(email)
  await flatmate
    .getByLabel('Password', { exact: true })
    .fill('a-long-password-1')
  await flatmate.getByRole('button', { name: /create account/i }).click()
  // The account exists, but the address is not confirmed yet.
  await expect(
    flatmate.getByText(`Confirm ${email} first, then you can join.`),
  ).toBeVisible()
  await expect(flatmate.getByRole('button', { name: /^Join/ })).toHaveCount(0)
  await flatmate
    .getByRole('button', { name: 'Send confirmation email' })
    .click()
  await expect(flatmate.getByText(/Confirmation email sent/)).toBeVisible()
  await expectNoAxeViolations(flatmate)
  await confirmEmail(flatmate, email, invitePath)
  await flatmate.getByRole('button', { name: 'Join E2E Split' }).click()
  await expect(flatmate).not.toHaveURL(/\/invite\//)

  // The owner adds a wallet and an expense they paid themselves.
  await page.goto('/wallets')
  await page.getByRole('button', { name: 'New wallet' }).click()
  const walletSheet = page.getByRole('dialog')
  await walletSheet.getByLabel('Name').fill('Out of pocket')
  await walletSheet.getByRole('button', { name: 'Create wallet' }).click()
  await expect(page.getByText('Wallet created')).toBeVisible()

  await page
    .getByRole('button', { name: 'Add transaction' })
    .filter({ visible: true })
    .first()
    .click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel('Amount').fill('80')
  await sheet.getByLabel('Paid to').fill('Hardware store')
  await sheet.getByText('Groceries', { exact: true }).click()
  await sheet.getByLabel('Paid by').selectOption({ label: 'Demo user (you)' })
  await sheet.getByRole('button', { name: /save/i }).click()
  await expect(page.getByText('Expense saved')).toBeVisible()

  await page.goto('/spaces')
  await page.getByRole('link', { name: /E2E Split/ }).click()
  const balances = page.getByRole('region', { name: 'Balances' })
  await expect(balances).toContainText('gets back €40.00')
  await expect(balances).toContainText('Flatmate pays you €40.00')

  // Both press "Mark as paid"; the flatmate's page does not hear of the other press.
  await flatmate.route('**/api/live', (route) => route.abort())
  await flatmate.goto(new URL(page.url()).pathname)
  const theirs = flatmate.getByRole('region', { name: 'Balances' })
  await expect(theirs).toContainText('You pay Demo user €40.00')
  await balances.getByRole('button', { name: 'Mark as paid' }).click()
  await expect(page.getByText('Payment recorded')).toBeVisible()
  await theirs.getByRole('button', { name: 'Mark as paid' }).click()
  await expect(flatmate.getByText(/already marked as paid/)).toBeVisible()
  await expect(balances).not.toContainText('owes')
  const paid = balances.getByText('Flatmate paid you €40.00')
  await expect(paid).toHaveCount(1)
  await expect(theirs.getByText('You paid Demo user €40.00')).toHaveCount(1)

  // Undone, the debt is open again.
  await balances.getByRole('button', { name: /^Undo: Flatmate/ }).click()
  await expect(page.getByText('Payment undone')).toBeVisible()
  await expect(paid).toHaveCount(0)
  await expect(balances).toContainText('Flatmate pays you €40.00')
  // At the same moment: still one payment.
  await flatmate.reload()
  await expect(theirs).toContainText('You pay Demo user €40.00')
  await Promise.all(
    [balances, theirs].map((region) =>
      region.getByRole('button', { name: 'Mark as paid' }).click(),
    ),
  )
  await expect(theirs.getByText('You paid Demo user €40.00')).toHaveCount(1)
  await page.reload()
  await expect(paid).toHaveCount(1)

  // What was settled stays settled when the flatmate deletes their account.
  await flatmate.goto('/settings')
  await flatmate.getByRole('button', { name: 'Delete account' }).click()
  const confirm = flatmate.getByRole('dialog')
  await confirm.getByLabel('Your password').fill('a-long-password-1')
  await confirm.getByRole('button', { name: /delete/i }).click()
  await expect(flatmate).toHaveURL(/sign-in|start/)
  await other.close()
  await page.reload()
  await expect(balances).toContainText('A former member paid you €40.00')
  await expect(balances).toContainText('settled up')
  await expect(balances).not.toContainText('gets back')

  // Signing up keeps the demo, including who paid what.
  await page.goto('/sign-up')
  await page.getByLabel('Name').fill('Keeper')
  await page.getByLabel('Email').fill(`keeper-${Date.now()}@example.com`)
  await page.getByLabel('Password', { exact: true }).fill('a-long-password-1')
  await page.getByRole('button', { name: /create account/i }).click()
  await expect(page).not.toHaveURL(/sign-up/)
  await page.goto('/spaces')
  await page.getByRole('link', { name: /E2E Split/ }).click()
  await expect(balances).toContainText('A former member paid you €40.00')
  await expect(balances).toContainText('settled up')
  await expect(balances).not.toContainText('gets back')
})
