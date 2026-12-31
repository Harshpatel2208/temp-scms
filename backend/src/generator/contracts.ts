export type Id = number;
export type Kind = 'theory' | 'lab' | 'PROJ' | 'SEMINAR' | 'LIBRARY';
export interface Calendar {
  startTime?: string;
  periodMinutes?: number;
  workingDays: number[];
  periodsPerDay: number;
  dailyPeriods?: Record<number, number>;
  breaks: { afterPeriod: number; minutes: number }[];
}
export interface Faculty {
  id: string;
  limit: number;
  available?: number[];
}
export interface Room {
  id: Id;
  name?: string;
  capacity: number;
  room_type?: string;
  subjectIds?: Id[];
}
export interface Offering {
  id: string;
  semester: number;
  divisionIds: Id[];
  subjectId: Id;
  kind: Kind;
  strength: number;
  preferred?: string;
  qualifiedFacultyIds: string[];
  coTeachers?: string[];
  batchKey?: string;
  batchId?: number;
  electiveGroupId?: number;
  roomId?: number;
  labType?: string;
  // All members of a block occupy the same pair.
  block?: string;
  allowed?: number[];
}
export interface Assignment extends Offering {
  weekday: number;
  period: number;
  facultyIds: string[];
  assignedRoom: number | null;
}
export interface Input {
  calendar: Calendar;
  faculty: Faculty[];
  rooms: Room[];
  offerings: Offering[];
  fixed: Assignment[];
  maxNodes?: number;
}
export type Failure =
  | 'NO_ROOM_AVAILABLE'
  | 'FACULTY_WEEKLY_LOAD_EXHAUSTED'
  | 'STUDENT_CALENDAR_FULL'
  | 'DEPENDENT_CONFLICT'
  | 'SEARCH_LIMIT';
export interface Issue {
  batchId?: number;
  id: string;
  semester: number;
  divisionIds: number[];
  batchKey?: string;
  subjectId: number;
  reason: Failure;
  suggestedFix: string;
}
export interface Result {
  status: 'READY' | 'BLOCKED';
  canPublish: boolean;
  assignments: Assignment[];
  substitutions: { id: string; from: string; to: string }[];
  unassigned: Issue[];
  diagnostics: { nodes: number; relaxedElectives: string[]; exhausted: boolean };
}
export const semestersFor = (mode: 'odd' | 'even' | number) =>
  typeof mode === 'number' ? [mode] : mode === 'odd' ? [1, 3, 5, 7] : [2, 4, 6, 8];
