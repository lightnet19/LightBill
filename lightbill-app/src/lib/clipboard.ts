/**
 * Copy text; true only when it really was copied. The Clipboard API exists on
 * HTTPS only and in-app browsers may refuse it, so there is a second way.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch { /* missing or refused */ }
  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  // Inside an open dialog the focus may not leave it.
  (document.activeElement?.parentElement ?? document.body).appendChild(area);
  area.select();
  let copied = false;
  try { copied = document.execCommand('copy'); } catch { /* not supported */ }
  area.remove();
  if (!copied) window.prompt('Tidak bisa menyalin otomatis. Salin teks ini:', text);
  return copied;
}
