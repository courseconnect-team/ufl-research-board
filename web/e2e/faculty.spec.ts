import { expect, test } from '@playwright/test';
import { ADMIN_EMAIL } from '../playwright.config';
import {
  adminToken,
  card,
  fillApplication,
  selectOption,
  signInViaUi,
  signUpViaUi,
  uniqueEmail,
} from './helpers';

test('faculty sign-up waits for admin approval, then posts and reviews applicants', async ({ browser }) => {
  await adminToken(); // make sure the verified admin account exists
  const facultyEmail = uniqueEmail('prof');
  const title = `Quantum Lab ${Date.now()}`;

  // 1. Faculty signs up and is held at student level.
  const faculty = await (await browser.newContext()).newPage();
  await signUpViaUi(faculty, {
    email: facultyEmail,
    firstName: 'Grace',
    lastName: 'Hopper',
    faculty: { department: 'ECE', title: 'Associate Professor' },
  });
  await expect(faculty.getByText('Your faculty account is awaiting approval')).toBeVisible();
  await expect(faculty.getByRole('link', { name: 'Manage' })).toHaveCount(0);

  // 2. The admin sees it in the queue (and the nav badge) and approves it.
  const admin = await (await browser.newContext()).newPage();
  await signInViaUi(admin, ADMIN_EMAIL);
  await admin.getByRole('link', { name: /Admin/ }).click();
  const row = admin.getByRole('row').filter({ hasText: facultyEmail });
  await expect(row).toContainText('Associate Professor');
  await expect(row).toContainText('ECE');
  await row.getByRole('button', { name: 'Approve' }).click();
  await expect(admin.getByText('Grace Hopper is now faculty')).toBeVisible();
  await expect(row).toHaveCount(0);
  await admin.getByRole('button', { name: 'Approved' }).click();
  await expect(admin.getByRole('row').filter({ hasText: facultyEmail })).toBeVisible();

  // 3. Faculty can now post a position.
  await faculty.reload();
  await expect(faculty.getByText('Your faculty account is awaiting approval')).toHaveCount(0);
  await faculty.getByRole('link', { name: 'Manage' }).click();
  await faculty.getByRole('button', { name: 'Post a position' }).first().click();
  const form = faculty.getByRole('dialog');
  await form.getByLabel('Title').fill(title);
  await form.getByLabel('Description').fill('Simulate qubits with tensor networks.');
  await selectOption(faculty, 'Nature of job', 'Research Assistant', form);
  await form.getByLabel('Terms', { exact: true }).click();
  await faculty.getByRole('option').first().click();
  await faculty.keyboard.press('Escape');
  await form.getByLabel('Student levels', { exact: true }).click();
  await faculty.getByRole('option', { name: 'Senior' }).click();
  await faculty.keyboard.press('Escape');
  await form.getByLabel('Compensation').fill('$15/hr');
  await form.getByLabel('Hours per week').fill('10-15');
  const deadline = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
  await form.getByLabel('Application deadline').fill(deadline);
  await form.getByRole('button', { name: 'Post position' }).click();
  await expect(faculty.getByText('Position posted.')).toBeVisible();
  await expect(card(faculty, title)).toContainText('0 applicants');

  // 4. A student applies.
  const student = await (await browser.newContext()).newPage();
  const studentEmail = uniqueEmail('student');
  await signUpViaUi(student, { email: studentEmail, firstName: 'Alan', lastName: 'Turing' });
  await student.getByLabel('Search positions').fill(title);
  await card(student, title).getByRole('button', { name: 'Apply' }).click();
  await fillApplication(student);
  await student.getByRole('dialog').getByRole('button', { name: 'Submit application' }).click();
  await expect(card(student, title).getByText('Applied · Pending')).toBeVisible();

  // 5. Faculty reviews and approves (the API emails the student).
  await faculty.reload();
  await expect(card(faculty, title)).toContainText('1 applicant');
  await card(faculty, title).getByRole('link', { name: 'Applicants' }).click();
  await expect(faculty).toHaveURL(/\/manage\/[^/]+\/applicants$/);
  await expect(faculty.getByRole('heading', { name: title })).toBeVisible();
  const applicantRow = faculty.getByRole('row').filter({ hasText: 'Alan Turing' });
  await applicantRow.getByRole('button', { name: 'Review Alan Turing' }).click();
  const review = faculty.getByRole('dialog');
  await expect(review.getByText('I built a line-following robot.')).toBeVisible();
  await review.getByRole('button', { name: 'Approve' }).click();
  await expect(faculty.getByText("Approved Alan Turing. They'll get an email.")).toBeVisible();
  await expect(review.getByText('Approved', { exact: true })).toBeVisible();
  await review.getByRole('button', { name: 'Close' }).click();
  await expect(applicantRow.getByText('Approved', { exact: true })).toBeVisible();

  // 6. The student sees the decision.
  await student.getByRole('link', { name: 'My applications' }).click();
  await expect(student.getByRole('heading', { name: 'My applications' })).toBeVisible();
  await expect(student.getByText(title)).toBeVisible();
  await expect(student.getByText('Approved', { exact: true })).toBeVisible();
});

test('a denied faculty request shows the reason and can be re-sent', async ({ browser }) => {
  await adminToken();
  const email = uniqueEmail('denied');
  const requester = await (await browser.newContext()).newPage();
  await signUpViaUi(requester, {
    email,
    firstName: 'Not',
    lastName: 'Faculty',
    faculty: { department: 'CISE', title: 'Professor' },
  });

  const admin = await (await browser.newContext()).newPage();
  await signInViaUi(admin, ADMIN_EMAIL);
  await admin.goto('/admin/faculty-requests');
  await admin.getByRole('row').filter({ hasText: email }).getByRole('button', { name: 'Deny' }).click();
  await admin.getByLabel('Reason (optional)').fill('Not on the faculty roster.');
  await admin.getByRole('button', { name: 'Deny request' }).click();
  await expect(admin.getByText("They'll get an email.")).toBeVisible();

  await requester.reload();
  await expect(requester.getByText('Reason: Not on the faculty roster.')).toBeVisible();
  await requester.getByRole('button', { name: 'Request again' }).click();
  await selectOption(requester, 'Department', /^CISE ·/, requester.getByRole('dialog'));
  await requester.getByRole('dialog').getByLabel('Title').fill('Professor');
  await requester.getByRole('button', { name: 'Send request' }).click();
  await expect(requester.getByText('Your faculty account is awaiting approval')).toBeVisible();
});
