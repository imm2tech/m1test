import { getSessionToken } from './sessionToken';

export type ProblemCategory =
  | 'wrong_question' | 'wrong_choices' | 'wrong_image' | 'no_audio'
  | 'cannot_click' | 'slow_loading' | 'other';

export interface ProblemReport {
  id: string;
  student_id?: string;
  student_name?: string;
  username?: string;
  grade_level?: string;
  category: ProblemCategory;
  message: string;
  page_label: string;
  session_id?: string;
  question_id?: string;
  status: 'new' | 'read' | 'resolved';
  admin_reply: string;
  created_at: string;
  updated_at: string;
  has_screenshot: number;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getSessionToken();
  const res = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'SmartM1Client',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `ส่งไม่สำเร็จ (${res.status})`);
  return data as T;
}

export function submitProblemReport(payload: {
  category: ProblemCategory;
  message: string;
  pageLabel: string;
  sessionId?: string;
  questionId?: string;
  screenshotDataUrl?: string;
}) {
  return request<{ ok: boolean; id: string; duplicate?: boolean }>('/api/learning-suite/problem-reports', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchMyProblemReports() {
  return request<{ ok: boolean; reports: ProblemReport[] }>('/api/learning-suite/problem-reports/mine');
}

export function adminFetchProblemReports(status = '') {
  const q = status ? `?status=${encodeURIComponent(status)}` : '';
  return request<{ ok: boolean; reports: ProblemReport[] }>(`/api/admin/problem-reports${q}`);
}

export function adminFetchProblemScreenshot(id: string) {
  return request<{ ok: boolean; screenshotDataUrl: string }>(
    `/api/admin/problem-reports/${encodeURIComponent(id)}/screenshot`
  );
}

export function adminUpdateProblemReport(id: string, status: ProblemReport['status'], adminReply: string) {
  return request<{ ok: boolean }>(`/api/admin/problem-reports/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ status, adminReply }),
  });
}
