/** Pages written in Tailwind classes: compiled from src/app/tw.css, and only inside `.tw`. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import postcss, { type AcceptedPlugin } from 'postcss';
import tailwind from '@tailwindcss/postcss';

const app = path.resolve(__dirname, '../src/app');
const read = (file: string) => readFileSync(path.join(app, file), 'utf8');
const PAGES = ['dashboard/monitor/page.tsx', 'dashboard/monitor/radius-sessions/page.tsx', 'dashboard/network/page.tsx', 'dashboard/whatsapp/page.tsx'];

describe('Tailwind pages', () => {
  it('generates the utilities, all scoped to .tw', async () => {
    const from = path.join(app, 'tw.css');
    const { css } = await postcss([tailwind() as unknown as AcceptedPlugin]).process(read('tw.css'), { from });
    const outside: string[] = [];
    let rules = 0;
    postcss.parse(css).each((node) => {
      if (node.type !== 'rule') return;
      rules++;
      if (!node.selector.includes('.tw ')) outside.push(node.selector);
    });
    expect(rules).toBeGreaterThan(0);
    expect(outside).toEqual([]);
    for (const cls of ['.bg-card', '.gap-6', '.w-67\\.5', '.text-\\[11px\\]', '.lg\\:grid-cols-3']) expect(css).toContain(cls);
  });

  it('every page opts in and is listed as a source', () => {
    for (const page of PAGES) {
      const source = read(page);
      expect(source, page).toMatch(/import '(\.\.\/)+tw\.css';/);
      expect(source, page).toContain('<div className="tw">');
      expect(read('tw.css'), page).toContain(`@source './${page}';`);
    }
  });

});
