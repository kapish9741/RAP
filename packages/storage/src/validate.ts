import { fileTypeFromBuffer } from 'file-type';

export const documentMimeTypes = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;
export const imageMimeTypes = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type AllowedMime = (typeof documentMimeTypes)[number];

const extensions: Record<AllowedMime, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

export class UploadRejectedError extends Error {
  constructor(readonly reason: 'TOO_LARGE' | 'EMPTY' | 'TYPE_NOT_ALLOWED' | 'TYPE_MISMATCH') {
    super(reason);
    this.name = 'UploadRejectedError';
  }
}

/**
 * Validates an upload by its actual bytes (magic numbers), not the client's filename or
 * Content-Type, which are trivially spoofed (architecture §12). Returns the detected type.
 */
export async function validateUpload(
  bytes: Uint8Array,
  options: { allowed: readonly AllowedMime[]; maxBytes: number; declaredMime?: string | undefined },
): Promise<{ mime: AllowedMime; extension: string }> {
  if (bytes.byteLength === 0) throw new UploadRejectedError('EMPTY');
  if (bytes.byteLength > options.maxBytes) throw new UploadRejectedError('TOO_LARGE');

  const detected = await fileTypeFromBuffer(bytes);
  const mime = detected?.mime as AllowedMime | undefined;
  if (!mime || !options.allowed.includes(mime)) throw new UploadRejectedError('TYPE_NOT_ALLOWED');
  if (options.declaredMime && options.declaredMime !== mime)
    throw new UploadRejectedError('TYPE_MISMATCH');
  return { mime, extension: extensions[mime] };
}
