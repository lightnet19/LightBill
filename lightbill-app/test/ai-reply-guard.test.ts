import { describe, expect, it } from 'vitest';
import { cleanReply, promisesForwarding } from '@/lib/ai/reply-guard';
import { aiBaseUrl } from '@/lib/ai/provider';
import { runAgent } from '@/lib/ai/agent';

const input = (reply: string) => ({
  provider: { complete: async () => ({ text: reply, toolCalls: [] }) },
  tools: { tenantId: 't', customerId: 'c', timezone: 'Asia/Jakarta', currency: 'IDR', baseUrl: 'https://x', paymentGateway: 'none' },
  isp: { name: 'ISP', personaName: null, info: null },
  customerName: 'Budi',
  history: [{ role: 'user' as const, text: 'internet saya masih mati' }],
});

describe('a promise to pass something on is kept', () => {
  it.each([
    'Saya akan teruskan laporan Anda ke staf agar bisa segera diprioritaskan.',
    'Baik Kak, saya sampaikan ke tim teknisi ya.',
    'Keluhannya akan kami laporkan.',
    "I'll forward this to our team.",
  ])('%s', async (reply) => {
    expect(promisesForwarding(reply)).toBe(true);
    const result = await runAgent(input(reply));
    expect(result.handoff?.summary).toContain('internet saya masih mati');
  });

  it.each([
    'Mau saya teruskan ke staf kami?',
    'Kalau belum pulih, saya teruskan ke teknisi ya.',
    'If you like, I will pass this to our team.',
    'Tagihan Kakak jatuh tempo 20 Desember.',
  ])('an offer or plain answer hands nothing over: %s', async (reply) => {
    expect((await runAgent(input(reply))).handoff).toBeNull();
  });
});

describe('raw tool calls never reach the customer', () => {
  it('are cut out of an answer', () => {
    const { reply, leaked } = cleanReply('Saya cek ya Kak.\n<tool_call>{"name":"cek_modem"}</tool_call>\nprint(default_api.cek_modem())');
    expect(leaked).toBe(true);
    expect(reply).toBe('Saya cek ya Kak.');
  });
  it('and an answer made of nothing else goes to staff', async () => {
    const result = await runAgent(input('<function_calls><invoke name="lihat_tagihan"></invoke></function_calls>'));
    expect(result.reply).not.toMatch(/invoke|lihat_tagihan/);
    expect(result.handoff).not.toBeNull();
  });
  it('ordinary text is left as written', () => {
    expect(cleanReply('Total Rp 100.000, bayar di https://x/invoice/1 ya.').leaked).toBe(false);
  });
});

it('the address of a compatible AI service must be https, or local', () => {
  expect(aiBaseUrl('https://router.example.com/v1/')).toBe('https://router.example.com/v1');
  expect(aiBaseUrl('http://127.0.0.1:20128/v1/chat/completions')).toBe('http://127.0.0.1:20128/v1');
  expect(aiBaseUrl('http://example.com/v1')).toBeNull();
  expect(aiBaseUrl('https://user:pw@example.com/v1')).toBeNull();
  expect(aiBaseUrl('bukan alamat')).toBeNull();
});
