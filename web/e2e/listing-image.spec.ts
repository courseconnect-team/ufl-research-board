import { expect, Locator, Page, test as base } from '@playwright/test';
import { ADMIN_EMAIL, API_URL, EMULATOR_URL } from '../playwright.config';
import { adminToken, api, card, fillApplication, PASSWORD, selectOption, signInViaUi, uniqueEmail } from './helpers';

// Unless a test is about who may do what, listings belong to the admin account,
// who sees the same Manage page and form as faculty.

/** Opens a separate browser window, for another person. It's closed when the test ends. */
type NewWindow = () => Promise<Page>;
const test = base.extend<{ newWindow: NewWindow }>({
  newWindow: async ({ browser }, use) => {
    const windows: Page[] = [];
    await use(async () => {
      const page = await (await browser.newContext()).newPage();
      windows.push(page);
      return page;
    });
    for (const page of windows) await page.context().close();
  },
});
test.setTimeout(120_000); // several of these sign in as two or three people

// ------------------------------------------------------- who can do what

test('faculty can post an image, and co-faculty can replace it but not delete the listing', async ({ newWindow }) => {
  const title = `Shared ${Date.now()}`;
  const [owner, coFaculty, unrelated] = [await account('FACULTY'), await account('FACULTY'), await account('FACULTY')];

  const ownerPage = await signIn(newWindow, owner.email);
  await openNewListing(ownerPage);
  await fillListing(ownerPage, title);
  await ownerPage.getByRole('dialog').getByLabel('Co-faculty emails').fill(coFaculty.email);
  await chooseImage(ownerPage, 'red');
  await save(ownerPage);
  await expectBanner(ownerPage, title, 'red');

  const coPage = await signIn(newWindow, coFaculty.email);
  await coPage.goto('/manage');
  await expectBanner(coPage, title, 'red');
  await clickEdit(coPage, title);
  await chooseImage(coPage, 'green');
  await save(coPage);
  await ownerPage.reload();
  await expectBanner(ownerPage, title, 'green');

  // Co-faculty can't delete the listing, on the page or by asking the API directly.
  await expect(card(coPage, title).getByRole('button', { name: 'Edit', exact: true })).toBeVisible();
  await expect(card(coPage, title).getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);
  const [listing] = await listingsTitled(title, owner.token);
  expect((await api(coFaculty.token, `/listings/${listing.id}`, { method: 'DELETE' })).status).toBe(403);
  expect((await api(owner.token, `/listings/${listing.id}`)).status).toBe(200);

  // Other faculty see the image on the board, but have no way to change it.
  const unrelatedPage = await signIn(newWindow, unrelated.email);
  await search(unrelatedPage, title);
  await expectBanner(unrelatedPage, title, 'green');
  await unrelatedPage.goto('/manage');
  await expect(unrelatedPage.getByText('No positions yet')).toBeVisible();
});

test('a student sees the image but cannot change it', async ({ page, newWindow }) => {
  const title = `Look only ${Date.now()}`;
  const owner = await account('FACULTY');
  const student = await account('STUDENT');
  const id = await postListing(title, { as: owner.token });
  await uploadImage(page, id, 'red', owner.token);
  const image = await imageId(id);

  const studentPage = await signIn(newWindow, student.email);
  await search(studentPage, title);
  await expectBanner(studentPage, title, 'red');
  const controls = studentPage.getByRole('button', { name: /\b(edit|delete|remove|replace|upload)\b/i });
  await expect(controls).toHaveCount(0);
  await card(studentPage, title).getByRole('heading', { name: title }).click();
  await expect(studentPage.getByRole('dialog').getByText('Faculty contact')).toBeVisible();
  await expect(controls).toHaveCount(0);
  await expect(studentPage.locator('input[type="file"]')).toHaveCount(0);
  await studentPage.goto('/manage');
  await expect(studentPage.getByText("Your account doesn't have access to this page.")).toBeVisible();

  // Skipping the website doesn't help.
  expect(await sendImage('PUT', id, student.token, await picture(page, 'green', 'image/jpeg'))).toBe(403);
  expect(await sendImage('DELETE', id, student.token)).toBe(403);
  expect(await imageId(id)).toBe(image);
});

test('a phone photo shows upright on the card, and its link is refused once signed out', async ({
  page,
  newWindow,
  request,
}) => {
  const title = `Photo ${Date.now()}`;
  await postListing(title);
  await openManagePage(page);
  await clickEdit(page, title);
  await chooseImage(page, await phonePhoto(page));
  await save(page);
  await expectBanner(page, title, { left: 'green', right: 'red' });

  // A student sees it too. Listen before signing in, because the board loads images right away.
  const student = await newWindow();
  const imageLoaded = student.waitForResponse((r) => r.url().includes('/listing-images/') && r.ok());
  await signInViaUi(student, (await account('STUDENT')).email);
  await search(student, title);
  await expectBanner(student, title, { left: 'green', right: 'red' });

  // The same link, opened by someone who isn't signed in.
  expect((await request.get((await imageLoaded).url())).status()).toBe(401);
});

// ------------------------------------------------------- editing

test('an image can be replaced and removed, and the last choice before saving wins', async ({ page }) => {
  const title = `Replace ${Date.now()}`;
  await postListing(title);
  await openManagePage(page);
  const originalBanner = await bannerColors(page, title);

  await clickEdit(page, title);
  await chooseImage(page, 'red');
  await chooseImage(page, await picture(page, 'green', 'image/webp'));
  await save(page);
  await expectBanner(page, title, 'green');

  await clickEdit(page, title);
  await removeImage(page);
  await chooseImage(page, 'red');
  await save(page);
  await expectBanner(page, title, 'red');

  await clickEdit(page, title);
  await removeImage(page);
  await save(page);
  await page.reload();
  await expectBanner(page, title, originalBanner);
});

test('editing every other field leaves the image alone', async ({ page }) => {
  const title = `All fields ${Date.now()}`;
  const newTitle = `${title} renamed`;
  const id = await postListing(title);
  await uploadImage(page, id, 'red');
  const image = await imageId(id);
  const coFaculty = await account('FACULTY');
  await openManagePage(page);
  await clickEdit(page, title);
  const before = await formValues(page);

  const form = page.getByRole('dialog');
  for (const [label, value] of Object.entries({
    Title: newTitle,
    Description: 'New description',
    Compensation: '$20/hr',
    'Hours per week': '5',
    'Application deadline': '2098-02-03',
    'Faculty contact': 'Dr. New',
    'PhD student contact': 'New Student',
    Website: 'https://new.example.com',
    Prerequisites: 'New prerequisites',
    'Application requirements': 'New requirements',
    'Co-faculty emails': coFaculty.email,
  })) {
    await form.getByLabel(label).fill(value);
  }
  await selectOption(page, 'Department', /^ECE ·/, form);
  await selectOption(page, 'Nature of job', 'Field Work', form);
  const [term, otherTerm] = await offeredTerms();
  await switchChoice(page, 'Terms', term, otherTerm);
  await switchChoice(page, 'Student levels', 'Senior', 'Graduate');
  const typed = await formValues(page);
  for (const label of FIELDS) expect(typed[label], `${label} was changed`).not.toBe(before[label]);
  await save(page);

  await page.reload();
  await expectBanner(page, newTitle, 'red');
  expect(await imageId(id)).toBe(image);
  await clickEdit(page, newTitle);
  expect(await formValues(page)).toEqual(typed);
});

test('changing only the image leaves every field alone', async ({ page }) => {
  const title = `Image only ${Date.now()}`;
  const id = await postListing(title);
  await uploadImage(page, id, 'red');
  await openManagePage(page);
  await clickEdit(page, title);
  const before = await formValues(page);
  await chooseImage(page, 'green');
  await save(page);

  await page.reload();
  await expectBanner(page, title, 'green');
  await clickEdit(page, title);
  expect(await formValues(page)).toEqual(before);
});

test('cancelling a new image or a removal changes nothing', async ({ page }) => {
  const title = `Cancel ${Date.now()}`;
  const id = await postListing(title);
  await uploadImage(page, id, 'red');
  const image = await imageId(id);
  await openManagePage(page);

  for (const change of [() => chooseImage(page, 'green'), () => removeImage(page)]) {
    await clickEdit(page, title);
    await change();
    await closeForm(page);
    // Saving the reopened form would apply any choice left over from before.
    await clickEdit(page, title);
    await save(page);
    await page.reload();
    await expectBanner(page, title, 'red');
    expect(await imageId(id)).toBe(image);
  }
});

test('an image never carries over to the next listing', async ({ page }) => {
  const now = Date.now();
  const [first, second, third] = [`First ${now}`, `Second ${now}`, `Third ${now}`];
  await postListing(first);
  await postListing(second);
  await openManagePage(page);
  await clickEdit(page, first);
  await chooseImage(page, 'red');
  await closeForm(page);

  await clickEdit(page, second);
  await save(page);
  await openNewListing(page);
  await fillListing(page, third);
  await save(page);

  for (const title of [first, second, third]) {
    const [listing] = await listingsTitled(title);
    expect(listing.imageId, title).toBeFalsy();
  }
});

// ------------------------------------------------------- mistakes and failures

test('a form mistake does not lose the chosen image', async ({ page }) => {
  const title = `Mistake ${Date.now()}`;
  await openManagePage(page);
  await openNewListing(page);
  await fillListing(page, title);
  const compensation = page.getByRole('dialog').getByLabel('Compensation');
  await compensation.fill('');
  await chooseImage(page, 'red');
  await submitButton(page).click();
  await expect(page.getByText('Compensation is required.')).toBeVisible();

  await compensation.fill('3 credits');
  await save(page);
  await expectBanner(page, title, 'red');
  expect(await listingsTitled(title)).toHaveLength(1);
});

test('a file that is not an image shows an error and keeps what was typed', async ({ page }) => {
  const title = `Wrong file ${Date.now()}`;
  await postListing(title);
  await openManagePage(page);
  await clickEdit(page, title);
  const form = page.getByRole('dialog');
  await form.getByLabel('Title').fill(`${title} typed`);
  await expect(form.getByRole('alert')).toHaveCount(0);

  await chooseFile(page, {
    name: 'photo.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from('This is not a picture.'),
  });

  await expect(form.getByRole('alert')).toBeVisible();
  await expect(form.getByLabel('Title')).toHaveValue(`${title} typed`);
});

test('retrying after a failed image upload does not post the listing twice', async ({ page }) => {
  const title = `Retry ${Date.now()}`;
  await postWhileImagesFail(page, title);
  await expect(page.getByRole('dialog').getByLabel('Title')).toHaveValue(title);

  await save(page);
  await expectBanner(page, title, 'red');
  expect(await listingsTitled(title)).toHaveLength(1);
});

test('text can be changed before retrying a failed image upload', async ({ page }) => {
  const title = `Retry edited ${Date.now()}`;
  const newTitle = `${title} renamed`;
  await postWhileImagesFail(page, title);

  // The first try already saved the listing, so the form must not conflict with itself.
  await page.getByRole('dialog').getByLabel('Title').fill(newTitle);
  await save(page);
  await expectBanner(page, newTitle, 'red');
  expect(await listingsTitled(newTitle)).toHaveLength(1);
  expect(await listingsTitled(title)).toHaveLength(0);
});

test('giving up after a failed image upload does not affect the next listing', async ({ page }) => {
  const now = Date.now();
  const [first, second] = [`Gave up ${now}`, `Next ${now}`];
  await postWhileImagesFail(page, first);
  await closeForm(page);

  await openNewListing(page);
  await fillListing(page, second);
  await page.getByRole('dialog').getByLabel('Description').fill('A different lab.');
  await save(page);

  expect(await listingsTitled(first)).toMatchObject([{ description: DESCRIPTION }]);
  const next = await listingsTitled(second);
  expect(next).toMatchObject([{ description: 'A different lab.' }]);
  expect(next[0].imageId).toBeFalsy();
});

// ------------------------------------------------------- two people editing one listing

test('a text edit keeps an image saved meanwhile, and the later of two images wins', async ({ page, newWindow }) => {
  const title = `Together ${Date.now()}`;
  const newTitle = `${title} renamed`;
  const { owner, coFaculty } = await openFormForTwo(page, newWindow, title);
  await chooseImage(owner, 'green');
  await save(owner);
  await coFaculty.getByRole('dialog').getByLabel('Title').fill(newTitle);
  await save(coFaculty);
  for (const person of [owner, coFaculty]) {
    await person.reload();
    await expectBanner(person, newTitle, 'green');
  }

  await clickEdit(owner, newTitle);
  await clickEdit(coFaculty, newTitle);
  await chooseImage(coFaculty, 'green');
  await chooseImage(owner, 'red');
  await save(owner);
  await expectBanner(owner, newTitle, 'red');
  await save(coFaculty);
  for (const person of [owner, coFaculty]) {
    await person.reload();
    await expectBanner(person, newTitle, 'green');
  }
});

test('an out-of-date text edit is refused, and nothing typed is lost', async ({ page, newWindow }) => {
  const title = `Conflict ${Date.now()}`;
  const newTitle = `${title} renamed`;
  const { owner, coFaculty, id } = await openFormForTwo(page, newWindow, title);
  await owner.getByRole('dialog').getByLabel('Description').fill('From the owner');
  await save(owner);

  const form = coFaculty.getByRole('dialog');
  await form.getByLabel('Title').fill(newTitle);
  await chooseImage(coFaculty, 'green');
  for (let attempt = 1; attempt <= 2; attempt++) {
    await submitButton(coFaculty).click();
    await coFaculty.waitForTimeout(1000); // the message may still be there from the first attempt
    await expect(form.getByText(/someone else changed this listing/i)).toBeVisible();
    await expect(form.getByLabel('Title')).toHaveValue(newTitle);
    expect(await getListing(id)).toMatchObject({ title, description: 'From the owner' });
  }

  await coFaculty.reload();
  await expectBanner(coFaculty, title, 'red');
  await clickEdit(coFaculty, title);
  await expect(form.getByLabel('Description')).toHaveValue('From the owner');
  await form.getByLabel('Title').fill(newTitle);
  await save(coFaculty);
  expect(await getListing(id)).toMatchObject({ title: newTitle, description: 'From the owner' });
});

test("changing only the image works after someone else's text edit", async ({ page, newWindow }) => {
  const title = `Image after text ${Date.now()}`;
  const { owner, coFaculty, id } = await openFormForTwo(page, newWindow, title);
  await owner.getByRole('dialog').getByLabel('Description').fill('From the owner');
  await save(owner);

  await chooseImage(coFaculty, 'green');
  await save(coFaculty);
  await coFaculty.reload();
  await expectBanner(coFaculty, title, 'green');
  expect(await getListing(id)).toMatchObject({ title, description: 'From the owner' });
});

// ------------------------------------------------------- the board

test('one broken image does not break the board', async ({ page, newWindow }) => {
  const now = Date.now();
  const [broken, working] = [`Broken ${now}`, `Working ${now}`];
  const brokenId = await postListing(broken);
  await uploadImage(page, await postListing(working), 'red');
  const student = await signIn(newWindow, (await account('STUDENT')).email);
  await search(student, String(now));
  const departmentBanner = await bannerColors(student, broken); // it has no image yet

  await uploadImage(page, brokenId, 'green');
  let failures = 0;
  await student.route(`**/listing-images/${await imageId(brokenId)}*`, (route) => {
    failures++;
    return route.abort();
  });
  await student.reload();
  await search(student, String(now));
  await expect.poll(() => failures, { message: 'the page asked for the broken image' }).toBeGreaterThan(0);
  await expectBanner(student, working, 'red');
  await expectBanner(student, broken, departmentBanner);
  await applyFromCard(student, broken);
});

test('a student can find, open and apply to a listing with an image', async ({ page, newWindow }) => {
  const title = `Journey ${Date.now()}`;
  await uploadImage(page, await postListing(title), 'red');
  const student = await signIn(newWindow, (await account('STUDENT')).email);
  await search(student, title);
  await expectBanner(student, title, 'red');

  await card(student, title).getByRole('heading', { name: title }).click();
  const dialog = student.getByRole('dialog');
  await expect(dialog.getByText(DESCRIPTION)).toBeVisible();
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await submitApplication(student);

  await expect(card(student, title).getByText('Applied · Pending')).toBeVisible();
  await expectBanner(student, title, 'red');
});

test('deleting a listing removes it and its image, but not the application', async ({ page, newWindow }) => {
  const title = `Delete ${Date.now()}`;
  const id = await postListing(title);
  await uploadImage(page, id, 'red');
  const image = await imageId(id);
  const applicant = await account('STUDENT');
  const student = await signIn(newWindow, applicant.email);
  await search(student, title);
  await applyFromCard(student, title);
  expect(await imageStatus(image, applicant.token)).toBe(200);

  await openManagePage(page);
  await card(page, title).getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Position deleted.')).toBeVisible();
  await expect(card(page, title)).toHaveCount(0);
  await page.reload();
  await search(page, title);
  await expect(card(page, title)).toHaveCount(0);

  await student.reload();
  await search(student, title);
  await expect(card(student, title)).toHaveCount(0);
  expect(await imageStatus(image, applicant.token)).toBe(404);
  await student.goto('/my-applications');
  await expect(student.locator('.MuiCard-root').filter({ hasText: title })).toContainText('Position no longer posted');
});

// ------------------------------------------------------------------ accounts and data, set up through the API

type Account = { email: string; token: string };

/** A new account. The existing faculty spec covers sign-up and approval, so this skips those screens. */
async function account(role: 'STUDENT' | 'FACULTY'): Promise<Account> {
  const email = uniqueEmail(role.toLowerCase());
  const res = await fetch(`${EMULATOR_URL}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true }),
  });
  const token = (await res.json()).idToken as string;
  const me = await api(token, '/me', { method: 'PATCH', body: JSON.stringify({ firstName: 'Sam', lastName: 'Test' }) });
  if (role === 'FACULTY') {
    const promoted = await api(await adminToken(), `/admin/users/${me.body.id}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
    expect(promoted.status).toBe(200);
  }
  return { email, token };
}

/** Signs in on the website, in a separate browser window. */
async function signIn(newWindow: NewWindow, email: string): Promise<Page> {
  const page = await newWindow();
  await signInViaUi(page, email);
  return page;
}

const DESCRIPTION = 'Help build a robot that sorts lab samples.';

/** The terms the form offers today, starting with the current one. */
async function offeredTerms(): Promise<string[]> {
  return (await api(await adminToken(), '/meta/options')).body.terms;
}

/** Posts a listing with every field filled in, though co-faculty only if given, and returns its id. */
async function postListing(title: string, { as, coFaculty }: { as?: string; coFaculty?: string } = {}): Promise<string> {
  const res = await api(as ?? (await adminToken()), '/listings', {
    method: 'POST',
    body: JSON.stringify({
      title,
      description: DESCRIPTION,
      departmentId: 'cise',
      natureOfJob: 'Research Assistant',
      compensation: '3 credits',
      facultyContact: 'Dr. Test',
      phdStudentContact: 'Pat Test',
      applicationDeadline: '2099-01-31',
      hoursPerWeek: '10',
      prerequisites: 'Some Python',
      terms: [(await offeredTerms())[0]],
      studentLevels: ['Senior'],
      applicationRequirements: 'A short letter',
      website: 'https://lab.example.com',
      facultyMemberEmails: coFaculty ? [coFaculty] : [],
    }),
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.id;
}

/** The account's own listings with exactly this title. */
async function listingsTitled(title: string, token?: string): Promise<Record<string, any>[]> {
  const res = await api(token ?? (await adminToken()), '/listings?mine=true&size=100');
  return res.body.items.filter((l: { title: string }) => l.title === title);
}

async function sendImage(method: 'PUT' | 'DELETE', id: string, token: string, file?: PictureFile): Promise<number> {
  const res = await fetch(`${API_URL}/listings/${id}/image`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(file && { 'Content-Type': file.mimeType }) },
    body: file && new Uint8Array(file.buffer),
  });
  return res.status;
}

async function uploadImage(page: Page, id: string, color: 'red' | 'green', token?: string) {
  const status = await sendImage('PUT', id, token ?? (await adminToken()), await picture(page, color, 'image/jpeg'));
  expect(status, 'uploading an image should succeed').toBeLessThan(300);
}

async function getListing(id: string): Promise<Record<string, any>> {
  return (await api(await adminToken(), `/listings/${id}`)).body;
}

async function imageId(listing: string): Promise<string> {
  const id = (await getListing(listing)).imageId;
  expect(id, 'the listing should have an image').toBeTruthy();
  return id;
}

async function imageStatus(image: string, token: string): Promise<number> {
  return (await fetch(`${API_URL}/listing-images/${image}`, { headers: { Authorization: `Bearer ${token}` } })).status;
}

// ------------------------------------------------------------------ the board

/** Searches, and waits for the results. */
async function search(page: Page, text: string) {
  const results = page.waitForResponse((r) => {
    const url = new URL(r.url());
    return url.pathname.endsWith('/listings') && url.searchParams.get('q') === text && r.ok();
  });
  await page.getByLabel('Search positions').fill(text);
  await results;
}

async function applyFromCard(page: Page, title: string) {
  await card(page, title).getByRole('button', { name: 'Apply', exact: true }).click();
  await submitApplication(page);
  await expect(card(page, title).getByText('Applied · Pending')).toBeVisible();
}

async function submitApplication(page: Page) {
  await fillApplication(page);
  await page.getByRole('button', { name: 'Submit application' }).click();
}

// ------------------------------------------------------------------ the form

async function openManagePage(page: Page) {
  await adminToken(); // make sure the verified admin account exists
  await signInViaUi(page, ADMIN_EMAIL);
  await page.goto('/manage');
}

async function openNewListing(page: Page) {
  await page.goto('/manage');
  await page.getByRole('button', { name: 'Post a position' }).first().click();
}

async function clickEdit(page: Page, title: string) {
  await card(page, title).getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
}

async function chooseFile(page: Page, file: PictureFile) {
  const picker = page.getByRole('dialog').locator('input[type="file"]');
  await expect(picker, 'the form should have an image picker').toHaveCount(1);
  await picker.setInputFiles(file);
}

/** Chooses a good image and waits until the form offers to remove it. */
async function chooseImage(page: Page, image: PictureFile | 'red' | 'green') {
  await chooseFile(page, typeof image === 'string' ? await picture(page, image, 'image/jpeg') : image);
  await expect(removeButton(page)).toBeVisible();
}

function removeButton(page: Page): Locator {
  return page.getByRole('dialog').getByRole('button', { name: /remove/i });
}

async function removeImage(page: Page) {
  await removeButton(page).click();
}

function submitButton(page: Page): Locator {
  return page.getByRole('dialog').locator('button[type="submit"]');
}

async function save(page: Page) {
  await submitButton(page).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

async function closeForm(page: Page) {
  await page.getByRole('dialog').getByRole('button', { name: /^(cancel|close|done)$/i }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

/** Submits while the connection drops for image uploads only, so the listing itself is saved. */
async function submitWhileImagesFail(page: Page) {
  const uploads = /\/listings\/[^/]+\/image$/;
  await page.route(uploads, (route) => (route.request().method() === 'PUT' ? route.abort() : route.continue()));
  await submitButton(page).click();
  await expect(page.getByRole('dialog').getByText(/position.*(saved|posted)/i)).toBeVisible();
  await page.unroute(uploads);
}

/** Posts a new listing with a red image whose upload fails, leaving the form open. */
async function postWhileImagesFail(page: Page, title: string) {
  await openManagePage(page);
  await openNewListing(page);
  await fillListing(page, title);
  await chooseImage(page, 'red');
  await submitWhileImagesFail(page);
}

/** An owner and a co-faculty member who both have the form open for the same listing, which has a red image. */
async function openFormForTwo(page: Page, newWindow: NewWindow, title: string) {
  const accounts = [await account('FACULTY'), await account('FACULTY')];
  const id = await postListing(title, { as: accounts[0].token, coFaculty: accounts[1].email });
  await uploadImage(page, id, 'red', accounts[0].token);
  const [owner, coFaculty] = [
    await signIn(newWindow, accounts[0].email),
    await signIn(newWindow, accounts[1].email),
  ];
  for (const person of [owner, coFaculty]) {
    await person.goto('/manage');
    await clickEdit(person, title);
  }
  return { owner, coFaculty, id };
}

/** Fills in the required fields. */
async function fillListing(page: Page, title: string) {
  const form = page.getByRole('dialog');
  await form.getByLabel('Title').fill(title);
  await form.getByLabel('Description').fill(DESCRIPTION);
  await selectOption(page, 'Department', /^CISE ·/, form);
  await selectOption(page, 'Nature of job', 'Research Assistant', form);
  await switchChoice(page, 'Terms', null, (await offeredTerms())[0]);
  await switchChoice(page, 'Student levels', null, 'Senior');
  await form.getByLabel('Compensation').fill('3 credits');
  await form.getByLabel('Hours per week').fill('10');
  await form.getByLabel('Application deadline').fill('2099-01-31');
  await form.getByLabel('Faculty contact').fill('Dr. Test');
}

/** In a list that allows several choices, drops one and picks another. */
async function switchChoice(page: Page, label: string, from: string | null, to: string) {
  await page.getByRole('dialog').getByLabel(label, { exact: true }).click();
  await page.getByRole('option', { name: to }).click();
  if (from) await page.getByRole('option', { name: from }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('option')).toHaveCount(0);
}

const FIELDS = [
  'Title',
  'Description',
  'Department',
  'Nature of job',
  'Terms',
  'Student levels',
  'Compensation',
  'Hours per week',
  'Application deadline',
  'Faculty contact',
  'PhD student contact',
  'Website',
  'Prerequisites',
  'Application requirements',
  'Co-faculty emails',
];

/** What the open form shows in each field. */
async function formValues(page: Page): Promise<Record<string, string>> {
  const form = page.getByRole('dialog');
  await expect(form.getByLabel('Department')).toContainText('·'); // the choices have loaded
  await expect(form.getByLabel('Nature of job')).toContainText(/[a-z]/);
  const values: Record<string, string> = {};
  for (const label of FIELDS) {
    values[label] = await form.getByLabel(label).evaluate((el) => (el as HTMLInputElement).value ?? el.textContent);
  }
  return values;
}

// ------------------------------------------------------- what the card shows

type Banner = { left: string; right: string };

async function expectBanner(page: Page, title: string, expected: Banner | 'red' | 'green') {
  const colors = typeof expected === 'string' ? { left: expected, right: expected } : expected;
  await expect.poll(() => bannerColors(page, title), { message: 'colors in the card banner' }).toEqual(colors);
}

/**
 * The colors a user sees near the left and right of the banner, read from a
 * screenshot, so it doesn't matter how the page draws the image.
 */
async function bannerColors(page: Page, title: string): Promise<Banner> {
  await page.mouse.move(0, 0); // hovering over a card shifts it slightly
  const screenshot = (await card(page, title).screenshot({ animations: 'disabled' })).toString('base64');
  return page.evaluate(async (png) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const colorAt = (x: number) => {
      // The banner is as wide as the card and 7/16 as tall; a third of the way down misses its label and icon.
      const [r, g, b] = context.getImageData(image.width * x, (image.width * 7) / 16 / 3, 1, 1).data;
      if (r > 180 && g < 70 && b < 70) return 'red';
      if (g > 110 && r < 70 && b < 70) return 'green';
      return `rgb(${r}, ${g}, ${b})`;
    };
    return { left: colorAt(0.1), right: colorAt(0.9) };
  }, screenshot);
}

// ------------------------------------------------------------ test pictures

type PictureFile = { name: string; mimeType: string; buffer: Buffer };

/** A tall picture in one color, so filling the wide banner needs cropping. */
async function picture(page: Page, color: 'red' | 'green', mimeType: string): Promise<PictureFile> {
  return draw(page, { width: 600, height: 900, top: color, bottom: color, mimeType });
}

/**
 * A 12-megapixel photo as a phone saves it: sideways, with a tag saying to turn
 * it a quarter clockwise. Upright, its left half is green and its right half red.
 */
async function phonePhoto(page: Page): Promise<PictureFile> {
  const photo = await draw(page, { width: 4000, height: 3000, top: 'red', bottom: 'green', mimeType: 'image/jpeg' });
  // An EXIF block holding only the orientation tag (0x0112), set to 6.
  const exif = Buffer.from('ffe100224578696600004d4d002a00000008000101120003000000010006000000000000', 'hex');
  photo.buffer = Buffer.concat([photo.buffer.subarray(0, 2), exif, photo.buffer.subarray(2)]);

  // The browser itself agrees that the file is a tall photo.
  const size = await page.evaluate(async (jpeg) => {
    const image = new Image();
    image.src = `data:image/jpeg;base64,${jpeg}`;
    await image.decode();
    return [image.naturalWidth, image.naturalHeight];
  }, photo.buffer.toString('base64'));
  expect(size).toEqual([3000, 4000]);
  return photo;
}

async function draw(
  page: Page,
  options: { width: number; height: number; top: string; bottom: string; mimeType: string }
): Promise<PictureFile> {
  const dataUrl = await page.evaluate(({ width, height, top, bottom, mimeType }) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d')!;
    context.fillStyle = top;
    context.fillRect(0, 0, width, height / 2);
    context.fillStyle = bottom;
    context.fillRect(0, height / 2, width, height / 2);
    return canvas.toDataURL(mimeType);
  }, options);
  expect(dataUrl).toContain(`data:${options.mimeType};`);
  return {
    name: `picture.${options.mimeType.split('/')[1]}`,
    mimeType: options.mimeType,
    buffer: Buffer.from(dataUrl.split(',')[1], 'base64'),
  };
}
