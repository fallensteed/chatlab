import { expect, test } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';

const RUN = Date.now().toString(36);
const SERVER_NAME = `Smoke ${RUN}`;
const CHANNEL_NAME = `general-${RUN}`;
const MESSAGE = `hello from alice ${RUN}`;
const FILE_NAME = `notes-${RUN}.txt`;

function password(name: 'CHATLAB_ALICE_PASSWORD' | 'CHATLAB_BOB_PASSWORD'): string {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set`);
  return value;
}

/** Follows the Sign in link, then fills the Keycloak form. The password is never logged. */
async function signIn(page: Page, username: string, secret: string): Promise<void> {
  await page.getByRole('link', { name: 'Sign in' }).click();
  await page.getByLabel('Username or email').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(secret);
  await page.getByRole('button', { name: 'Sign In' }).click();
}

async function createServerAndChannel(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Add server' }).click();
  await page.getByRole('menuitem', { name: 'Create a server' }).click();
  await page.getByLabel('Server name').fill(SERVER_NAME);
  await page.getByRole('button', { name: 'Create server' }).click();
  await page.getByRole('button', { name: 'Create the first channel' }).click();
  await page.getByLabel('Name', { exact: true }).fill(CHANNEL_NAME);
  await page.getByRole('button', { name: 'Create channel' }).click();
  await expect(page.getByRole('link', { name: CHANNEL_NAME })).toBeVisible();
}

async function createInviteLink(page: Page): Promise<string> {
  await page
    .getByRole('navigation', { name: 'Channels' })
    .getByRole('button', { name: SERVER_NAME })
    .click();
  await page.getByRole('menuitem', { name: 'Invite people' }).click();
  await page.getByRole('button', { name: 'Create invite link' }).click();
  const link = await page.getByLabel('Invite link').inputValue();
  await page.getByRole('button', { name: 'Close' }).click();
  return link;
}

async function newSignedInContext(
  browser: import('@playwright/test').Browser,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext();
  return { context, page: await context.newPage() };
}

test('two people chat: server, channel, invite, live message and an attachment', async ({
  browser,
}) => {
  const alice = await newSignedInContext(browser);
  const bob = await newSignedInContext(browser);

  await alice.page.goto('/');
  await signIn(alice.page, 'alice', password('CHATLAB_ALICE_PASSWORD'));
  await createServerAndChannel(alice.page);
  const inviteLink = await createInviteLink(alice.page);

  await bob.page.goto(inviteLink);
  await signIn(bob.page, 'bob', password('CHATLAB_BOB_PASSWORD'));
  await bob.page.getByRole('button', { name: 'Join server' }).click();
  await bob.page.getByRole('link', { name: CHANNEL_NAME }).click();

  await alice.page.getByRole('link', { name: CHANNEL_NAME }).click();
  await alice.page.getByRole('textbox', { name: 'Message' }).fill(MESSAGE);
  await alice.page.getByRole('button', { name: 'Send' }).click();
  const bobTimeline = bob.page.getByRole('region', { name: 'Messages' });
  await expect(bobTimeline.getByText(MESSAGE)).toBeVisible();

  await alice.page.getByTestId('file-picker').setInputFiles({
    name: FILE_NAME,
    mimeType: 'text/plain',
    buffer: Buffer.from('a small file'),
  });
  await expect(alice.page.getByRole('button', { name: 'Send' })).toBeEnabled();
  await alice.page.getByRole('button', { name: 'Send' }).click();
  await expect(
    bobTimeline.getByRole('list', { name: 'Attachments of this message' }).getByText(FILE_NAME),
  ).toBeVisible();

  await alice.context.close();
  await bob.context.close();
});

test('the session cookie is Secure and HttpOnly and survives a reload', async ({ browser }) => {
  const { context, page } = await newSignedInContext(browser);
  await page.goto('/');
  await signIn(page, 'alice', password('CHATLAB_ALICE_PASSWORD'));
  await expect(page.getByRole('navigation', { name: 'Servers' })).toBeVisible();

  const sessionCookies = (await context.cookies('http://127.0.0.1:13000')).filter(
    (cookie) => cookie.httpOnly,
  );
  expect(sessionCookies.length).toBeGreaterThan(0);
  for (const cookie of sessionCookies) {
    expect(cookie.secure).toBe(true);
  }

  await page.reload();
  await expect(page.getByRole('navigation', { name: 'Servers' })).toBeVisible();
  await context.close();
});
