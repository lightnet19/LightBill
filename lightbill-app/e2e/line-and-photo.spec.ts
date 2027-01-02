import { test, expect, type Page } from '@playwright/test';
import sharp from 'sharp';
import { IDS, newContext, staffLogin } from './helpers';

// The portal's line status, a photo in a ticket, and the list of lines that drop.
async function portal(page: Page) {
  await page.goto('/client/login');
  const inputs = page.locator('form input');
  await inputs.nth(0).fill(IDS.customer.identifier);
  await inputs.nth(1).fill(IDS.customer.phone);
  await Promise.all([page.waitForURL(/\/client\/dashboard/), page.click('button[type="submit"]')]);
}

test('a customer sees the line status and sends a photo the technician can see', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await portal(page);
  await expect(page.getByRole('status').first()).toContainText(/Internet|Layanan|Status sambungan/);
  await page.screenshot({ path: info.outputPath('portal.png') });

  const subject = `Lampu LOS merah ${info.project.name}`;
  await page.getByRole('button', { name: /Bantuan|Tiket/ }).first().click();
  await page.getByRole('button', { name: /Buat.*(Tiket|Laporan)/ }).first().click();
  await page.locator('.modal input[type="text"]').first().fill(subject);
  await page.locator('.modal textarea').fill('Modem lampunya merah sejak pagi.');
  await page.locator('.modal button[type="submit"]').click();
  await page.getByRole('row', { name: new RegExp(subject) }).getByRole('button').click();
  const jpeg = await sharp({ create: { width: 320, height: 240, channels: 3, background: '#2563eb' } }).jpeg().toBuffer();
  await page.locator('input[type="file"]').setInputFiles({ name: 'modem.jpg', mimeType: 'image/jpeg', buffer: jpeg });
  await expect(page.getByAltText('Foto tiket')).toBeVisible();
  // Nothing wider than the screen, and the reply box can be scrolled clear of the chat button.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.getByPlaceholder('Ketik balasan Anda...').fill('Sudah saya foto.');
  await page.evaluate(() => { for (const el of [document.scrollingElement!, ...document.querySelectorAll('*')]) if (el.scrollHeight > el.clientHeight) el.scrollTop = el.scrollHeight; });
  await page.getByPlaceholder('Ketik balasan Anda...').press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Sudah saya foto.').first()).toBeVisible();
  await page.screenshot({ path: info.outputPath('ticket.png') });

  const staff = await (await newContext(browser, info)).newPage();
  await staffLogin(staff, 'teknisi', 'teknisi123');
  await staff.goto('/dashboard/tickets');
  await staff.getByText(subject).first().click();
  const photo = staff.getByAltText('Foto tiket');
  await expect(photo).toBeVisible();
  // Loaded, not a broken picture.
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
});

test('the monitor lists lines that keep dropping', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await staffLogin(page, 'admin', 'admin123');
  await page.goto('/dashboard/monitor');
  await expect(page.getByRole('heading', { name: 'Sering Putus' })).toBeVisible();
  await expect(page.getByText(/Belum ada riwayat sesi|Tidak ada pelanggan yang putus|× putus/).first()).toBeVisible();
  await page.getByRole('heading', { name: 'Sering Putus' }).locator('..').screenshot({ path: info.outputPath('monitor.png') });
});
