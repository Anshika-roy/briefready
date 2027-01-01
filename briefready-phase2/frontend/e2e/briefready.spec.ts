/**
 * Playwright E2E scenarios covering all 4 BriefReady roles.
 * NOTE: Requires `@playwright/test` and Chromium installed locally against a running server.
 */
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore - @playwright/test is an optional E2E runner dependency
import { expect, test } from '@playwright/test'

async function signIn(page: any, email: string, password: string) {
  await page.goto('/login')
  await page.getByPlaceholder('you@company.com').fill(email)
  await page.getByPlaceholder('••••••••').fill(password)
  await page.getByRole('button', { name: /Sign in/i }).click()
  await page.waitForURL('**/dashboard')
}

test('Admin can view overview, deliverables, approvals, and user history modal', async ({ page }: any) => {
  await signIn(page, 'admin@briefready.local', 'AdminPass123!')
  await expect(page.getByText('Admin overview')).toBeVisible()
  await page.goto('/deliverables')
  await expect(page.getByText('Deliverables Dashboard')).toBeVisible()
  await page.goto('/approvals')
  await expect(page.getByText('Approval Dashboard')).toBeVisible()
  await page.goto('/admin/users')
  await page.getByRole('button', { name: /History/i }).first().click()
  await expect(page.getByText(/Activity History/i)).toBeVisible()
})

test('Client can view own dashboard and access project creation wizard', async ({ page }: any) => {
  await signIn(page, 'client@briefready.local', 'DemoPass123!')
  await expect(page.getByText(/Demo Client overview/i)).toBeVisible()
  await page.goto('/projects/new')
  await expect(page.getByText('Create New Project')).toBeVisible()
})

test('Project Manager can view review requests and approvals', async ({ page }: any) => {
  await signIn(page, 'pm@briefready.local', 'DemoPass123!')
  await expect(page.getByText(/Demo Manager A overview/i)).toBeVisible()
  await page.goto('/approvals')
  await expect(page.getByText('Approval Dashboard')).toBeVisible()
})

test('Partner can view linked projects and deliverables dashboard', async ({ page }: any) => {
  await signIn(page, 'partner@briefready.local', 'DemoPass123!')
  await expect(page.getByText(/Demo Partner overview/i)).toBeVisible()
  await page.goto('/deliverables')
  await expect(page.getByText('Deliverables Dashboard')).toBeVisible()
})
