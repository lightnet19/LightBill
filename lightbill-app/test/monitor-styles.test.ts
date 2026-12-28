/** The monitor pages are written in Tailwind classes; they must be compiled, and stay inside `.tw`. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import postcss, { type AcceptedPlugin } from 'postcss';
import tailwind from '@tailwindcss/postcss';

const dir = path.resolve(__dirname, '../src/app/dashboard/monitor');

describe('monitor page styles', () => {
  it('generates the utilities, scoped to .tw', async () => {
    const from = path.join(dir, 'utilities.css');
    const { css } = await postcss([tailwind() as unknown as AcceptedPlugin]).process(readFileSync(from, 'utf8'), { from });
    const root = postcss.parse(css);
    const top: string[] = [];
    root.each((node) => { if (node.type === 'rule') top.push(node.selector); });
    expect(top.length).toBeGreaterThan(0);
    expect(top.filter((selector) => !selector.includes('.tw '))).toEqual([]);
    for (const cls of ['.bg-card', '.rounded-xl', '.gap-6', '.text-muted-foreground']) expect(css).toContain(cls);
  });

  it('both pages opt in', () => {
    for (const page of ['page.tsx', 'radius-sessions/page.tsx']) {
      const source = readFileSync(path.join(dir, page), 'utf8');
      expect(source, page).toMatch(/import '\.\.?\/utilities\.css';/);
      expect(source, page).toContain('<div className="tw">');
    }
  });
});
