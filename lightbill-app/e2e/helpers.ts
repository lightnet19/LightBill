import fs from 'fs';
import path from 'path';
import type { Browser, BrowserContext, Page, TestInfo } from '@playwright/test';
import { BASE_URL } from './env';

export const IDS = JSON.parse(fs.readFileSync(path.join(__dirname, '.tmp', 'ids.json'), 'utf8')) as {
  tenantSlug: string;
  unpaidInvoiceId: string;
  routerId: string;
  debts: string[];
  debtorId: string;
  customer: { identifier: string; phone: string };
};

let counter = 0;
/** A distinct client address per browser context (see TRUSTED_IP_HEADER in env.ts). */
export function clientIp(info: TestInfo) {
  counter++;
  return `10.${info.workerIndex % 250}.${Math.floor(counter / 250) % 250}.${counter % 250}`;
}

export async function newContext(browser: Browser, info: TestInfo): Promise<BrowserContext> {
  return browser.newContext({
    viewport: info.project.use.viewport ?? { width: 1440, height: 900 },
    extraHTTPHeaders: { 'x-e2e-client': clientIp(info) },
  });
}

export async function staffLogin(page: Page, username: string, password: string) {
  await page.goto('/login');
  await page.fill('input[type="text"]', username);
  await page.fill('input[type="password"]', password);
  await Promise.all([
    page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15_000 }),
    page.click('button[type="submit"]'),
  ]);
}

export interface PageIssues { url: string; issues: string[] }

/**
 * Open a page and report what a user would hit: JavaScript errors, failed
 * same-origin requests, CSP violations, sideways scrolling, a page stuck on
 * a loading state, or text such as "undefined"/"NaN".
 */
export async function auditPage(page: Page, url: string): Promise<PageIssues> {
  const issues: string[] = [];
  const onConsole = (m: { type(): string; text(): string }) => {
    const t = m.text();
    if (/Content Security Policy|Refused to (load|execute|apply|connect|frame)/i.test(t)) issues.push(`CSP: ${t.slice(0, 200)}`);
  };
  const onPageError = (e: Error) => issues.push(`JS error: ${e.message.slice(0, 200)}`);
  const onResponse = (r: { url(): string; status(): number; request(): { method(): string } }) => {
    if (r.url().startsWith(BASE_URL) && r.status() >= 400) {
      issues.push(`HTTP ${r.status()} ${r.request().method()} ${r.url().replace(BASE_URL, '')}`);
    }
  };
  page.on('console', onConsole);
  page.on('pageerror', onPageError);
  page.on('response', onResponse);
  try {
    // Dashboard pages poll in the background, so the network never goes
    // idle; wait for load plus time for the first data requests.
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    const landed = new URL(page.url()).pathname;
    if (landed !== new URL(url, BASE_URL).pathname) issues.push(`redirected to ${landed}`);
    const r = await page.evaluate(() => {
      const doc = document.documentElement;
      const text = document.body.innerText;
      return {
        overflow: doc.scrollWidth - doc.clientWidth,
        bad: ['undefined', 'NaN', 'Invalid Date', '[object Object]'].filter((w) => new RegExp(`(^|[^\\w])${w.replace(/[[\]]/g, '\\$&')}([^\\w]|$)`).test(text)),
        loading: /^(Memuat|Loading)/i.test(text.trim()) && text.length < 400,
        length: text.length,
      };
    });
    if (r.overflow > 2) issues.push(`horizontal overflow ${r.overflow}px`);
    if (r.bad.length) issues.push(`suspicious text: ${r.bad.join(', ')}`);
    if (r.loading) issues.push('still loading');
    if (r.length < 40) issues.push('page nearly empty');
  } finally {
    page.off('console', onConsole);
    page.off('pageerror', onPageError);
    page.off('response', onResponse);
  }
  return { url, issues };
}
