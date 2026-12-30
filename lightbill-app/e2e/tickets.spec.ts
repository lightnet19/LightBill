import { test, expect, type Page } from '@playwright/test';
import { newContext, staffLogin } from './helpers';

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== 'desktop', 'once');
});

/** Opens two tickets of two customers, and the page that lists them. */
async function twoTickets(page: Page, name: string) {
  await staffLogin(page, 'admin', 'admin123');
  const made = await page.evaluate(async (name) => {
    const customers = await (await fetch('/api/customers')).json();
    const out = [];
    for (const [i, c] of customers.slice(0, 2).entries()) {
      const r = await fetch('/api/tickets', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerId: c.id, subject: `${name} ${i + 1}`, category: 'LAINNYA', message: `isi ${name} ${i + 1}` }),
      });
      out.push(r.status);
    }
    return out;
  }, name);
  expect(made).toEqual([200, 200]);
  await page.goto('/dashboard/tickets');
}

test('taking a ticket leaves it open on the screen', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  const crashes: string[] = [];
  page.on('pageerror', (e) => crashes.push(e.message));
  await twoTickets(page, 'Ambil');
  await page.getByText('Ambil 1').first().click();
  await expect(page.getByText('isi Ambil 1')).toBeVisible();
  await page.getByRole('button', { name: /Klaim|Ambil Tiket|Claim/i }).click();
  await expect(page.getByText(/mengklaim tiket ini/).first()).toBeVisible();
  expect(crashes).toEqual([]);
});

test('a list that arrives late does not switch back to the previous ticket', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await twoTickets(page, 'Pindah');
  await page.getByText('Pindah 1').first().click();
  await expect(page.getByText('isi Pindah 1')).toBeVisible();
  let answered = false;
  await page.route('**/api/tickets?*', async (route) => {
    const res = await route.fetch();
    await new Promise((r) => setTimeout(r, 1500));
    await route.fulfill({ response: res });
    answered = true;
  });
  // Sending a reply loads the list again; staff go on to the next ticket meanwhile.
  await page.locator('form input').last().fill('sudah kami cek');
  await page.locator('form input').last().press('Enter');
  await page.waitForRequest('**/api/tickets?*');
  await page.getByText('Pindah 2').first().click();
  await expect(page.getByText('isi Pindah 2')).toBeVisible();
  await expect.poll(() => answered).toBe(true);
  await page.waitForTimeout(400);
  await expect(page.getByText('isi Pindah 2')).toBeVisible();
});

test('a reply being written stays with its ticket', async ({ browser }, info) => {
  const page = await (await newContext(browser, info)).newPage();
  await twoTickets(page, 'Tulis');
  await page.getByText('Tulis 1').first().click();
  const box = page.locator('form input[type="text"], form textarea, form input').last();
  await box.fill('untuk pelanggan pertama');
  await page.getByText('Tulis 2').first().click();
  await expect(page.getByText('isi Tulis 2')).toBeVisible();
  await expect(box).toHaveValue('');
  await page.getByText('Tulis 1').first().click();
  await expect(box).toHaveValue('untuk pelanggan pertama');
});
