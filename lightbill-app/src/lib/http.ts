import { randomBytes } from 'crypto';

/**
 * 500 response that does not expose internal error details to the client.
 * The full error is logged with a short reference that is also returned, so
 * an operator can find it in the server log.
 */
export function serverError(err: unknown, context: string, message = 'Terjadi kesalahan pada server.'): Response {
  const ref = randomBytes(4).toString('hex');
  console.error(`[${context}] ref=${ref}`, err);
  return Response.json({ success: false, error: `${message} (ref: ${ref})`, ref }, { status: 500 });
}
