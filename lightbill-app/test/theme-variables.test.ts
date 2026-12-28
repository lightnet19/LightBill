/**
 * A `var(--name)` with no definition and no fallback silently drops the whole
 * declaration: buttons lost their background and borders disappeared.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'fs';
import path from 'path';

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(path.join(dir, e.name)) : /\.(tsx?|css)$/.test(e.name) ? [path.join(dir, e.name)] : [],
  );

describe('theme variables', () => {
  const sources = files(path.resolve(__dirname, '../src')).map((f) => ({ f, text: readFileSync(f, 'utf8') }));
  // In CSS `--name:`, in a style object `'--name':` or `['--name' as string]:`.
  const defined = new Set(sources.flatMap(({ text }) => [...text.matchAll(/(--[a-z0-9-]+)(?:['"](?: as string\])?)?\s*:/gi)].map((m) => m[1])));

  it('every variable used without a fallback is defined', () => {
    const missing = sources.flatMap(({ f, text }) =>
      [...text.matchAll(/var\(\s*(--[a-z0-9-]+)\s*\)/gi)].filter((m) => !defined.has(m[1])).map((m) => `${m[1]} in ${path.basename(path.dirname(f))}/${path.basename(f)}`),
    );
    expect([...new Set(missing)]).toEqual([]);
  });

  it('table headers and sign-in fields follow the theme', () => {
    const css = readFileSync(path.resolve(__dirname, '../src/app/globals.css'), 'utf8');
    for (const selector of ['.data-table th', '.login-form .form-input', '.login-card']) {
      const rule = css.slice(css.indexOf(`\n${selector} {`)).split('}')[0];
      expect(rule, selector).not.toMatch(/background:\s*rgba\(1[25],/);
    }
  });
});
