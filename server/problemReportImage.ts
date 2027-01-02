/**
 * Problem-report screenshot signature check: verify the decoded
 * magic bytes match the claimed type so a renamed/forged file
 * cannot pass as a screenshot. Pure module, no DB imports, so
 * tests can import it without the whole learning-suite router.
 */
export function verifyBase64FileSignature(
  base64: string,
  claimedType: 'jpeg' | 'png' | 'webp'
): boolean {
  if (typeof base64 !== 'string' || base64.length === 0) return false;
  let head: Buffer;
  try {
    head = Buffer.from(base64.slice(0, 64), 'base64');
  } catch {
    return false;
  }
  if (claimedType === 'jpeg') {
    return head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  }
  if (claimedType === 'png') {
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    return head.length >= sig.length && sig.every((b, i) => head[i] === b);
  }
  // WebP: RIFF container with WEBP form type at bytes 8-11.
  return (
    head.length >= 12 &&
    head.toString('ascii', 0, 4) === 'RIFF' &&
    head.toString('ascii', 8, 12) === 'WEBP'
  );
}
