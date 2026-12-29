/**
 * Magic-byte file type detection for uploaded media.
 *
 * The client-supplied MIME type is only a claim; the actual bytes
 * decide. A renamed executable/script claiming to be a PNG/PDF is
 * rejected before it reaches Gemini or the snapshot store.
 */
export type DetectedFileType = 'pdf' | 'png' | 'jpeg' | 'webp' | null;

export function detectFileType(head: Buffer): DetectedFileType {
  if (head.length >= 5 && head.subarray(0, 5).toString('latin1') === '%PDF-') {
    return 'pdf';
  }
  if (
    head.length >= 8 &&
    head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47 &&
    head[4] === 0x0d && head[5] === 0x0a && head[6] === 0x1a && head[7] === 0x0a
  ) {
    return 'png';
  }
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    return 'jpeg';
  }
  if (
    head.length >= 12 &&
    head.subarray(0, 4).toString('latin1') === 'RIFF' &&
    head.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

const MIME_TO_TYPE: Record<string, Exclude<DetectedFileType, null>> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'image/jpg': 'jpeg',
  'image/webp': 'webp',
};

/**
 * Verifies base64 payload bytes match the claimed MIME type.
 * Returns an error message (Thai) or null when the file is genuine.
 * Only the head is decoded, so a 10 MB upload costs almost nothing.
 */
export function verifyBase64FileSignature(
  mimeType: string,
  cleanBase64: string
): string | null {
  const expected = MIME_TO_TYPE[String(mimeType || '').trim().toLowerCase()];
  if (!expected) return 'ชนิดไฟล์ไม่รองรับ กรุณาอัปโหลดไฟล์ PDF, PNG, JPG/JPEG หรือ WebP';
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleanBase64)) {
    return 'ข้อมูลไฟล์ไม่ถูกต้อง กรุณาอัปโหลดไฟล์ใหม่อีกครั้ง';
  }
  const head = Buffer.from(cleanBase64.slice(0, 64), 'base64');
  if (detectFileType(head) !== expected) {
    return 'เนื้อไฟล์ไม่ตรงกับชนิดไฟล์ที่ระบุ กรุณาอัปโหลดไฟล์ต้นฉบับจริง (PDF, PNG, JPG/JPEG หรือ WebP)';
  }
  return null;
}
