/** What an incoming WhatsApp message holds, whatever WhatsApp wrapped it in. */
import { normalizeMessageContent, type proto } from '@whiskeysockets/baileys';

export type IncomingImage =
  | { kind: 'image'; media: proto.Message.IImageMessage }
  | { kind: 'document'; media: proto.Message.IDocumentMessage };

export interface Incoming {
  /** What the customer typed, a caption included. */
  text: string;
  /** A photo, also one sent "as document". */
  image: IncomingImage | null;
  /** Something the app cannot open: a line for the inbox and the bot's answer. */
  other: { note: string; answer: { id: string; en: string } } | null;
}

const NOTHING: Incoming = { text: '', image: null, other: null };
const ON_PHONE = 'Buka WhatsApp di ponsel untuk melihatnya.';

/**
 * Chats with disappearing messages wrap everything once more, so the content
 * is unwrapped first. Reactions, deletions and the like hold nothing.
 */
export function readIncoming(raw: proto.IMessage | null | undefined): Incoming {
  const m = normalizeMessageContent(raw);
  if (!m) return NOTHING;

  if (m.imageMessage) return { text: m.imageMessage.caption ?? '', image: { kind: 'image', media: m.imageMessage }, other: null };

  const doc = m.documentMessage;
  if (doc) {
    const text = doc.caption && doc.caption !== doc.fileName ? doc.caption : '';
    if (doc.mimetype?.startsWith('image/')) return { text, image: { kind: 'document', media: doc }, other: null };
    return {
      text, image: null,
      other: {
        note: `📎 [Dokumen: ${doc.fileName || 'tanpa nama'}] ${ON_PHONE}`,
        answer: {
          id: 'Dokumen Kakak sudah kami terima, tetapi belum bisa dibaca otomatis. Jika ini bukti transfer, kirimkan sebagai *foto atau tangkapan layar* agar masuk antrean verifikasi.',
          en: 'We received your document, but it cannot be read automatically yet. If it is a transfer receipt, send it as a *photo or screenshot* so it can be checked.',
        },
      },
    };
  }
  if (m.audioMessage) {
    return { ...NOTHING, other: { note: `🎤 [Pesan suara] ${ON_PHONE}`, answer: { id: 'Maaf Kak, pesan suara belum bisa kami proses otomatis. Mohon *ketik* keperluan Kakak, atau balas *menu*.', en: 'Sorry, voice messages cannot be handled automatically yet. Please *type* what you need, or reply *menu*.' } } };
  }
  if (m.videoMessage) {
    return { text: m.videoMessage.caption ?? '', image: null, other: { note: `🎬 [Video] ${ON_PHONE}`, answer: { id: 'Video Kakak sudah kami terima, tetapi belum bisa diproses otomatis. Mohon *ketik* keperluan Kakak, atau balas *menu*.', en: 'We received your video, but it cannot be handled automatically yet. Please *type* what you need, or reply *menu*.' } } };
  }
  const place = m.locationMessage ?? m.liveLocationMessage;
  if (place) {
    return { ...NOTHING, other: { note: `📍 [Lokasi] https://www.google.com/maps?q=${place.degreesLatitude},${place.degreesLongitude}`, answer: { id: 'Lokasi Kakak sudah kami terima. Mohon *ketik* keperluan Kakak, atau balas *menu*.', en: 'We received your location. Please *type* what you need, or reply *menu*.' } } };
  }
  return { ...NOTHING, text: m.conversation || m.extendedTextMessage?.text || '' };
}
