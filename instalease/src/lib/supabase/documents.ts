/**
 * Private document storage (PRIV-01).
 *
 * Identity documents, signatures and payment slips live in private buckets.
 * Rows store the object *path*; viewers get a short-lived signed URL. Older
 * rows may hold a public URL from before the buckets were private, so
 * `toObjectPath` accepts both.
 *
 * Paths start with a tenant folder that storage policies check:
 *   customer-documents / guarantor-signatures → `{shopId}/…`
 *   payment-slips                             → `{userId}/…`
 *   handover-videos                           → `{shopId}/handover/…`
 */

import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase/client';

export type PrivateBucket = 'customer-documents' | 'guarantor-signatures' | 'payment-slips' | 'handover-videos';

/** Signed URLs are for immediate viewing only. */
export const SIGNED_URL_TTL_SECONDS = 300;

const EXTENSION_BY_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
  'video/webm': 'webm',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
};

/** Allowed MIME types per bucket; mirrors the bucket configuration. */
export const ALLOWED_TYPES: Record<PrivateBucket, readonly string[]> = {
  'customer-documents': ['image/jpeg', 'image/png', 'image/webp'],
  'guarantor-signatures': ['image/png'],
  'payment-slips': ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
  'handover-videos': ['video/webm', 'video/mp4', 'video/quicktime'],
};

export class DocumentTypeError extends Error {
  constructor(bucket: PrivateBucket) {
    super(`Unsupported file type. Allowed: ${ALLOWED_TYPES[bucket].map((type) => EXTENSION_BY_TYPE[type]).join(', ')}`);
    this.name = 'DocumentTypeError';
  }
}

/**
 * Build a collision-free object path under a tenant folder. The extension
 * comes from the validated MIME type, never from the user's file name.
 */
export function buildObjectPath(
  bucket: PrivateBucket,
  ownerId: string,
  folder: string,
  contentType: string,
  id: string = crypto.randomUUID(),
): string {
  if (!ALLOWED_TYPES[bucket].includes(contentType)) throw new DocumentTypeError(bucket);
  return `${ownerId}/${folder}/${id}.${EXTENSION_BY_TYPE[contentType]}`;
}

/**
 * Object path for a stored reference: a bare path, or a legacy Supabase
 * public/signed URL for the same bucket. Returns null for anything else
 * (e.g. an external URL), which callers must not sign.
 */
export function toObjectPath(bucket: PrivateBucket, stored: string | null | undefined): string | null {
  const value = stored?.trim();
  if (!value) return null;
  if (!/^https?:\/\//i.test(value)) return value.replace(/^\/+/, '');

  let pathname: string;
  try {
    pathname = new URL(value).pathname;
  } catch {
    return null;
  }
  const match = /^\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/.exec(pathname);
  if (!match || match[1] !== bucket) return null;
  try {
    return decodeURIComponent(match[2]);
  } catch {
    return null;
  }
}

/** Upload to a private bucket and return the path to store on the row. */
export async function uploadPrivateDocument(
  bucket: PrivateBucket,
  ownerId: string,
  folder: string,
  file: Blob,
): Promise<string> {
  const path = buildObjectPath(bucket, ownerId, folder, file.type);
  const { error } = await supabase.storage.from(bucket).upload(path, file, {
    contentType: file.type,
    cacheControl: '0',
    upsert: false,
  });
  if (error) throw error;
  return path;
}

export async function getSignedDocumentUrl(
  bucket: PrivateBucket,
  stored: string | null | undefined,
  expiresIn: number = SIGNED_URL_TTL_SECONDS,
): Promise<string | null> {
  const path = toObjectPath(bucket, stored);
  if (!path) return null;
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, expiresIn);
  if (error) throw error;
  return data.signedUrl;
}

/** Signed URL for display; refreshed before it expires. */
export function useSignedDocumentUrl(bucket: PrivateBucket, stored: string | null | undefined) {
  return useQuery({
    queryKey: ['signed-document', bucket, stored ?? ''],
    queryFn: () => getSignedDocumentUrl(bucket, stored),
    enabled: !!stored,
    staleTime: (SIGNED_URL_TTL_SECONDS - 60) * 1000,
    gcTime: SIGNED_URL_TTL_SECONDS * 1000,
  });
}
