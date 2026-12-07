import { describe, expect, it } from 'vitest';

import {
  UploadRejectedError,
  documentMimeTypes,
  imageMimeTypes,
  validateUpload,
} from './validate.js';

const png = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1,
  0, 0, 0, 1, 8, 6, 0, 0, 0,
]);
const pdf = new TextEncoder().encode('%PDF-1.4\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\n');
const exe = Uint8Array.from([
  0x4d, 0x5a, 0x90, 0x00, 0x03, 0, 0, 0, 0x04, 0, 0, 0, 0xff, 0xff, 0, 0,
]);

async function reason(promise: Promise<unknown>) {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(UploadRejectedError);
  return (error as UploadRejectedError).reason;
}

describe('validateUpload', () => {
  it('detects PNG and PDF from their bytes', async () => {
    await expect(
      validateUpload(png, { allowed: documentMimeTypes, maxBytes: 1000 }),
    ).resolves.toEqual({
      mime: 'image/png',
      extension: 'png',
    });
    await expect(
      validateUpload(pdf, { allowed: documentMimeTypes, maxBytes: 1000 }),
    ).resolves.toMatchObject({
      mime: 'application/pdf',
    });
  });

  it('rejects executables even when declared as an image', async () => {
    expect(
      await reason(
        validateUpload(exe, {
          allowed: documentMimeTypes,
          maxBytes: 1000,
          declaredMime: 'image/png',
        }),
      ),
    ).toBe('TYPE_NOT_ALLOWED');
  });

  it('rejects a declared type that does not match the bytes', async () => {
    expect(
      await reason(
        validateUpload(png, {
          allowed: documentMimeTypes,
          maxBytes: 1000,
          declaredMime: 'image/jpeg',
        }),
      ),
    ).toBe('TYPE_MISMATCH');
  });

  it('rejects PDFs where only images are allowed, empty files and oversize files', async () => {
    expect(await reason(validateUpload(pdf, { allowed: imageMimeTypes, maxBytes: 1000 }))).toBe(
      'TYPE_NOT_ALLOWED',
    );
    expect(
      await reason(validateUpload(new Uint8Array(), { allowed: imageMimeTypes, maxBytes: 1000 })),
    ).toBe('EMPTY');
    expect(await reason(validateUpload(png, { allowed: imageMimeTypes, maxBytes: 10 }))).toBe(
      'TOO_LARGE',
    );
  });
});
