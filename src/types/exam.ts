export type SubjectKey = 'math' | 'science' | 'english' | 'thai' | 'social' | 'aptitude';

export type Difficulty = 'BASIC' | 'NORMAL' | 'ADVANCED' | 'HARD' | 'EXPERT';

export type LegacyDifficulty = Difficulty | 'easy' | 'medium' | 'hard';

export type IllustrationType =
  | 'none'
  | 'geometry'
  | 'bar_model'
  | 'fraction_number_line'
  | 'science_experiment'
  | 'circuit'
  | 'human_body'
  | 'chart_table'
  | 'map_timeline'
  | 'english_scene'
  | 'thai_reading'
  | 'aptitude_pattern';

export type ExamModeType =
  | 'exam'
  | 'full_mock'
  | 'practice'
  | 'learning'
  | 'speed'
  | 'weak_point'
  | 'wrong_book'
  | 'daily_pretest'
  | 'adaptive';

export type AcademicQcStatus =
  | 'DRAFT'
  | 'AUTO_VALIDATED'
  | 'REVIEW_REQUIRED'
  | 'APPROVED'
  | 'REJECTED'
  | 'PUBLISHED';

export type QuestionInputType = 'mcq' | 'numeric' | 'short_answer';

export type QuestionPoolType = 'SECURE_EXAM' | 'PRACTICE' | 'OFFLINE_PRACTICE' | 'MOCK_EXAM';

export const SECURE_EXAM_MODES: ReadonlySet<ExamModeType> = new Set<ExamModeType>([
  'exam',
  'full_mock',
  'speed',
  'daily_pretest',
]);

export function isSecureExamMode(mode: ExamModeType): boolean {
  return SECURE_EXAM_MODES.has(mode);
}

export type ModuleKey =
  | 'dashboard'
  | 'daily_pretest'
  | 'study_planner'
  | 'exam_center'
  | 'question_bank'
  | 'practice'
  | 'exam'
  | 'weak_point'
  | 'speed_training'
  | 'wrong_book'
  | 'history'
  | 'smart_learning'
  | 'school_targets'
  | 'resources'
  | 'parent'
  | 'admin'
  | 'account';

export interface SubjectMeta {
  key: SubjectKey;
  nameTh: string;
  nameEn: string;
  shortCode: string;
  accentHex: string;
  targetSeconds: number;
}

export const SUBJECTS: SubjectMeta[] = [
  { key: 'math', nameTh: 'คณิตศาสตร์', nameEn: 'Mathematics', shortCode: 'MAT', accentHex: '#0284C7', targetSeconds: 75 },
  { key: 'science', nameTh: 'วิทยาศาสตร์', nameEn: 'Science', shortCode: 'SCI', accentHex: '#059669', targetSeconds: 60 },
  { key: 'english', nameTh: 'ภาษาอังกฤษ', nameEn: 'English', shortCode: 'ENG', accentHex: '#4F46E5', targetSeconds: 55 },
  { key: 'thai', nameTh: 'ภาษาไทย', nameEn: 'Thai Language', shortCode: 'THA', accentHex: '#D97706', targetSeconds: 50 },
  { key: 'social', nameTh: 'สังคมศึกษา', nameEn: 'Social Studies', shortCode: 'SOC', accentHex: '#0F766E', targetSeconds: 50 },
  { key: 'aptitude', nameTh: 'ความถนัดและเหตุผล', nameEn: 'Aptitude', shortCode: 'APT', accentHex: '#7C3AED', targetSeconds: 55 },
];

export const SUBJECT_MAP: Record<SubjectKey, SubjectMeta> = {
  math: SUBJECTS[0],
  science: SUBJECTS[1],
  english: SUBJECTS[2],
  thai: SUBJECTS[3],
  social: SUBJECTS[4],
  aptitude: SUBJECTS[5],
};

export const CHOICE_LABELS = ['ก', 'ข', 'ค', 'ง'] as const;

export const DIFFICULTY_ORDER: Difficulty[] = ['BASIC', 'NORMAL', 'ADVANCED', 'HARD', 'EXPERT'];

export const DIFFICULTY_QUOTA_PER_SUBJECT: Record<Difficulty, number> = {
  BASIC: 10,
  NORMAL: 15,
  ADVANCED: 25,
  HARD: 30,
  EXPERT: 20,
};

export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  BASIC: 'BASIC (พื้นฐาน)',
  NORMAL: 'NORMAL (มาตรฐาน)',
  ADVANCED: 'ADVANCED (ก้าวหน้า)',
  HARD: 'HARD (แข่งขัน/เข้มข้น)',
  EXPERT: 'EXPERT (ห้องเรียนพิเศษ)',
};

export const SR_INTERVALS_DAYS = [1, 3, 7, 14, 30] as const;

export const MAX_QUESTION_BANK_CAPACITY = 50000;

export function normalizeDifficulty(raw: string | undefined): Difficulty {
  if (raw === 'BASIC' || raw === 'NORMAL' || raw === 'ADVANCED' || raw === 'HARD' || raw === 'EXPERT') {
    return raw;
  }
  if (raw === 'easy') return 'BASIC';
  if (raw === 'medium') return 'NORMAL';
  if (raw === 'hard') return 'HARD';
  return 'NORMAL';
}

export type QuestionReviewStatus = 'approved' | 'pending_review' | 'rejected';

export interface Question {
  id: string;
  code: string;
  subject: SubjectKey;
  topic: string;
  subtopic: string;
  difficulty: Difficulty;
  questionType?: QuestionInputType;
  pool?: QuestionPoolType;
  question: string;
  choices: [string, string, string, string];
  /**
   * V3.0.4: Server-only protected answer key.
   * Undefined on client for unsubmitted questions (populated only after authorized server submission or for ADMIN).
   */
  correctIndex?: 0 | 1 | 2 | 3;
  /** Optional accepted text/numeric answers for numeric/short_answer items (server-only). */
  acceptedAnswers?: string[];
  /**
   * V3.0.4: Server-only protected explanation.
   * Undefined on client for unsubmitted questions.
   */
  explanation?: string;
  hint: string;
  recommendedSeconds: number;
  active: boolean;
  illustration_type: IllustrationType;
  illustration_data?: Record<string, unknown>;
  explanation_illustration_data?: Record<string, unknown>;
  /** V3.0 Expansion Engine & Import provenance */
  reviewStatus?: QuestionReviewStatus;
  /** V3.0.4 Academic Quality Control status */
  qcStatus?: AcademicQcStatus;
  qcNotes?: string[];
  sourceTag?: string;
  templateId?: string;
  createdAt?: string;
}

/** Strict server-side question representation containing protected answer key & explanation. */
export interface ProtectedQuestion extends Question {
  correctIndex: 0 | 1 | 2 | 3;
  explanation: string;
}

/** Authorized answer reveal returned by server ONLY after valid submission or in Practice/Learning after answering. */
export interface RevealedAnswerDetail {
  questionId: string;
  isCorrect: boolean;
  correctIndex: 0 | 1 | 2 | 3;
  acceptedAnswers?: string[];
  explanation: string;
  explanation_illustration_data?: Record<string, unknown>;
}

export interface QuestionAttempt {
  questionId: string;
  selectedIndex: number | null;
  textAnswer?: string | null;
  isUnknown?: boolean;
  skipped?: boolean;
  isCorrect: boolean | null;
  timeSpentSec: number;
  flagged: boolean;
  answeredAt: string | null;
}

export interface ExamIntegritySummary {
  choicesShuffled: boolean;
  tabSwitchCount: number;
  copyAttemptCount: number;
  fullscreenExitCount: number;
  rapidGuessCount: number;
  sameChoiceStreakMax: number;
  guessingFlag: boolean;
  idleLocked?: boolean;
  violationLocked?: boolean;
  integrityLevel: 'CLEAN' | 'NOTICE' | 'WARNING';
  notes?: string[];
}

export interface ExamSession {
  id: string;
  mode: ExamModeType;
  title: string;
  subjectFilter: SubjectKey | 'all';
  questionIds: string[];
  attempts: Record<string, QuestionAttempt>;
  currentIndex: number;
  elapsedSec: number;
  timeLimitSec: number | null;
  perQuestionTargetSec: number | null;
  isPaused: boolean;
  status: 'in_progress' | 'completed';
  startedAt: string;
  updatedAt: string;
  completedAt: string | null;
  score: number;
  totalQuestions: number;
  accuracy: number;
  avgTimePerQuestionSec: number;
  /** Server-authorized session flag (true for server-backed sessions) */
  serverManaged?: boolean;
  /** Post-submission revealed answers returned by server (ONLY populated after completed submission) */
  revealedAnswers?: Record<string, RevealedAnswerDetail>;
  /** Server-authoritative anti-cheat & anti-guessing summary */
  integrity?: ExamIntegritySummary;
}

export interface WrongAnswerEntry {
  questionId: string;
  wrongCount: number;
  lastWrongAt: string;
  lastSelectedIndex: number;
  mastered: boolean;
  masteredAt: string | null;
  note: string;
  /** V3.0 Spaced Repetition (1, 3, 7, 14, 30 days) */
  reviewStage?: number; // 0..4 => SR_INTERVALS_DAYS[stage], 5 => mastered
  nextReviewAt?: string | null;
  lastReviewedAt?: string | null;
  correctStreak?: number;
  repeatMistakeCount?: number;
}

export interface DailyPretestRecord {
  date: string; // YYYY-MM-DD (local date)
  sessionId: string;
  questionCount: number;
  score: number;
  accuracy: number;
  completedAt: string;
}

export interface DailyPretestState {
  defaultCount: number; // 6..100 (default 6 = 1 per subject)
  reminderEnabled: boolean;
  reminderTime: string; // HH:mm
  currentStreak: number;
  longestStreak: number;
  lastCompletedDate: string | null;
  records: DailyPretestRecord[];
}

export type StudyPhaseKey =
  | 'diagnostic'
  | 'foundation'
  | 'advanced'
  | 'mock_exams'
  | 'weak_recovery'
  | 'final_prep';

export interface StudyPlanState {
  startDate: string; // YYYY-MM-DD
  examDate: string; // YYYY-MM-DD (default startDate + 90 days)
  baseDailyQuestions: number;
  autoAdjustWorkload: boolean;
  completedMilestones: string[];
}

export interface TargetSchool {
  id: string;
  schoolName: string;
  program: string;
  examSubjects: SubjectKey[];
  subjectWeights: Partial<Record<SubjectKey, number>>; // percentage weights (optional until verified)
  admissionCriteria: string;
  applicationDates: string;
  examDate: string;
  officialSourceUrl: string;
  verificationStatus: 'official_portal_only' | 'user_verified';
  selected: boolean;
  notes: string;
  updatedAt: string;
}

export interface LearningResourceItem {
  id: string;
  title: string;
  subject: SubjectKey | 'all';
  category: 'summary' | 'formula' | 'illustrated_guide' | 'verified_link' | 'imported_material';
  summary: string;
  content?: string;
  formulaList?: string[];
  illustration_type?: IllustrationType;
  illustration_data?: Record<string, unknown>;
  externalUrl?: string;
  sourceLabel: string;
  importedQuestionCount?: number;
  createdAt: string;
}

export interface QuestionExpansionState {
  maxCapacity: number; // 50000
  pendingQuestions: Question[];
  totalGeneratedCount: number;
  lastGeneratedAt: string | null;
  syncedQuestionIds: string[];
  lastIncrementalSyncAt: string | null;
}

export interface AdminSecurityState {
  pinRequired: boolean;
  pinHash: string; // SHA-256 hex of salted PIN (never plaintext)
  isDefaultPin: boolean;
  updatedAt: string;
}

export interface StudentProfile {
  name: string;
  grade: string;
  targetSchool: string;
  dailyGoalQuestions: number;
  weeklyGoalQuestions?: number;
  parentPin: string;
}

export interface BackupSnapshot {
  id: string;
  version: string;
  createdAt: string;
  checksum: string;
  source: 'local' | 'google_drive';
  driveFileId?: string;
  driveFileUrl?: string;
  summary: {
    questionCount: number;
    historyCount: number;
    wrongCount: number;
    activeSessionCount: number;
  };
  payloadJson: string;
}

export interface CloudProvisionState {
  driveFolderId: string | null;
  driveFolderUrl: string | null;
  spreadsheetId: string | null;
  spreadsheetUrl: string | null;
  sourceZipFileId: string | null;
  sourceZipUrl: string | null;
  lastSyncedAt: string | null;
  installedVersion: string;
  installRuns: number;
  userEmail: string | null;
}

export type LogLevel = 'INFO' | 'SUCCESS' | 'WARN' | 'ERROR';

export interface SystemLogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  module: string;
  action: string;
  message: string;
}

export type QAStatus = 'PASS' | 'FAIL' | 'SKIP' | 'BLOCKED';

export interface QATestItem {
  id: string;
  phase: string;
  name: string;
  status: QAStatus;
  durationMs: number;
  evidence: string;
}

export interface WatchdogReport {
  checkedAt: string;
  healthy: boolean;
  totalQuestions: number;
  activeQuestions: number;
  duplicateCodes: number;
  invalidSchemas: number;
  orphanedWrongRefs: number;
  corruptedSessions: number;
  repairedItems: number;
  details: string[];
}

export interface AppDatabase {
  schemaVersion: string;
  profile: StudentProfile;
  questions: Question[];
  activeSessions: ExamSession[];
  history: ExamSession[];
  wrongBook: Record<string, WrongAnswerEntry>;
  backups: BackupSnapshot[];
  cloud: CloudProvisionState;
  logs: SystemLogEntry[];
  lastWatchdog: WatchdogReport | null;
  /** V3.0 Extensions (backward-compatible & idempotently migrated) */
  dailyPretest: DailyPretestState;
  studyPlan: StudyPlanState;
  targetSchools: TargetSchool[];
  learningResources: LearningResourceItem[];
  expansion: QuestionExpansionState;
  adminSecurity: AdminSecurityState;
}
