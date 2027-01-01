import { useEffect, useState } from 'react';
import type { GradeLevel, SubjectKey } from '../types/exam';

/**
 * Real server question-bank counts. The local seed in db.questions is
 * only a starter subset (5,000) while the live bank is larger, so any
 * screen showing bank size must use these server numbers — and show
 * "ไม่ทราบ" when they cannot be loaded, never the stale local count.
 */
export interface ServerQuestionBankStats {
  total: number;
  activeCount: number;
  byGradeLevel: Record<GradeLevel, number>;
  bySubject: Record<SubjectKey, number>;
  byGradeSubject: Record<GradeLevel, Record<SubjectKey, number>>;
}

const GRADES: GradeLevel[] = ['P4', 'P5', 'P6'];
const SUBJECTS: SubjectKey[] = ['math', 'science', 'english', 'thai', 'social', 'aptitude'];

function num(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}

export function parseQuestionBankStats(raw: unknown): ServerQuestionBankStats | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  const total = num(d.total);
  const activeCount = num(d.activeCount);
  if (total == null || activeCount == null) return null;
  const byGradeLevel = {} as Record<GradeLevel, number>;
  const bySubject = {} as Record<SubjectKey, number>;
  const byGradeSubject = {} as Record<GradeLevel, Record<SubjectKey, number>>;
  const gradeRaw = (d.byGradeLevel ?? {}) as Record<string, unknown>;
  const subjectRaw = (d.bySubject ?? {}) as Record<string, unknown>;
  const gradeSubjectRaw = (d.byGradeSubject ?? {}) as Record<string, Record<string, unknown>>;
  for (const g of GRADES) {
    byGradeLevel[g] = num(gradeRaw[g]) ?? 0;
    byGradeSubject[g] = {} as Record<SubjectKey, number>;
    for (const s of SUBJECTS) byGradeSubject[g][s] = num(gradeSubjectRaw[g]?.[s]) ?? 0;
  }
  for (const s of SUBJECTS) bySubject[s] = num(subjectRaw[s]) ?? 0;
  return { total, activeCount, byGradeLevel, bySubject, byGradeSubject };
}

let cached: { at: number; stats: ServerQuestionBankStats } | null = null;
let inFlight: Promise<ServerQuestionBankStats | null> | null = null;

export async function fetchQuestionBankStats(
  fetcher: typeof fetch = fetch
): Promise<ServerQuestionBankStats | null> {
  if (cached && Date.now() - cached.at < 60_000) return cached.stats;
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const res = await fetcher('/api/question-bank/stats', { credentials: 'include' });
      if (!res.ok) return null;
      const stats = parseQuestionBankStats(await res.json().catch(() => null));
      if (stats) cached = { at: Date.now(), stats };
      return stats;
    } catch {
      return null;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

export function useQuestionBankStats(): ServerQuestionBankStats | null {
  const [stats, setStats] = useState<ServerQuestionBankStats | null>(cached?.stats ?? null);
  useEffect(() => {
    let alive = true;
    void fetchQuestionBankStats().then((s) => {
      if (alive && s) setStats(s);
    });
    return () => {
      alive = false;
    };
  }, []);
  return stats;
}

/** Bank count label: real number, or ไม่ทราบ — never a stale local count. */
export function formatBankCount(n: number | null | undefined): string {
  return n == null ? 'ไม่ทราบ' : n.toLocaleString('th-TH');
}
