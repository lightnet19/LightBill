import { DEFAULT_CURRENCY } from '@/lib/countries';
import { currencyDigits, currencySymbol, fromUnits } from '@/lib/money';
import path from 'path';
import Tesseract from 'tesseract.js';

/**
 * Indonesian language data shipped with the app (@tesseract.js-data/ind), so
 * local OCR needs no internet access: without a langPath Tesseract.js
 * downloads it from cdn.jsdelivr.net on first use.
 */
export const OCR_LANG_PATH = path.join(process.cwd(), 'node_modules', '@tesseract.js-data', 'ind', '4.0.0_best_int');

// OCR is best-effort: uploads must not hang when OCR.space is unreachable or
// Tesseract cannot load its language data. Results then go to manual review.
const OCR_API_TIMEOUT_MS = 15_000;
const OCR_LOCAL_TIMEOUT_MS = 30_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`OCR timeout after ${ms} ms`)), ms).unref()),
  ]);
}

/**
 * Read a receipt image.
 *
 * Receipts contain customers' bank details, so they are sent to OCR.space only
 * when the ISP configured its own API key (tenant setting or
 * OCR_SPACE_API_KEY). Without a key OCR runs locally with Tesseract.js; the
 * image never leaves the server. (The public demo key "helloworld" is no
 * longer used.)
 */
export async function performOcr(imageBuffer: Buffer, currency: string, ocrApiKey?: string | null): Promise<{ text: string; amount: number | null }> {
  const apiKey = (ocrApiKey || process.env.OCR_SPACE_API_KEY || '').trim();
  if (apiKey) {
    try {
      return await ocrSpace(imageBuffer, currency, apiKey);
    } catch (error) {
      console.warn('OCR.space API failed, falling back to local Tesseract.js...', error instanceof Error ? error.message : error);
    }
  }
  return localOcr(imageBuffer, currency);
}

async function ocrSpace(imageBuffer: Buffer, currency: string, apiKey: string) {
  const formData = new URLSearchParams();
  formData.append('apikey', apiKey);
  formData.append('language', 'eng');
  formData.append('isOverlayRequired', 'false');
  formData.append('base64Image', `data:image/jpeg;base64,${imageBuffer.toString('base64')}`);

  const response = await fetch('https://api.ocr.space/parse/image', {
    method: 'POST',
    signal: AbortSignal.timeout(OCR_API_TIMEOUT_MS),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formData,
  });
  if (!response.ok) throw new Error(`OCR.space API responded with status ${response.status}`);

  const data = await response.json();
  if (data.IsErroredOnProcessing) {
    throw new Error(data.ErrorMessage ? data.ErrorMessage.join(', ') : 'Unknown OCR.space error');
  }
  const text = data.ParsedResults?.[0]?.ParsedText || '';
  return { text, amount: extractAmount(text, currency) };
}

async function localOcr(imageBuffer: Buffer, currency: string): Promise<{ text: string; amount: number | null }> {
  try {
    const { data: { text } } = await withTimeout(Tesseract.recognize(imageBuffer, 'ind', {
      langPath: OCR_LANG_PATH,
      // Read straight from the package; do not write ind.traineddata into the app folder.
      cacheMethod: 'none',
    }), OCR_LOCAL_TIMEOUT_MS);
    return { text, amount: extractAmount(text, currency) };
  } catch (err) {
    console.error('Local OCR (Tesseract.js) failed:', err instanceof Error ? err.message : err);
    // Empty result: the receipt still goes to manual review.
    return { text: '', amount: null };
  }
}

/**
 * Helper to extract potential Rupiah amounts from OCR text.
 * Searches for patterns like "Rp 150.000", "Rp. 100,000", "Total: 50.000", "Nominal: 75000", etc.
 */
function extractAmount(text: string, currency: string): number | null {
  if (!text) return null;
  if (currency !== DEFAULT_CURRENCY) return extractForeignAmount(text, currency);

  // Clean lines for scanning
  const lines = text.split('\n');
  
  // Clean text patterns and find Rupiah numbers
  // Matches: Rp 50.000 or Rp. 100,000 or Rp50000 or Total: 75.000
  const currencyRegex = /(?:rp\.?|total|nominal|transfer|jumlah)\s*:?\s*(\d{1,3}(?:\.\d{3})+|\d{1,3}(?:\,\d{3})+|\d+)/gi;

  let bestMatch: number | null = null;
  
  for (const line of lines) {
    let match;
    // Reset regex index
    currencyRegex.lastIndex = 0;
    
    while ((match = currencyRegex.exec(line)) !== null) {
      if (match[1]) {
        // Strip dots and commas to parse as clean number
        const cleanNumberStr = match[1].replace(/[\.,]/g, '');
        const amountVal = parseInt(cleanNumberStr, 10);
        // "Transfer 1234567890" is an account or reference number, not money.
        const looksLikeMoney = /[.,]/.test(match[1]) || /^rp/i.test(match[0]) || amountVal < 2_000_000;
        if (!looksLikeMoney || amountVal >= 100_000_000) continue;
        
        if (!isNaN(amountVal) && amountVal >= 1000) { // ISP bills are usually >= 1,000 IDR
          // We prefer amounts that end in double/triple zeros or represent normal ISP bill sizes (e.g. 50k to 500k)
          if (!bestMatch || (amountVal > bestMatch && amountVal < 2000000)) {
            bestMatch = amountVal;
          }
        }
      }
    }
  }

  // Backup simple regex to scan the whole text if no currency prefixes found
  if (!bestMatch) {
    // Look for numbers of length 5 to 7 (e.g., 10000 to 999999) with dots/commas
    const numberRegex = /\b\d{1,3}[\.,]\d{3}(?:[\.,]\d{3})?\b|\b\d{5,7}\b/g;
    const matches = text.match(numberRegex);
    if (matches) {
      for (const m of matches) {
        const val = parseInt(m.replace(/[\.,]/g, ''), 10);
        if (!isNaN(val) && val >= 5000 && val <= 1000000) {
          return val; // Return the first reasonable number representing a bill amount
        }
      }
    }
  }

  return bestMatch;
}

/** The largest amount written next to the currency or a word for "total" ("USD 1,234.50", "Total: 29,99 €"). */
export function extractForeignAmount(text: string, currency: string): number | null {
  const marks = [currency, currencySymbol(currency), currencySymbol(currency).replace(/^[A-Z]+(?=\W)/, ''), 'total', 'amount', 'nominal', 'jumlah']
    .map((m) => m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const digits = currencyDigits(currency);
  let best: number | null = null;
  for (const [, before, after] of text.matchAll(new RegExp(`(?:${marks})[^\\d\\n]{0,5}(\\d[\\d.,]*)|(\\d[\\d.,]*)[^\\S\\n]?(?:${marks})`, 'gi'))) {
    const figure = (before ?? after).replace(/[.,]+$/, '');
    // Either separator may mark the decimals: they are the ones with as many digits as the currency has.
    const [, whole, decimals] = new RegExp(`^(.*?)(?:[.,](\\d{1,${Math.max(digits, 1)}}))?$`).exec(figure)!;
    const amount = fromUnits(Number(`${whole.replace(/\D/g, '')}.${digits ? decimals ?? 0 : 0}`), currency);
    if (amount > 0 && amount < 100_000_000 && (best === null || amount > best)) best = amount;
  }
  return best;
}
