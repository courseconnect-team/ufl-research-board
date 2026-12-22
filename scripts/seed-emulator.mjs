#!/usr/bin/env node
// Fills a fresh `./dev.sh --emulator` stack with made-up data: an admin,
// approved faculty, a pending faculty request, research positions and
// students with applications in every status.
//
// Everything goes through the Firebase Auth emulator and the API, exactly as
// the website would, so the data obeys the same rules as real data.
// Refuses to run against anything but a demo- emulator project on localhost.
//
//   node scripts/seed-emulator.mjs
//
// Every account's password is "secret123". Emails it causes land in Mailpit.

import { readFileSync } from 'node:fs';

const EMULATOR = process.env.EMULATOR_URL ?? 'http://127.0.0.1:9099';
const API = process.env.API_URL ?? 'http://localhost:8080/api/v1';
const PASSWORD = 'secret123';
const ADMIN_EMAIL = 'admin@test.edu';

for (const url of [EMULATOR, API]) {
  const host = new URL(url).hostname;
  if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) {
    console.error(`Refusing to seed ${url}: only a local emulator stack is seeded.`);
    process.exit(1);
  }
}

// ---------------------------------------------------------------- data

// Shared with the API's SampleDataSeeder (the default ./dev.sh mode).
const DATA = JSON.parse(
  readFileSync(new URL('../api/src/main/resources/sample-data.json', import.meta.url), 'utf8')
);
const { faculty: FACULTY, pendingFaculty: PENDING_FACULTY, students: STUDENTS, qualifications: QUALIFICATIONS } = DATA;
const LISTINGS = DATA.listings;
const APPLICATIONS = DATA.applications;

const days = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

// ---------------------------------------------------------------- helpers

async function emulator(path, body, owner = false) {
  const res = await fetch(`${EMULATOR}/identitytoolkit.googleapis.com/v1/${path}?key=fake-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(owner ? { Authorization: 'Bearer owner' } : {}) },
    body: JSON.stringify(body),
  });
  return { ok: res.ok, json: await res.json() };
}

/** Signs in, creating the emulator account (with a verified email) on first use. */
async function account(email, displayName) {
  let res = await emulator('accounts:signInWithPassword', { email, password: PASSWORD, returnSecureToken: true });
  if (!res.ok) {
    res = await emulator('accounts:signUp', { email, password: PASSWORD, displayName, returnSecureToken: true });
    if (!res.ok) throw new Error(`Couldn't create ${email}: ${JSON.stringify(res.json)}`);
    await emulator('accounts:update', { localId: res.json.localId, emailVerified: true }, true);
    res = await emulator('accounts:signInWithPassword', { email, password: PASSWORD, returnSecureToken: true });
  }
  return res.json.idToken;
}

async function api(token, method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : undefined;
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text}`);
  return json;
}

// ---------------------------------------------------------------- seed

const adminToken = await account(ADMIN_EMAIL, 'Admin User');
const admin = await api(adminToken, 'GET', '/me');
if (admin.role !== 'ADMIN') {
  throw new Error(`${ADMIN_EMAIL} isn't admin: start the API with BOOTSTRAP_ADMIN_EMAIL=${ADMIN_EMAIL}.`);
}

const existing = await api(adminToken, 'GET', '/listings?size=1');
if (existing.totalElements > 0) {
  console.log('Already has positions; skipping the seed.');
  process.exit(0);
}

const { terms } = await api(adminToken, 'GET', '/meta/options');

// Faculty: request access, then the admin approves.
const facultyTokens = [];
for (const f of FACULTY) {
  const token = await account(f.email, `${f.firstName} ${f.lastName}`);
  const req = await api(token, 'POST', '/me/faculty-request', { departmentId: f.departmentId, title: f.title });
  await api(adminToken, 'POST', `/admin/faculty-requests/${req.id}/approve`);
  facultyTokens.push(token);
}
{
  const p = PENDING_FACULTY;
  const token = await account(p.email, `${p.firstName} ${p.lastName}`);
  await api(token, 'POST', '/me/faculty-request', { departmentId: p.departmentId, title: p.title, note: p.note });
}

// Positions.
const listingIds = [];
for (const l of LISTINGS) {
  const owner = FACULTY[l.owner];
  const created = await api(facultyTokens[l.owner], 'POST', '/listings', {
    title: l.title,
    description: l.description,
    departmentId: l.departmentId,
    natureOfJob: l.natureOfJob,
    compensation: l.compensation,
    facultyContact: `Dr. ${owner.firstName} ${owner.lastName} (${owner.email})`,
    phdStudentContact: null,
    applicationDeadline: days(l.deadlineDays),
    hoursPerWeek: l.hoursPerWeek,
    prerequisites: l.prerequisites ?? null,
    terms: l.terms.map((i) => terms[Math.min(i, terms.length - 1)]),
    studentLevels: l.studentLevels,
    applicationRequirements: l.applicationRequirements ?? null,
    website: l.website ?? null,
    facultyMemberEmails: (l.coFaculty ?? []).map((i) => FACULTY[i].email),
  });
  listingIds.push(created.id);
}

// Students apply; owners decide some.
const studentTokens = [];
for (const s of STUDENTS) studentTokens.push(await account(s.email, `${s.firstName} ${s.lastName}`));

let n = 0;
for (const { student: si, listing: li, status } of APPLICATIONS) {
  const s = STUDENTS[si];
  const app = await api(studentTokens[si], 'POST', `/listings/${listingIds[li]}/applications`, {
    firstName: s.firstName,
    lastName: s.lastName,
    phone: `352-555-${String(1000 + si * 37).slice(-4)}`,
    departmentId: s.departmentId,
    degree: s.degree,
    gpa: s.gpa,
    graduationDate: s.graduationDate,
    resumeUrl: `https://example.com/resumes/${s.firstName.toLowerCase()}-${s.lastName.toLowerCase()}.pdf`,
    qualifications: QUALIFICATIONS[n++ % QUALIFICATIONS.length],
    weeklyHours: 8 + ((si * 3) % 10),
  });
  if (status !== 'PENDING') {
    await api(facultyTokens[LISTINGS[li].owner], 'PATCH', `/applications/${app.id}/status`, { status });
  }
}

console.log(
  `Seeded ${FACULTY.length} faculty (+1 pending request), ${LISTINGS.length} positions, ` +
    `${STUDENTS.length} students and ${APPLICATIONS.length} applications. Password for every account: ${PASSWORD}`
);
