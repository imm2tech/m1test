import express from 'express';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

/**
 * Per-route JSON body limits.
 *
 * The app used one global 16 MB limit because question-media import
 * carries a base64 file (up to 10 MB decoded, ~13.3 MB encoded).
 * That let every endpoint — login included — accept 16 MB bodies.
 * Now only the import/upload routes keep 16 MB, student-state sync
 * gets a 4 MB middle tier (profile + history + wrong book), and
 * everything else is capped at 2 MB (screen snapshots are already
 * capped at ~1.5M characters by their own validation).
 */
const LARGE_BODY_PATHS = new Set([
  '/api/questions/admin/extract-media',
  '/api/questions/admin/bulk-import',
  '/api/admin/shared-questions/queue',
  '/api/admin/import-firestore',
]);

const MEDIUM_BODY_PATHS = new Set([
  '/api/student-state',
  '/api/student-state/claim-legacy',
]);

export function jsonBodyLimitForPath(pathname: string): string {
  if (LARGE_BODY_PATHS.has(pathname)) return '16mb';
  if (MEDIUM_BODY_PATHS.has(pathname)) return '4mb';
  return '2mb';
}

const parsers: Record<string, RequestHandler> = {
  '2mb': express.json({ limit: '2mb' }),
  '4mb': express.json({ limit: '4mb' }),
  '16mb': express.json({ limit: '16mb' }),
};

export function createJsonBodyParser(): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const parser = parsers[jsonBodyLimitForPath(req.path)] ?? parsers['2mb'];
    parser(req, res, (err?: unknown) => {
      if (err) {
        const status =
          (err as { status?: number; type?: string })?.status === 413 ||
          (err as { type?: string })?.type === 'entity.too.large'
            ? 413
            : 400;
        return res.status(status).json({
          error:
            status === 413
              ? 'ข้อมูลที่ส่งมีขนาดใหญ่เกินกำหนด กรุณาลดขนาดไฟล์หรือข้อมูลแล้วลองใหม่'
              : 'ข้อมูลที่ส่งมาไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง',
        });
      }
      return next();
    });
  };
}
