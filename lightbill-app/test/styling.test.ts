/**
 * One styling system: Tailwind utilities for layout, component classes in
 * globals.css. A class name must have one meaning, and utilities must win.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import path from 'path';
import postcss, { type AcceptedPlugin } from 'postcss';
import tailwind from '@tailwindcss/postcss';

const app = path.resolve(__dirname, '../src/app');
const read = (file: string) => readFileSync(path.join(app, file), 'utf8');

describe('styling', () => {
  let css = '';
  const utilities = new Set<string>();

  beforeAll(async () => {
    const from = path.join(app, 'tw.css');
    css = (await postcss([tailwind() as unknown as AcceptedPlugin]).process(read('tw.css'), { from })).css;
    postcss.parse(css).walkRules((node) => {
      const name = node.selector.match(/^\.((?:\\.|[\w-])+)/);
      if (name) utilities.add(name[1].replace(/\\/g, ''));
    });
  });

  it('utilities load after the component classes, so they can override them', () => {
    expect(read('layout.tsx')).toMatch(/import "\.\/globals\.css";\s*import "\.\/tw\.css";/);
  });

  it('generates utilities for pages and components, in pixels', () => {
    for (const cls of ['gap-2', 'w-67.5', 'md:grid-cols-2', 'text-muted']) expect([...utilities]).toContain(cls);
    // The root font size is 14px: a rem scale would turn gap-2 into 7px.
    expect(css).toContain('gap: calc(4px * 2)');
  });

  it('globals.css does not redefine a utility', () => {
    const own = [...read('globals.css').matchAll(/\.([A-Za-z][\w-]*)/g)].map((m) => m[1]);
    expect(own.filter((name) => utilities.has(name))).toEqual([]);
  });

  it('no element uses "table" as a class: as a utility it undoes the phone scroll rule', () => {
    const src = path.join(app, '..');
    const offenders = (readdirSync(src, { recursive: true }) as string[])
      .filter((f) => f.endsWith('.tsx'))
      .filter((f) => /className="(?:[^"]* )?table(?: [^"]*)?"/.test(readFileSync(path.join(src, f), 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('dialogs use a class that exists, so they are not see-through', () => {
    const src = path.join(app, '..');
    const defined = read('globals.css');
    const used = (readdirSync(src, { recursive: true }) as string[])
      .filter((f) => f.endsWith('.tsx'))
      .flatMap((f) => [...readFileSync(path.join(src, f), 'utf8').matchAll(/(?<![\w-])modal(?:-[a-z]+)*(?=[ "'`])/g)].map((m) => m[0]))
      .filter((name) => name !== 'modal' && name.startsWith('modal-'));
    expect([...new Set(used)].filter((name) => !defined.includes(`.${name}`))).toEqual([]);
  });

  it('every grid, badge, button and alert variant that is used has a style', () => {
    const src = path.join(app, '..');
    const defined = new Set([...read('globals.css').matchAll(/\.([A-Za-z][\w-]*)/g)].map((m) => m[1]));
    const used = (readdirSync(src, { recursive: true }) as string[])
      .filter((f) => f.endsWith('.tsx'))
      .flatMap((f) => [...readFileSync(path.join(src, f), 'utf8').matchAll(/(?<![\w:.-])(?:grid-\d|(?:badge|btn|alert)-[a-z][a-z_0-9-]*[a-z0-9])(?![\w-])/g)].map((m) => m[0]));
    expect([...new Set(used)].filter((name) => !defined.has(name) && !utilities.has(name))).toEqual([]);
  });

  it('a wide card does not force a second column once the grid stacks', () => {
    expect(read('globals.css')).toMatch(/\.grid-3 > \[class\*="col-span-"\] \{ grid-column: auto; \}/);
  });

  it('no animation keeps a transform on the page, which would move dialogs off screen', () => {
    expect(read('globals.css').match(/animation:[^;{}]*\b(forwards|both)\b[^;{}]*/g)).toBeNull();
  });
});
