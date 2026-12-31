# Timetable implementation

The timetable manager supports individual semesters and odd/even previews, shared
resource reservations, practical batches, parallel elective choices, faculty
workload balancing, locked sessions, block edits and per-semester drafts and
publication. Validation checks mandatory periods, overlaps, classrooms and lab
capacity. Workload and capacity warnings require acknowledgement at publication.
Saved drafts can be validated without publishing.

## Database

Migrations 018–035 cover workload and room metadata, practical batches and
membership, attendance, integrity and permissions, faculty expertise, theory
allocations, subject archives, parallel electives, timetable exclusions and
semester drafts. The migration runner applies later upgrades in order and skips
superseded overlap rules on an already upgraded database. Back up the database
before running migrations. Never use the reset option on production.

## Code

The backend timetable routes and service manage preview, draft validation,
publication and editing. The timetable scheduling, validation and workload
libraries implement scheduling rules. The admin timetable manager, validation
report, shared grid and student/professor timetable views display the results.

## Local setup

1. Set `DATABASE_URL` in `.env` to the intended PostgreSQL database.
2. Run `npm install`.
3. For an existing database run `npm run db:migrate` (or
   `node scripts/db-init.mjs --migrate`). For an empty database run
   `node scripts/db-init.mjs`.
4. Run `npm run dev` and open the frontend URL printed by Vite.
5. Run `npm run build -w frontend`. For integration tests set
   `TEST_DATABASE_URL` to a **disposable** database, then run
   `npm test -w backend`. Tests drop its public schema.

Publishing remains an explicit action for each semester. A preview may be
incomplete when the configured resources cannot satisfy all requirements.
