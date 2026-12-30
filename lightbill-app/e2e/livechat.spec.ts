import { test, expect } from '@playwright/test';
import { IDS, newContext, staffLogin } from './helpers';

test('staff open a chat, take it over, reply, and close it', async ({ browser }, info) => {
  // One run only: both widths would write in the same customer's chat at once.
  test.skip(info.project.name !== 'phone', 'phone shows one column at a time, the harder case');
  const portal = await (await newContext(browser, info)).newPage();
  await portal.goto('/client/login');
  const inputs = portal.locator('form input');
  await inputs.nth(0).fill(IDS.customer.identifier);
  await inputs.nth(1).fill(IDS.customer.phone);
  await Promise.all([portal.waitForURL(/\/client\/dashboard/), portal.click('button[type="submit"]')]);
  const sent = await portal.evaluate(async () => (await fetch('/api/client/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${localStorage.getItem('lnb_client_token')}` },
    body: JSON.stringify({ content: 'halo dari uji browser' }),
  })).status);
  expect(sent).toBe(200);

  const page = await (await newContext(browser, info)).newPage();
  page.on('dialog', (d) => d.accept());
  await staffLogin(page, 'admin', 'admin123');
  await page.goto('/dashboard/livechat');
  await page.getByText('🌐 Web').first().click();
  await expect(page.getByText('halo dari uji browser').last()).toBeVisible();
  const list = page.getByPlaceholder('Cari pelanggan...');
  await expect(list).toBeHidden();
  await page.getByRole('button', { name: '← Daftar chat' }).click();
  await expect(list).toBeVisible();
  await page.getByText('🌐 Web').first().click();
  await page.getByRole('button', { name: 'Ambil Alih' }).click();
  await expect(page.getByText(/^Dipegang:/)).toBeVisible();
  await page.getByPlaceholder('Ketik pesan balasan...').fill('Saya bantu, Kak');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Saya bantu, Kak').last()).toBeVisible();
  // Reading older messages is not interrupted by the 3-second refresh.
  const first = page.getByText('halo dari uji browser').last();
  await page.waitForTimeout(800); // the scroll to the new message has ended
  await first.scrollIntoViewIfNeeded();
  await page.waitForTimeout(4500);
  await expect(first).toBeInViewport();
  await page.getByRole('button', { name: /Selesaikan Chat/ }).click();
  await expect(page.getByPlaceholder('Ketik pesan balasan...')).toBeHidden();
});
