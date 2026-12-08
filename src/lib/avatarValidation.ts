// SEC-008: Client-side image file validation using file size + magic-byte headers
// so renamed executables (e.g. .exe -> .jpg) and oversized files (> 5 MB) are rejected before upload.

export const AVATAR_MAX_BYTES = 5 * 1024 * 1024; // 5 MB

export type AllowedImageMime = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
export type AllowedImageExt = 'jpg' | 'png' | 'webp' | 'gif';

export function detectImageMimeFromBytes(
  bytes: Uint8Array
): { mime: AllowedImageMime; ext: AllowedImageExt } | null {
  if (!bytes || bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png' };
  }

  // GIF: GIF87a or GIF89a
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return { mime: 'image/gif', ext: 'gif' };
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }

  return null;
}

export async function validateImageFile(
  file: Blob
): Promise<{ ok: true; mime: AllowedImageMime; ext: AllowedImageExt } | { ok: false; error: string }> {
  if (!file || file.size === 0) {
    return { ok: false, error: 'Selected image file is empty.' };
  }
  if (file.size > AVATAR_MAX_BYTES) {
    return { ok: false, error: 'Image must be 5 MB or smaller.' };
  }
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const detected = detectImageMimeFromBytes(head);
  if (!detected) {
    return { ok: false, error: 'Unsupported or invalid image file. Use JPEG, PNG, WebP, or GIF.' };
  }
  return { ok: true, mime: detected.mime, ext: detected.ext };
}
