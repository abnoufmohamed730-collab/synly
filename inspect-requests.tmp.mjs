import { chromium } from '@playwright/test';

const url = 'http://127.0.0.1:4180';
const email = 'e2e.launch.customer@synly.dev';
const password = 'LaunchE2e!2026';

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext();
const page = await context.newPage();
page.on('console', (m) => { if (m.type() === 'error') console.log('PAGE ERROR:', m.text().slice(0, 200)); });
await page.goto(`${url}/login`, { waitUntil: 'domcontentloaded' });
await page.getByLabel('Email').fill(email);
await page.getByLabel('Password', { exact: true }).fill(password);
await page.getByRole('button', { name: 'Sign In', exact: true }).click();
await page.waitForURL(/\/user$/, { timeout: 20000 });
await page.goto(`${url}/user/requests`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(8000);

const cards = page.locator('div.glass-card');
console.log('cards:', await cards.count());
for (let i = 0; i < await cards.count(); i++) {
  const card = cards.nth(i);
  const text = (await card.innerText()).replace(/\s+/g, ' ').slice(0, 200);
  const buttons = await card.getByRole('button').allInnerTexts();
  console.log(`CARD ${i}:`, text);
  console.log('  buttons:', buttons);
}

const track = page.getByRole('button', { name: 'Track' }).first();
if (await track.count()) {
  await track.click();
  await page.waitForTimeout(2500);
  console.log('--- dialogs ---');
  const dialogs = page.getByRole('dialog');
  console.log('dialogs:', await dialogs.count());
  if (await dialogs.count()) {
    console.log((await dialogs.first().innerText()).replace(/\s+/g, ' ').slice(0, 1500));
    console.log('dialog buttons:', await dialogs.first().getByRole('button').allInnerTexts());
  }
}
await browser.close();