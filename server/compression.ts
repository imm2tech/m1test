import zlib from 'node:zlib';
import type { NextFunction, Request, Response } from 'express';

// Render's free workspace includes only 5 GB outbound bandwidth/month.
// The edge already compresses, but compressing at the origin as well
// keeps the bytes leaving this process small (JS/CSS/JSON shrink ~75%)
// regardless of how the platform meters egress. No new dependency:
// node:zlib streams are enough.
const MIN_COMPRESS_BYTES = 4096;
const COMPRESSIBLE_TYPE =
  /^(?:text\/|application\/(?:json|javascript|xml|manifest\+json)|image\/svg\+xml)/i;

function pickEncoding(req: Request): 'gzip' | null {
  // Gzip level 6 only: Brotli saves a little more but costs noticeably
  // more CPU/RAM on the 512 MB free instance, which was under OOM/502
  // investigation when compression was disabled. JSON/JS/CSS still
  // shrink by roughly two thirds or more with gzip.
  const accept = String(req.headers['accept-encoding'] || '');
  if (/\bgzip\b/.test(accept)) return 'gzip';
  return null;
}

export function createCompressionMiddleware() {
  return (req: Request, res: Response, next: NextFunction) => {
    const encoding = pickEncoding(req);
    // Range responses must stay byte-exact; SSE must flush immediately.
    if (!encoding || req.headers.range) return next();

    const originalWrite = res.write.bind(res);
    const originalEnd = res.end.bind(res);
    let compressor: zlib.Gzip | null = null;
    let decided = false;
    let bufferedBytes = 0;
    const buffered: Buffer[] = [];

    const shouldCompress = (): boolean => {
      if (res.statusCode === 204 || res.statusCode === 304) return false;
      if (res.getHeader('Content-Encoding')) return false;
      const cacheControl = String(res.getHeader('Cache-Control') || '');
      if (/no-transform/i.test(cacheControl)) return false;
      const type = String(res.getHeader('Content-Type') || '');
      if (!COMPRESSIBLE_TYPE.test(type)) return false;
      if (/text\/event-stream/i.test(type)) return false;
      const length = Number(res.getHeader('Content-Length') || 0);
      if (length > 0 && length < MIN_COMPRESS_BYTES) return false;
      return true;
    };

    const startCompression = () => {
      compressor = zlib.createGzip({ level: 6 });
      res.removeHeader('Content-Length');
      // ETag was computed for the uncompressed body; drop it so caches
      // never validate a compressed variant against the raw one.
      res.removeHeader('ETag');
      res.setHeader('Content-Encoding', encoding);
      res.setHeader('Vary', 'Accept-Encoding');
      compressor.on('data', (chunk: Buffer) => {
        if (!originalWrite(chunk)) compressor?.pause();
      });
      res.on('drain', () => compressor?.resume());
      for (const chunk of buffered) compressor.write(chunk);
      buffered.length = 0;
    };

    const flushBufferedRaw = () => {
      for (const chunk of buffered) originalWrite(chunk);
      buffered.length = 0;
    };

    res.write = ((chunk: unknown, ...args: unknown[]) => {
      const buf = Buffer.isBuffer(chunk)
        ? chunk
        : Buffer.from(String(chunk ?? ''), (args[0] as BufferEncoding) || 'utf8');
      if (compressor) {
        compressor.write(buf);
        return true;
      }
      if (decided) return originalWrite(buf);
      if (!shouldCompress()) {
        decided = true;
        flushBufferedRaw();
        return originalWrite(buf);
      }
      // Wait until we know the body is worth compressing; small API
      // replies go out untouched.
      buffered.push(buf);
      bufferedBytes += buf.length;
      if (bufferedBytes >= MIN_COMPRESS_BYTES) {
        decided = true;
        startCompression();
      }
      return true;
    }) as typeof res.write;

    res.end = ((chunk?: unknown, ...args: unknown[]) => {
      const callback = args.find((a) => typeof a === 'function') as
        | (() => void)
        | undefined;
      if (chunk != null && typeof chunk !== 'function') {
        res.write(chunk as never);
      }
      if (compressor) {
        compressor.once('end', () => originalEnd(callback));
        compressor.end();
        return res;
      }
      if (!decided) {
        decided = true;
        flushBufferedRaw();
      }
      return originalEnd(callback);
    }) as typeof res.end;

    next();
  };
}
