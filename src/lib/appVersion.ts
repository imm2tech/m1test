import type { AcademicQcStatus } from '../types/exam';
import { SCHEMA_VERSION } from './storageEngine';

declare const __APP_VERSION__: string | undefined;
declare const __BUILD_TIME__: string | undefined;
declare const __COMMIT_SHA__: string | undefined;
declare const __DEPLOY_ENV__: string | undefined;

export interface ClientBuildInfo {
  appVersion: string;
  schemaVersion: string;
  buildTime: string;
  commitSha: string;
  deployEnv: string;
}

export interface ServerSystemVersionInfo {
  appVersion: string;
  schemaVersion?: string;
  runtimeEnv: string;
  commitSha: string;
  startedAt: string;
  questionBank: {
    total: number;
    activeCount: number;
    retiredCount: number;
    publishedCount: number;
    draftCount: number;
    reviewRequiredCount: number;
    approvedCount: number;
    rejectedCount: number;
    byQcStatus: Record<AcademicQcStatus, number>;
    bankVersion: string;
  };
}

export const CLIENT_BUILD_INFO: ClientBuildInfo = {
  appVersion: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '3.1.0',
  schemaVersion: SCHEMA_VERSION,
  buildTime: typeof __BUILD_TIME__ !== 'undefined' ? __BUILD_TIME__ : '',
  commitSha: typeof __COMMIT_SHA__ !== 'undefined' ? __COMMIT_SHA__ : '',
  deployEnv: typeof __DEPLOY_ENV__ !== 'undefined' ? __DEPLOY_ENV__ : 'AI Studio',
};

export const APP_VERSION = CLIENT_BUILD_INFO.appVersion;
export const APP_VERSION_TAG = `V${APP_VERSION}`;
export const APP_BRAND_NAME = `SMART M.1 EXAM MASTER ${APP_VERSION_TAG}`;

export async function fetchServerSystemVersion(): Promise<ServerSystemVersionInfo | null> {
  try {
    const res = await fetch('/api/system/version', { credentials: 'include' });
    if (!res.ok) return null;
    return (await res.json()) as ServerSystemVersionInfo;
  } catch {
    return null;
  }
}
