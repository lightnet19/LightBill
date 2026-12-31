/**
 * Every error and result the server can send to a page has an English version.
 * The Indonesian text is the key (src/lib/en.ts); a message composed with values
 * needs a line in EN_PATTERNS.
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { EN } from '@/lib/en';
import { translate } from '@/lib/i18n';
import { customerInputError, validateCustomerInput } from '@/lib/validation/customer';

/** Read by the person who runs the server, never by a page. */
const OPERATOR_ONLY = new Set(['lib/env.ts', 'lib/sqlite-to-postgres.ts']);

const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : []));

/** An optional part of a message is left out; any other value becomes "7". */
const filler = (e: ts.Expression) => (ts.isConditionalExpression(e) && [e.whenTrue, e.whenFalse].some((x) => ts.isStringLiteralLike(x) && !x.text) ? '' : '7');

/** The message as it could reach a page. */
function messages(file: string): string[] {
  const sf = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const add = (e: ts.Expression | undefined) => {
    if (!e) return;
    if (ts.isStringLiteralLike(e)) found.push(e.text);
    else if (ts.isTemplateExpression(e)) found.push(e.head.text + e.templateSpans.map((s) => filler(s.expression) + s.literal.text).join(''));
    else if (ts.isConditionalExpression(e)) [e.whenTrue, e.whenFalse].forEach(add);
    else if (ts.isBinaryExpression(e)) [e.left, e.right].forEach(add);
  };
  const visit = (n: ts.Node) => {
    if (ts.isPropertyAssignment(n) && /^(error|message|warning|reason)$/.test(n.name.getText())) add(n.initializer);
    if (ts.isCallExpression(n) && n.expression.getText() === 'serverError') add(n.arguments[2]);
    if (ts.isNewExpression(n) && /Error$/.test(n.expression.getText())) add(n.arguments?.[0]);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

/** Answered to routers, gateways and schedulers, never shown on a page. */
const FOR_MACHINES = /^app\/api\/(radius\/(acct|auth)|routers\/\[id\]\/webhook|cron|auth\/(logout|refresh)|payment\/[^/]+\/webhook)\//;

/** English already: technical details from devices and outside services. */
const DIAGNOSTIC = /^(OpenAI|Gemini|OCR|Unknown OCR|Bridge (Agent|URL)|Failed to connect via Bridge|PHP Bridge|OLT Client|SSH Session|Command execution|Unsupported OLT|NEXTAUTH_SECRET|Simulated log|Unauthorized Client|Conversation not found$|Not found$|paid meanwhile$)/;

describe('messages of the server', () => {
  it('all have an English version', () => {
    const missing: string[] = [];
    for (const file of [...walk('src/app/api'), ...walk('src/lib')]) {
      const name = path.relative('src', file);
      if (name === 'lib/en.ts' || OPERATOR_ONLY.has(name) || FOR_MACHINES.test(name)) continue;
      for (const text of messages(file)) {
        // A sentence, not a code such as 'paid' or a name.
        if (!/\p{L}+ \p{L}+/u.test(text) || text in EN || DIAGNOSTIC.test(text)) continue;
        if (translate(text, 'en') === text) missing.push(`${name}: ${text}`);
      }
    }
    expect([...new Set(missing)]).toEqual([]);
  });

  it('translates each field of invalid customer data', async () => {
    const res = customerInputError(validateCustomerInput({ name: 'x', phone: 'abc', billingDayFixed: 40 }, { country: 'MY', required: ['address'] }))!;
    const { error } = await res.json();
    const english = translate(error, 'en');
    expect(english).toContain('Invalid data. Address: Required.');
    expect(english).toContain('Name: Must be 2–80 characters long.');
    expect(english).toContain('Phone no.: Invalid phone number (use the format a local number, or with the country code such as +60).');
    expect(english).toContain('Billing day: The billing day must be 1–31.');
  });

  it('keeps the values of a composed message', () => {
    expect(translate('Password minimal 8 karakter.', 'en')).toBe('The password needs at least 8 characters.');
    expect(translate('Koneksi aktif untuk budi@net berhasil diputus.', 'en')).toBe('The active session of budi@net was disconnected.');
    expect(translate('Password minimal 8 karakter.', 'id')).toBe('Password minimal 8 karakter.');
  });
});
