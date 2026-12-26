# Phase 14 — Partial completion report

Implemented timetable metadata migration 018, subject hour validation and creation fields, a weekly workload display, and pure workload, balanced batch and replacement helpers. Added unit tests for the helpers. Existing project paths were preserved.

Incomplete: delegated access work was left untouched. Parallel lab scheduling, batch persistence and attendance integration, fixed classroom and lab assignment, full block editing and pre-apply validation are not implemented. Subject editing UI and workload limit editing remain outstanding.

Verification: frontend build failed because vite was unavailable. Offline dependency installation failed with EPERM on the npm cache. See timetable-test-results.txt for timetable unit results. Full backend suite was not run. No database migration was executed.

After restoring dependencies, run npm run db:migrate, npm run build and npm run dev from the project root. Database connection settings must be configured in .env.
