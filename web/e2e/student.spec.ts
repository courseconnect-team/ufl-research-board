import { expect, test } from '@playwright/test';
import { ADMIN_EMAIL } from '../playwright.config';
import { adminToken, card, createListingViaApi, fillApplication, selectOption, signUpViaUi, uniqueEmail } from './helpers';

test('signed-out visitors are sent to sign in', async ({ page }) => {
  await page.goto('/my-applications');
  await expect(page).toHaveURL(/\/signin\?next=%2Fmy-applications/);
});

test('a student finds a position, applies once, and tracks it', async ({ page }) => {
  const title = `Robotics ${Date.now()}`;
  await createListingViaApi(title);
  await signUpViaUi(page, { email: uniqueEmail('student'), firstName: 'Ada', lastName: 'Lovelace' });

  // Server-side search and filters.
  await page.getByLabel('Search positions').fill(title);
  await selectOption(page, 'Student level', 'Senior');
  const listing = card(page, title);
  await expect(listing).toBeVisible();
  // Search is fuzzy and matches any word, so other "Robotics …" listings from
  // earlier runs may show too: check the filtered summary, not an exact count.
  await expect(page.getByText(/^\d+ positions? found$/)).toBeVisible();

  await listing.getByRole('button', { name: 'Apply' }).click();
  const dialog = page.getByRole('dialog');
  // Name is prefilled from sign-up.
  await expect(dialog.getByLabel('First name')).toHaveValue('Ada');

  // Client-side checks match the API's rules.
  await dialog.getByLabel('Phone').fill('123');
  await dialog.getByRole('button', { name: 'Submit application' }).click();
  await expect(dialog.getByText('Enter a valid phone number, e.g. 352-555-1234.')).toBeVisible();

  await fillApplication(page);
  await dialog.getByRole('button', { name: 'Submit application' }).click();
  await expect(page.getByText('Application submitted!')).toBeVisible();

  // One application per listing: the Apply button is gone for good.
  await expect(listing.getByText('Applied · Pending')).toBeVisible();
  await expect(listing.getByRole('button', { name: 'Apply' })).toHaveCount(0);
  await listing.getByRole('heading', { name: title }).click();
  await expect(page.getByRole('dialog').getByText('Applied · Pending')).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Apply' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Close' }).click();

  await page.reload();
  await page.getByLabel('Search positions').fill(title);
  await expect(card(page, title).getByText('Applied · Pending')).toBeVisible();

  await page.getByRole('link', { name: 'My applications' }).click();
  await expect(page.getByRole('heading', { name: 'My applications' })).toBeVisible();
  await expect(page.getByText(title)).toBeVisible();
  await expect(page.getByText('Pending', { exact: true })).toBeVisible();

  // Students don't get the faculty or admin pages.
  await expect(page.getByRole('link', { name: 'Manage' })).toHaveCount(0);
  await page.goto('/manage');
  await expect(page.getByText("Your account doesn't have access to this page.")).toBeVisible();
});

test('forgot password swaps in a reset form and back', async ({ page }) => {
  await adminToken(); // an account that exists, so the emulator accepts the reset
  await page.goto('/signin');
  await page.getByLabel('Email').fill(ADMIN_EMAIL);
  await page.getByRole('button', { name: 'Forgot password?' }).click();

  // Only the email is asked for, carried over from the sign-in form.
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
  await expect(page.getByLabel('Password')).toHaveCount(0);
  await expect(page.getByLabel('Email')).toHaveValue(ADMIN_EMAIL);

  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await expect(page.getByText(ADMIN_EMAIL)).toBeVisible();

  await page.getByRole('button', { name: 'Back to sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByLabel('Email')).toHaveValue(ADMIN_EMAIL);
});
