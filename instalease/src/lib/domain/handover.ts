/**
 * Handover video statements: when the product is handed over, the customer
 * (required) and guarantors (optional) record a short statement confirming
 * the deal. Mirrors `20261202180000_handover_videos.sql`.
 */

export const VIDEO_MIN_SECONDS = 30;
/** Recording stops automatically here; the database accepts up to 150 s for uploaded clips. */
export const VIDEO_MAX_SECONDS = 120;
export const VIDEO_UPLOAD_MAX_SECONDS = 150;
export const VIDEO_MAX_BYTES = 50 * 1024 * 1024;
export const VIDEO_CONTENT_TYPES = ['video/webm', 'video/mp4', 'video/quicktime'] as const;
export type VideoContentType = (typeof VIDEO_CONTENT_TYPES)[number];
export type Speaker = 'customer' | 'guarantor';
export type ScriptLang = 'en' | 'ur';

export interface ContractVideo {
  video_id: string;
  contract_id: string;
  speaker: Speaker;
  guarantor_id: string | null;
  storage_path: string;
  content_type: VideoContentType;
  duration_seconds: number;
  recorded_at: string;
}

/** "video/webm;codecs=vp8,opus" → "video/webm"; null when not an accepted type. */
export function videoContentType(mime: string): VideoContentType | null {
  const base = mime.split(';')[0].trim().toLowerCase();
  return (VIDEO_CONTENT_TYPES as readonly string[]).includes(base) ? (base as VideoContentType) : null;
}

/** First recorder format the browser supports (MP4 for iPhone Safari, WebM elsewhere). */
export function pickRecorderMimeType(isSupported: (mime: string) => boolean): string | null {
  return ['video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm'].find((mime) => isSupported(mime)) ?? null;
}

/** Problem with a clip, or null when it can be saved. */
export function videoClipIssue(seconds: number, bytes: number, mime: string): string | null {
  if (!videoContentType(mime)) return 'Use an MP4, WebM or MOV video.';
  if (!Number.isFinite(seconds) || seconds < VIDEO_MIN_SECONDS) {
    return `The statement is too short; record at least ${VIDEO_MIN_SECONDS} seconds.`;
  }
  if (seconds > VIDEO_UPLOAD_MAX_SECONDS) return 'The statement is too long; keep it under 2 minutes.';
  if (bytes > VIDEO_MAX_BYTES) return 'The video is larger than 50 MB; record it again at a lower quality.';
  return null;
}

export const formatClock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

export interface StatementTerms {
  customerName: string;
  productName: string;
  /** PKR */
  advance: number;
  /** PKR per installment */
  installment: number;
  installmentCount: number;
  /** 1 = monthly, 6 = after each harvest */
  intervalMonths: number;
  firstDueDate: string | null;
}

const pkr = (amount: number) => `Rs ${Math.round(amount).toLocaleString('en-PK')}`;

/** Lines the customer reads on camera. */
export function customerScript(terms: StatementTerms, lang: ScriptLang): string[] {
  const harvest = terms.intervalMonths === 6;
  const due = terms.firstDueDate ?? '';
  if (lang === 'ur') {
    return [
      `میرا نام ${terms.customerName} ہے اور میرا شناختی کارڈ نمبر ـــــــ ہے۔`,
      `آج میں نے ${terms.productName} درست حالت میں وصول کر لیا ہے۔`,
      `میں نے ${pkr(terms.advance)} ایڈوانس ادا کیا ہے۔`,
      `میں ${terms.installmentCount} قسطیں ${pkr(terms.installment)} ${harvest ? 'ہر 6 ماہ بعد (فصل پر)' : 'ہر ماہ'} ادا کروں گا/گی${due ? `، پہلی قسط ${due} کو` : ''}۔`,
      'میں نے معاہدہ پڑھ اور سمجھ لیا ہے، اور یہ بیان اپنی مرضی سے دے رہا/رہی ہوں۔',
    ];
  }
  return [
    `My name is ${terms.customerName} and my CNIC number is ________.`,
    `Today I have received the ${terms.productName} in working condition.`,
    `I have paid an advance of ${pkr(terms.advance)}.`,
    `I will pay ${terms.installmentCount} installments of ${pkr(terms.installment)} ${harvest ? 'every 6 months, after each harvest' : 'every month'}${due ? `, starting ${due}` : ''}.`,
    'I have read and understood the agreement, and I am giving this statement of my own free will.',
  ];
}

/** Lines a guarantor reads on camera. */
export function guarantorScript(guarantorName: string, terms: StatementTerms, lang: ScriptLang): string[] {
  if (lang === 'ur') {
    return [
      `میرا نام ${guarantorName} ہے اور میرا شناختی کارڈ نمبر ـــــــ ہے۔`,
      `میں ${terms.customerName} کی ${terms.productName} کی قسطوں کا ضامن ہوں۔`,
      `اگر ${terms.customerName} قسطیں ادا نہ کریں تو باقی رقم میں ادا کروں گا/گی۔`,
      'یہ بیان میں اپنی مرضی سے دے رہا/رہی ہوں۔',
    ];
  }
  return [
    `My name is ${guarantorName} and my CNIC number is ________.`,
    `I am the guarantor for ${terms.customerName}'s installment purchase of the ${terms.productName}.`,
    `If ${terms.customerName} does not pay, I will pay the remaining installments.`,
    'I am giving this statement of my own free will.',
  ];
}

/** What still blocks the handover; empty when the product can be handed over. */
export function handoverIssues(videos: Pick<ContractVideo, 'speaker'>[]): string[] {
  return videos.some((video) => video.speaker === 'customer') ? [] : ["Record the customer's video statement."];
}
