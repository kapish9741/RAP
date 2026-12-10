import { expect, test, type Page } from '@playwright/test';

// Golden path: a guest asks for help, a verified mechanic accepts, the customer sees them coming.
// Needs one approved mechanic with a known password:
//   LOADTEST_PASSWORD=... pnpm --filter @roadside/server loadtest:seed -- --count 1
const CUSTOMER = process.env.E2E_CUSTOMER_URL ?? 'http://localhost:5173';
const MECHANIC = process.env.E2E_MECHANIC_URL ?? 'http://localhost:5174';
const PASSWORD = process.env.LOADTEST_PASSWORD ?? '';
// Near the mechanic's base in the seed (load-1 sits by a Sonipat landmark, 20 km radius).
const HERE = { latitude: 28.9931, longitude: 77.0151, accuracy: 15 };

/** The mechanic cancels their current job, if any, so runs don't depend on each other. */
async function releaseJob(page: Page) {
  const reason = page.getByLabel('Why are you cancelling?');
  if (!(await reason.isVisible())) return;
  await reason.fill('End of e2e run');
  await page.getByRole('button', { name: 'Cancel job' }).click();
  await expect(reason).toBeHidden();
}

test.skip(!PASSWORD, 'Set LOADTEST_PASSWORD and seed a load-test mechanic first');

test('guest request is accepted by a mechanic', async ({ browser }) => {
  const mechanicCtx = await browser.newContext({ geolocation: HERE, permissions: ['geolocation'] });
  const mechanic = await mechanicCtx.newPage();
  await mechanic.goto(`${MECHANIC}/sign-in`);
  await mechanic.getByLabel('Email').fill('load-1@sim.roadside.invalid');
  await mechanic.getByLabel('Password').fill(PASSWORD);
  await mechanic.getByRole('button', { name: 'Sign in' }).click();
  const goOnline = mechanic.getByRole('button', { name: 'Go online' });
  const goOffline = mechanic.getByRole('button', { name: 'Go offline' });
  const leftover = mechanic.getByLabel('Why are you cancelling?');
  await expect(goOnline.or(goOffline).or(leftover)).toBeVisible();
  await releaseJob(mechanic);
  await expect(goOnline.or(goOffline)).toBeVisible();
  if (await goOnline.isVisible()) await goOnline.click();
  await expect(goOffline).toBeVisible();

  const customerCtx = await browser.newContext({ geolocation: HERE, permissions: ['geolocation'] });
  const customer = await customerCtx.newPage();
  await customer.goto(`${CUSTOMER}/help`);
  await expect(customer.getByRole('link', { name: /112/ }).first()).toBeVisible(); // never hidden
  await customer.getByRole('button', { name: 'Use my location' }).click();
  await customer.getByLabel('Landmark or directions').fill('Near the clock tower');
  await customer.getByRole('button', { name: 'Next' }).click();
  await customer.getByRole('button', { name: /Bike or scooter/ }).click();
  await customer.getByRole('button', { name: /Flat tyre/ }).click();
  await customer.getByRole('button', { name: 'Next' }).click();
  await customer.getByLabel('Your name').fill('E2E Guest');
  await customer.getByLabel('Mobile number').fill(`98${String(Date.now()).slice(-8)}`);
  await customer.getByRole('checkbox').check();
  await customer.getByRole('button', { name: 'Next' }).click();
  await customer.getByRole('button', { name: 'Request mechanic' }).click();
  await expect(customer.getByText('Finding a mechanic near you…')).toBeVisible();

  await mechanic.getByRole('button', { name: 'Accept' }).click({ timeout: 60_000 });
  await expect(customer.getByText('Your mechanic is on the way')).toBeVisible({ timeout: 30_000 });
  await expect(customer.getByText('Start PIN')).toBeVisible();

  await releaseJob(mechanic);
  await goOffline.click();

  await customerCtx.close();
  await mechanicCtx.close();
});
