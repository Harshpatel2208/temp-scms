export async function publishSemesterPreview(api, preview, revision) {
  const { deptId, semester, seed, slots, unplaced, autoAssignments, placed, kept, report, workloadWarnings } = preview;
  if (!report?.canApply || !slots.length || unplaced.some(u => !u.advisory)) {
    throw new Error('Resolve the scheduling issues before publishing.');
  }
  const saved = await api.post('/timetable/draft', {
    deptId, semester, revision,
    payload: { seed, slots, unplaced, autoAssignments, placed, kept, report, workloadWarnings },
  });
  // Publish revalidates the exact saved revision inside its transaction.
  return api.post('/timetable/draft/publish', { deptId, semester, revision: saved.revision });
}
