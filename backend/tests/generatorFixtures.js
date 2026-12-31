import { tsImport } from 'tsx/esm/api';
import { DEFAULT_CONFIG } from '../src/lib/timetable.js';
export const { solve, publishGuard } = await tsImport('../src/generator/solver.ts', import.meta.url);
export const { semestersFor } = await tsImport('../src/generator/contracts.ts', import.meta.url);
export const faculty = ['a', 'b', 'c'].map((id) => ({ id, limit: 18 }));
export const rooms = [1, 2, 3, 4, 5].map((id) => ({
  id,
  capacity: 70,
  room_type: id < 3 ? 'CLASSROOM' : 'COMPUTER_LAB',
}));
export const item = (id, options = {}) => ({
  id: String(id),
  subjectId: id,
  semester: 3,
  divisionIds: [1],
  strength: 35,
  kind: 'theory',
  qualifiedFacultyIds: ['a', 'b', 'c'],
  preferred: 'a',
  ...options,
});
export const run = (offerings, options = {}) =>
  solve({ offerings, calendar: DEFAULT_CONFIG, faculty, rooms, fixed: [], ...options });
export const time = (a) => a.weekday * 10 + a.period;
