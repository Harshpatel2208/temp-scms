/** Keep each elective choice separate from compulsory subjects and other choices. */
export function subjectSections(subjects) {
  const core = [], ungrouped = [], groups = new Map();
  for (const subject of subjects) {
    if (subject.kind !== 'elective') core.push(subject);
    else if (subject.groupId == null) ungrouped.push(subject);
    else {
      if (!groups.has(subject.groupId)) groups.set(subject.groupId, {
        id: subject.groupId, name: subject.groupName || 'Elective', pickCount: subject.pickCount, subjects: [],
      });
      groups.get(subject.groupId).subjects.push(subject);
    }
  }
  const sections = [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  return [
    ...(core.length ? [{ id: 'core', name: 'Compulsory subjects', subjects: core }] : []),
    ...sections,
    ...(ungrouped.length ? [{ id: 'ungrouped', name: 'Electives without a group', subjects: ungrouped }] : []),
  ];
}
