/**
 * Checks on what the model wrote before a customer sees it: leftover tool-call
 * markup is removed, and a promise to pass something on is recognised so it can
 * be kept.
 */
import { TOOL_SPECS } from './tools';

const TOOL_NAMES = TOOL_SPECS.map((t) => t.name).join('|');
const BLOCKS = /<(tool_call|tool_calls|function_call|function_calls|function|invoke)\b[\s\S]*?(<\/\1>|$)|```(?:tool_code|json|python)?[^`]*?(?:default_api|tool_call|functionCall)[\s\S]*?```|<\|[a-z_]+\|>/gi;
const MARKUP = new RegExp(`default_api\\.|"(?:tool_calls?|functionCall)"\\s*:|<\\/?(?:tool_call|function_call|invoke)|\\btool_code\\b|\\b(?:${TOOL_NAMES})\\b`, 'i');

/** The reply without tool-call markup; `leaked` when there was any. */
export function cleanReply(text: string): { reply: string; leaked: boolean } {
  const stripped = text.replace(BLOCKS, '');
  const lines = stripped.split('\n').filter((line) => !MARKUP.test(line));
  const reply = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { reply, leaked: reply !== text.trim() };
}

const PROMISE_ID = /\b(?:saya|kami)\b[^.?!\n]{0,40}?\b(?:terus(?:kan|in)|meneruskan|sampaikan|menyampaikan|laporkan|melaporkan|eskalasi\w*|alihkan|hubungkan|informasikan ke)\b|\b(?:akan|segera)\s+(?:saya|kami)\s+(?:teruskan|sampaikan|laporkan|alihkan|hubungkan)/i;
const PROMISE_EN = /\b(?:i|we)(?:'ll| will| am|'m| are|'re| have|'ve)\b[^.?!\n]{0,30}?\b(?:forward\w*|pass\w*|escalat\w*|report\w*|transfer\w*|connect\w*)\b/i;
/** An offer or a condition ("shall I…", "if you like, I will…") promises nothing yet. */
const OFFER = /^\W*(?:mau|apakah|apa\b|boleh|bisa\b|perlu|kalau|jika|bila|jikalau|if|would|shall|should|do you|can i|may i)|\b(?:kalau|jika|bila)\b|\bif you\b/i;

/** Whether the reply tells the customer that something is being passed on to people. */
export function promisesForwarding(reply: string): boolean {
  return (reply.match(/[^.?!\n]+[.?!]*/g) ?? []).some((sentence) =>
    !sentence.includes('?') && !OFFER.test(sentence) && (PROMISE_ID.test(sentence) || PROMISE_EN.test(sentence)));
}
