import fs from 'fs';
import Tesseract from 'tesseract.js';

/**
 * Perform OCR on a local file or buffer using OCR.space Free API.
 * Uses 'helloworld' as default key if no API key is specified in process.env.
 */
export async function performOcr(imageBuffer: Buffer, ocrApiKey?: string | null): Promise<{ text: string; amount: number | null }> {
  try {
    const apiKey = ocrApiKey || process.env.OCR_SPACE_API_KEY || 'helloworld';
    const base64Image = `data:image/jpeg;base64,${imageBuffer.toString('base64')}`;

    const formData = new URLSearchParams();
    formData.append('apikey', apiKey);
    formData.append('language', 'eng');
    formData.append('isOverlayRequired', 'false');
    formData.append('base64Image', base64Image);

    const response = await fetch('https://api.ocr.space/parse/image', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formData,
    });

    if (!response.ok) {
      throw new Error(`OCR.space API responded with status ${response.status}`);
    }

    const data = await response.json();

    if (data.IsErroredOnProcessing) {
      throw new Error(data.ErrorMessage ? data.ErrorMessage.join(', ') : 'Unknown OCR.space error');
    }

    const text = data.ParsedResults?.[0]?.ParsedText || '';
    const amount = extractAmount(text);

    return { text, amount };
  } catch (error) {
    console.warn('OCR.space API failed, falling back to local Tesseract.js...', error);
    try {
      const { data: { text } } = await Tesseract.recognize(imageBuffer, 'ind');
      console.log('Tesseract.js OCR fallback successful.');
      const amount = extractAmount(text);
      return { text, amount };
    } catch (tesseractError) {
      console.error('Tesseract.js fallback also failed:', tesseractError);
      // Return empty results on failure (will still be reviewed manually)
      return { text: '', amount: null };
    }
  }
}

/**
 * Helper to extract potential Rupiah amounts from OCR text.
 * Searches for patterns like "Rp 150.000", "Rp. 100,000", "Total: 50.000", "Nominal: 75000", etc.
 */
function extractAmount(text: string): number | null {
  if (!text) return null;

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
