/**
 * One interface over the AI providers an ISP can bring its own key for.
 * Only the parts the WhatsApp agent needs: a system prompt, a conversation,
 * and tool calling. Keys are sent in headers, never in the URL.
 */

export type AiItem =
  | { kind: 'user'; text: string }
  | { kind: 'assistant'; text: string }
  | { kind: 'assistant_calls'; text: string; calls: AiToolCall[] }
  | { kind: 'tool_result'; callId: string; name: string; result: string };

export interface AiToolSpec {
  name: string;
  description: string;
  /** JSON-schema object (type "object" with properties). */
  parameters: Record<string, unknown>;
}

export interface AiToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
  /** Opaque value Gemini attaches to a call and requires back with its result. */
  signature?: string;
}

export interface AiTurn {
  text: string;
  toolCalls: AiToolCall[];
}

export interface AiProvider {
  complete(system: string, items: AiItem[], tools: AiToolSpec[]): Promise<AiTurn>;
}

export class AiProviderError extends Error {}

export const AI_PROVIDERS = ['openai', 'gemini'] as const;
export type AiProviderName = (typeof AI_PROVIDERS)[number];

const TIMEOUT_MS = 20_000;

async function postJson(url: string, headers: Record<string, string>, body: unknown): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new AiProviderError(`Layanan AI tidak dapat dihubungi: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!res.ok) throw new AiProviderError(`Layanan AI menjawab status ${res.status}.`);
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    throw new AiProviderError('Jawaban layanan AI tidak dapat dibaca.');
  }
}

const parseArgs = (raw: unknown): Record<string, unknown> => {
  if (raw && typeof raw === 'object') return raw as Record<string, unknown>;
  try {
    const v = JSON.parse(String(raw ?? '{}'));
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

export const OPENAI_BASE_URL = 'https://api.openai.com/v1';

/**
 * An address the ISP gives for an OpenAI-compatible service, tidied; null when
 * it is not acceptable. The key travels with every call, so plain HTTP is only
 * allowed to this machine or a private network.
 */
export function aiBaseUrl(raw: string): string | null {
  let url: URL;
  try { url = new URL(raw.trim()); } catch { return null; }
  if (url.username || url.password || url.search || url.hash) return null;
  const local = /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|\[::1\])$/.test(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
  return `${url.origin}${url.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/, '')}`;
}

function openAiProvider(apiKey: string, model: string, base: string): AiProvider {
  return {
    async complete(system, items, tools) {
      const messages: unknown[] = [{ role: 'system', content: system }];
      for (const it of items) {
        if (it.kind === 'user') messages.push({ role: 'user', content: it.text });
        else if (it.kind === 'assistant') messages.push({ role: 'assistant', content: it.text });
        else if (it.kind === 'assistant_calls') {
          messages.push({
            role: 'assistant',
            content: it.text || null,
            tool_calls: it.calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } })),
          });
        } else messages.push({ role: 'tool', tool_call_id: it.callId, content: it.result });
      }
      const data = await postJson(`${base}/chat/completions`, { Authorization: `Bearer ${apiKey}` }, {
        model,
        // Some compatible services stream unless told not to.
        stream: false,
        temperature: 0.3,
        messages,
        ...(tools.length ? { tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })) } : {}),
      });
      const msg = (data.choices as { message?: { content?: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] } }[] | undefined)?.[0]?.message;
      if (!msg) throw new AiProviderError('Layanan AI tidak memberi jawaban.');
      return {
        text: (msg.content ?? '').trim(),
        toolCalls: (msg.tool_calls ?? []).map((c) => ({ id: c.id, name: c.function.name, args: parseArgs(c.function.arguments) })),
      };
    },
  };
}

function geminiProvider(apiKey: string, model: string): AiProvider {
  return {
    async complete(system, items, tools) {
      const contents: unknown[] = [];
      for (const it of items) {
        if (it.kind === 'user') contents.push({ role: 'user', parts: [{ text: it.text }] });
        else if (it.kind === 'assistant') contents.push({ role: 'model', parts: [{ text: it.text }] });
        else if (it.kind === 'assistant_calls') {
          contents.push({
            role: 'model',
            parts: [...(it.text ? [{ text: it.text }] : []), ...it.calls.map((c) => ({ functionCall: { name: c.name, args: c.args }, ...(c.signature ? { thoughtSignature: c.signature } : {}) }))],
          });
        } else {
          // Results of calls made together go back together, in one turn.
          const part = { functionResponse: { name: it.name, response: { result: it.result } } };
          const last = contents.at(-1) as { role: string; parts: object[] } | undefined;
          if (last?.role === 'user' && 'functionResponse' in last.parts[0]) last.parts.push(part);
          else contents.push({ role: 'user', parts: [part] });
        }
      }
      const data = await postJson(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        { 'x-goog-api-key': apiKey },
        {
          systemInstruction: { parts: [{ text: system }] },
          contents,
          generationConfig: { temperature: 0.3 },
          ...(tools.length ? { tools: [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters })) }] } : {}),
        },
      );
      const parts = (data.candidates as { content?: { parts?: { text?: string; functionCall?: { name: string; args?: Record<string, unknown> }; thoughtSignature?: string }[] } }[] | undefined)?.[0]?.content?.parts;
      if (!parts) throw new AiProviderError('Layanan AI tidak memberi jawaban.');
      let calls = 0;
      return {
        text: parts.map((p) => p.text ?? '').join('').trim(),
        toolCalls: parts.filter((p) => p.functionCall).map((p) => ({ id: `${p.functionCall!.name}-${calls++}`, name: p.functionCall!.name, args: parseArgs(p.functionCall!.args), ...(p.thoughtSignature ? { signature: p.thoughtSignature } : {}) })),
      };
    },
  };
}

export function createAiProvider(config: { provider: string; model: string; apiKey: string; baseUrl?: string | null }): AiProvider {
  if (!config.model.trim() || !config.apiKey.trim()) throw new AiProviderError('Model atau API key AI belum diisi.');
  if (config.provider === 'gemini') return geminiProvider(config.apiKey, config.model.trim());
  if (config.provider === 'openai') {
    const base = config.baseUrl ? aiBaseUrl(config.baseUrl) : OPENAI_BASE_URL;
    if (!base) throw new AiProviderError('Alamat API AI tidak valid.');
    return openAiProvider(config.apiKey, config.model.trim(), base);
  }
  throw new AiProviderError(`Penyedia AI tidak dikenal: ${config.provider}`);
}
