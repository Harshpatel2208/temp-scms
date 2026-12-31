import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { subjectSections } from '../../frontend/src/lib/subjectGroups.js';

test('CE elective groups match the Drive folders', () => {
  const data = JSON.parse(readFileSync(new URL('../../scripts/ce-curriculum.json', import.meta.url)));
  const expected = {
    1: ['CE506E-N','CT506A-N','CT506B-N','CT506C-N','CT506D-N'],
    2: ['CT604A-N','CT604B-N','CT604C-N','CT604D-N','CT604E-N'],
    3: ['CE605D-N','CE605E-N','CE605F-N','CT605A-N','CT605B-N','CT605C-N'],
    4: ['CT703A-N','CT703B-N','CT703C-N','CT703D-N'],
    5: ['CT704A-N','CT704B-N','CT704C-N'],
    6: ['CE803D-N','CE803E-N','CT803A-N','CT803B-N','CT803C-N'],
  };
  for (const [group, codes] of Object.entries(expected))
    assert.deepEqual(data.filter(s => s.electiveGroup === Number(group)).map(s => s.code).sort(), codes.sort());
  assert.equal(data.filter(s => s.kind === 'elective').length, Object.values(expected).flat().length);
});

test('assignment sections keep elective groups separate and sorted numerically', () => {
  const sections = subjectSections([
    { id: 1, kind: 'elective', groupId: 10, groupName: 'Elective 10' },
    { id: 2, kind: 'core' },
    { id: 3, kind: 'elective', groupId: 2, groupName: 'Elective 2' },
    { id: 4, kind: 'elective', groupId: 2, groupName: 'Elective 2' },
  ]);
  assert.deepEqual(sections.map(s => [s.name, s.subjects.map(x => x.id)]),
    [['Compulsory subjects',[2]],['Elective 2',[3,4]],['Elective 10',[1]]]);
});
