\# PROJECT: ADVANCED COLLEGE TIMETABLE MANAGEMENT SYSTEM

\## Existing Project Enhancement – Complete Autonomous Development Specification



Act as a Principal Full-Stack Architect, Database Engineer, and Timetable Optimization Specialist.



You are working directly inside my existing College Portal project workspace (`college-portal`).



Your task is to inspect, upgrade, integrate across all affected layers (Database, Backend, Frontend, and Tests), and verify the timetable management, workload, batching, laboratory, and access-control modules.



\*\*CRITICAL RULES:\*\*

\- Do NOT create a new project or replace the existing application.

\- Work strictly inside the existing project directory and preserve the existing React + Vite + Tailwind CSS + Node.js + Express + PostgreSQL architecture.

\- Keep everything 100% generic for any college/university (do NOT hardcode any specific institution name).

\- Whenever a change impacts multiple layers, update ALL connected files together (SQL migrations, backend routes/services/middleware/lib, frontend portals/components/navigation, and automated tests).

\- Do NOT skip implementation or stop after planning. Execute end-to-end and verify with automated tests.



\---



\# PHASE 1: INSPECT EXISTING PROJECT \& MULTI-FILE IMPACT MAP



Before modifying any code:

1\. Inspect the full repository structure (`database/`, `backend/`, `frontend/`, `scripts/`, `README.md`, `.env.example`).

2\. Review existing SQL schema and migrations (up to the latest migration file `017\_promotion.sql`) so new migrations continue cleanly in sequence (`018\_...` onwards).

3\. Inspect existing backend files:

&#x20;  - `backend/src/routes/` (`timetable.js`, `admin.js`, `professor.js`, `student.js`, etc.)

&#x20;  - `backend/src/services/` (`timetableService.js`, `studentRecordService.js`, etc.)

&#x20;  - `backend/src/lib/` (`timetable.js`, `academics.js`, etc.)

&#x20;  - `backend/src/middleware/` (`auth.js`, `rbac.js`, `validate.js`)

&#x20;  - `backend/tests/` (`timetable.test.js`, `timetable\_api.test.js`, `security\_api.test.js`, etc.)

4\. Inspect existing frontend files:

&#x20;  - `frontend/src/portals/admin/` (`TimetableSetup.jsx`, `TimetableManager.jsx`, `Subjects.jsx`, `Teachers.jsx`, `MasterData.jsx`)

&#x20;  - `frontend/src/portals/professor/` (`MyTimetable.jsx`, `Attendance.jsx`, `MyClass.jsx`)

&#x20;  - `frontend/src/portals/student/` (`Timetable.jsx`, `Electives.jsx`)

&#x20;  - `frontend/src/components/` (`TimetableGrid.jsx`, `layout/nav.js`)

5\. Map out all cross-file dependencies before making edits.



\---



\# PHASE 2: ROLE-BASED ACCESS, HOD-IN-PROFESSOR \& DELEGATED TIMETABLE PERMISSIONS



Implement strict yet practical timetable and workload access control:



1\. \*\*No Separate HOD Login:\*\* HOD capabilities must live inside the existing \*\*Professor\*\* user account (via HOD flag/department linkage, not a separate login portal).

2\. \*\*Default Authorized Roles\*\* for editing weekly faculty workload, division fixed classrooms, and timetable blocks:

&#x20;  - \*\*Admin\*\* (all departments)

&#x20;  - \*\*Timetable Manager\*\* (all assigned scope)

&#x20;  - \*\*HOD\*\* (strictly scoped to their own department)

3\. \*\*Delegated Permission System:\*\*

&#x20;  - By default, regular professors/staff CANNOT edit timetables, workload limits, or fixed classrooms.

&#x20;  - \*\*Admin\*\* or \*\*HOD\*\* (for their department) can explicitly grant or revoke \*\*Timetable Edit Permission\*\* to specific faculty members.

&#x20;  - Enforce this permission check strictly on BOTH Backend RBAC middleware (`rbac.js` + route guards) and Frontend UI (hide/disable edit controls if unauthorized).



\---



\# PHASE 3: PROFESSOR WEEKLY WORKLOAD MANAGEMENT \& SMART REPLACEMENTS



Implement customizable weekly teaching workload tracking for every professor:



1\. \*\*Totally Editable Weekly Hours:\*\*

&#x20;  - Add a configurable `weekly\_workload\_hours` field per professor (e.g., 18 hrs, 20 hrs, 16 hrs).

&#x20;  - Do NOT auto-lock or hard-fix workload based on designation/rank; every professor's limit must remain completely editable by Admin, Timetable Manager, or HOD.

2\. \*\*Exact Hour Calculation Formula:\*\*

&#x20;  - \*\*1 Theory Lecture = 1 hour\*\*

&#x20;  - \*\*1 Practical / Lab Session = 2 hours\*\*

&#x20;  - Example: If a professor teaches 1 lecture + 1 lab on a given day, that day's load = 3 hours.

&#x20;  - If a professor conducts labs for 3 batches across 3 different 2-hour slots in a week, that counts as 6 hours toward their weekly load.

&#x20;  - Recalculate workload automatically during generation AND immediately after every manual block edit, swap, or removal.

3\. \*\*Red Warning + Smart Replacement Suggestion (Overrideable, Not Hard-Blocked):\*\*

&#x20;  - During timetable generation or manual block editing, if assigning a slot causes a professor's assigned hours to exceed their weekly limit:

&#x20;    - Display a prominent \*\*Red Warning\*\* showing current vs. limit hours (e.g., `19 / 18 hrs — Overload Warning`).

&#x20;    - Allow authorized users (Admin / Timetable Manager / HOD / Delegated Editor) to override and proceed if required.

&#x20;    - Immediately display \*\*Smart Replacement Suggestions\*\*: list alternative professors who teach the \*\*same subject\*\*, are \*\*100% free in that exact day/time slot\*\*, and have the \*\*lowest current weekly workload\*\* (sorted ascending by remaining/used load).

4\. \*\*Live Workload Visibility for Professors:\*\*

&#x20;  - On the Professor Portal (`MyTimetable.jsx`), display a live workload summary widget showing `Assigned / Max Weekly Hours` (e.g., `16 / 18 hrs`), remaining hours, overload status badge if exceeded, and a daily hours breakdown.



\---



\# PHASE 4: SUBJECT WEEKLY LECTURE \& LAB HOURS



Upgrade Subject Management (`Subjects.jsx` + backend subject APIs/DB):



1\. When adding or editing any subject, provide editable fields for:

&#x20;  - \*\*Weekly Lecture Hours\*\* (`lecture\_hours`)

&#x20;  - \*\*Weekly Lab Hours\*\* (`lab\_hours`)

&#x20;  - Practical requirement flag / compatible lab type

2\. \*\*Strict Validation Rules (Backend + Frontend):\*\*

&#x20;  - `lecture\_hours` MUST be `>= 1` (minimum 1 lecture hour per week).

&#x20;  - `lab\_hours` MUST be `0` or a \*\*strict multiple of 2\*\* (`0, 2, 4, 6...`).

&#x20;  - Subjects with `lab\_hours = 0` are theory-only and must not have lab sessions scheduled.

&#x20;  - Subjects with `lab\_hours = 4` (2 lab sessions) or more MUST schedule those lab sessions on \*\*different days\*\* for the same batch (never two labs of the same subject for the same batch on the same day).

3\. Display Lecture Hours and Lab Hours clearly in the subject list and timetable setup screens.

4\. \*\*Out of Scope for Now:\*\* Do NOT modify Bulk Excel Import (`BulkExcelImport.jsx` / `excelService.js`) for subject hours right now; keep hours managed through Subject Add/Edit.



\---



\# PHASE 5: SEMESTER-WISE FIXED CLASSROOM PER DIVISION



Implement permanent theory classroom allocation per division per semester:



1\. Each division can be assigned \*\*one Fixed Classroom\*\* for the semester (e.g., `Room 204`, `Block B-301`), configurable by Admin, Timetable Manager, or HOD directly in Division Management AND in the Timetable Setup/Manager header.

2\. \*\*Prominent Visibility for All Users:\*\*

&#x20;  - Display the division's Fixed Classroom clearly in the \*\*Timetable Header / Banner\*\* across ALL portals: Admin, HOD, Professor (`MyTimetable.jsx`), and Student (`Timetable.jsx`), as well as in `TimetableGrid.jsx`.

3\. \*\*Auto-Default for Theory \& Override for Labs:\*\*

&#x20;  - All regular theory lectures for that division automatically default to its Fixed Classroom.

&#x20;  - Practical/Lab sessions do NOT use the fixed theory classroom; they use laboratories.

&#x20;  - Individual slots can still be manually overridden via Block Edit if needed.

4\. \*\*Zero Classroom Clash:\*\*

&#x20;  - Prevent two divisions from being assigned the same classroom at the same day/time slot across auto-generation, manual editing, and backend DB validation.



\---



\# PHASE 6: LABORATORY MANAGEMENT \& FLEXIBLE CAPACITY



Upgrade room/infrastructure management to clearly distinguish room types:



1\. \*\*Room Categories:\*\*

&#x20;  - `CLASSROOM` (Regular Theory Classrooms)

&#x20;  - `COMPUTER\_LAB` (Computer Laboratories)

&#x20;  - `PRACTICAL\_LAB` (Department/Practical Laboratories)

&#x20;  - `OTHER\_LAB` (Specialized Laboratories)

2\. \*\*Laboratory Metadata:\*\*

&#x20;  - Lab Name, Lab Number/Code, Lab Type, \*\*Editable Maximum Capacity\*\* (default `30`–`35`), Availability, and Compatible Subjects / Lab Types.

3\. \*\*Flexible Capacity Rule (Yellow Warning + Override, NOT Hard Block):\*\*

&#x20;  - If a scheduled practical batch exceeds the selected lab's configured capacity (for example, a 37-student elective kept in 1 single batch assigned to a 33-seat lab):

&#x20;    - Do NOT hard-block the assignment.

&#x20;    - Show a clear \*\*Yellow Capacity Warning\*\* (e.g., `Batch size (37) exceeds Lab capacity (33)`) and allow Admin/HOD/Editor to confirm and override.

4\. \*\*Smart Lab Assignment:\*\*

&#x20;  - Generator selects laboratories based on availability, subject/lab-type compatibility, and capacity fit.

&#x20;  - A division can use different laboratories for different practical subjects (no permanent lab lock per division).



\---



\# PHASE 7: HYBRID PRACTICAL BATCH MANAGEMENT (REGULAR + ELECTIVES)



Implement a realistic college batching system with \*\*maximum 3 batches\*\*:



1\. \*\*Regular Division Batches (Auto-Balanced 3 Batches):\*\*

&#x20;  - Regular divisions (typically 65–75+ students) are automatically split into \*\*3 equal/balanced batches\*\* (maximum 3 batches, never auto-create more than 3).

&#x20;  - \*\*Naming Convention:\*\* `{Semester}{Division}{BatchNumber}` (e.g., Semester 7, Division C → `7C1`, `7C2`, `7C3`).

&#x20;  - \*\*Balanced Distribution Math:\*\* Distribute students as equally as possible (e.g., 75 → 25/25/25; 74 → 25/25/24; 80 → 27/27/26) with zero unassigned students, preserving existing student records.

&#x20;  - Automatically recalculate balanced counts when division student strength changes, while allowing Admin/HOD review.

2\. \*\*Elective \& Low-Enrollment Subject Batches (1 or 2 Batches Allowed):\*\*

&#x20;  - Do NOT force 3 batches for elective or low-enrollment subjects.

&#x20;  - Allow configuring \*\*1, 2, or 3 batches\*\* per practical subject based on actual enrolled student count (e.g., if 37 students enroll in an elective, allow keeping all 37 in \*\*1 single batch\*\* instead of splitting unnecessarily).

&#x20;  - Ensure every enrolled student of that elective is covered in the chosen batch(es), regardless of whether they belong to regular batches `7C1`, `7C2`, or `7C3`.

3\. \*\*Parallel Lab Execution \& Weekly Rotation:\*\*

&#x20;  - During a 2-hour practical slot for a regular division, all 3 batches (`7C1`, `7C2`, `7C3`) attend \*\*3 different practical subjects simultaneously\*\* in 3 different labs with 3 different professors.

&#x20;  - Across the week, rotate subjects across batches so that \*\*every single batch\*\* completes its full required weekly practical hours for every applicable subject (1 session for `7C1` does NOT satisfy `7C2` or `7C3`).

4\. \*\*Student Timetable \& Lab Attendance Sync:\*\*

&#x20;  - \*\*Student Portal (`Timetable.jsx`):\*\* Clearly highlight the logged-in student's specific batch row inside practical slots.

&#x20;  - \*\*Faculty Attendance (`Attendance.jsx`):\*\* When a professor opens attendance for a specific practical/lab slot \& batch, filter and display \*\*only the students belonging to that specific batch\*\* (e.g., \~25 students of `7C1` or the 37 enrolled students of the elective), NOT the entire 75-student division.



\---



\# PHASE 8: ADVANCED TIMETABLE GENERATOR \& PREVIEW FULFILLMENT



Upgrade `backend/src/lib/timetable.js` and `backend/src/services/timetableService.js` (preserving existing locked blocks and day/slot configs):



1\. \*\*Mandatory 100% Quota Fulfillment:\*\*

&#x20;  - Schedule ALL required `lecture\_hours` (1-hour theory slots) and ALL required `lab\_hours` (consecutive 2-hour practical blocks) for every subject and every applicable batch.

&#x20;  - Ensure labs are properly generated and rendered in \*\*Timetable Preview\*\* before saving/applying.

&#x20;  - Display a \*\*Subject Quota Summary\*\* in Preview (e.g., `DBMS — Theory: 4/4 ✓ | Lab: 2/2 per batch ✓`).

2\. \*\*Strict Hard-Conflict Prevention (Zero Clash):\*\*

&#x20;  - One professor CANNOT be allocated to two or more classes/batches at the exact same day and time slot (for 2-hour labs, validate BOTH consecutive slots).

&#x20;  - One classroom CANNOT be used by two divisions simultaneously.

&#x20;  - One laboratory CANNOT be used by two lab sessions simultaneously.

&#x20;  - One student batch CANNOT attend two sessions simultaneously.

&#x20;  - Theory lectures must NOT be assigned to laboratories unless explicitly overridden manually.

&#x20;  - Preserve all existing \*\*Locked Timetable Blocks\*\* untouched during regeneration.

3\. \*\*Soft Warnings (Do Not Silently Fail):\*\*

&#x20;  - If professor weekly workload is exceeded → mark with Red Warning + attach Smart Replacement Suggestions.

&#x20;  - If lab capacity is exceeded → mark with Yellow Capacity Warning.

&#x20;  - If any hard constraint makes a subject unschedulable, return an explicit diagnostic explaining the exact reason (affected subject, batch, professor, day/slot).



\---



\# PHASE 9: POST-APPLY / POST-GENERATE / POST-SAVE TIMETABLE BLOCK EDITING \& SWAP



Upgrade `TimetableManager.jsx`, `TimetableSetup.jsx`, and `TimetableGrid.jsx`:



1\. \*\*Full Post-Save \& Post-Generate Block Editing:\*\*

&#x20;  - After applying a file, running Auto/AI Generate, OR after saving a timetable, clicking \*\*any timetable block/slot\*\* opens a clean Block Edit Drawer/Modal (for authorized users).

&#x20;  - Editable fields:

&#x20;    - \*\*Session Type\*\* (Theory Lecture vs. Practical/Lab)

&#x20;    - \*\*Subject\*\*

&#x20;    - \*\*Professor\*\*

&#x20;    - \*\*Classroom\*\* (defaults to Fixed Classroom for Theory) OR \*\*Laboratory\*\* (for Practical)

&#x20;    - \*\*Day / Time Slot\*\*

&#x20;    - \*\*Batch-wise rows\*\* (when editing a Practical slot, show separate editable rows for `7C1`, `7C2`, `7C3` or the elective's 1–2 batches)

&#x20;  - Additional actions: \*\*Clear Slot\*\*, \*\*Lock/Unlock Slot\*\*, and \*\*Swap Two Slots\*\* (select another slot to swap with full conflict validation).

2\. \*\*Smart UI Pickers \& Real-Time Clash Locking:\*\*

&#x20;  - \*\*Auto Lab Room Picker:\*\* Selecting `Lab / Practical` immediately opens the \*\*Lab Rooms List\*\* filtered by lab rooms; labs busy at that time are visibly locked/disabled with the conflicting class shown.

&#x20;  - \*\*Busy Professor Lock:\*\* Professors already scheduled in another class/batch at that exact time slot are visibly disabled/locked with a label (e.g., `Busy: Sem 5 Div A`).

&#x20;  - \*\*Live Overload Warning + Suggestions:\*\* Selecting a free professor who would exceed their weekly limit immediately triggers the \*\*Red Overload Warning\*\* and displays \*\*Smart Replacement Suggestions\*\* (same-subject, slot-free, lowest-load professors) with one-click swap.

3\. \*\*3-Layer Zero-Clash Enforcement:\*\*

&#x20;  - Validate in Frontend UI, Backend API (return `409 Conflict` with clear message on any hard faculty/room/lab/batch clash), and Database constraints/transactions.

&#x20;  - Saving a block edit persists immediately to PostgreSQL, recalculates professor workload and room/lab availability in real time, preserves the rest of the timetable, and updates Admin, Professor, and Student views instantly without requiring full regeneration.



\---



\# PHASE 10: PRE-APPLY TIMETABLE VALIDATION REPORT



Before applying/publishing a generated timetable, display a structured \*\*Timetable Validation Report\*\*:



\- \*\*Theory Requirements:\*\* Complete / Incomplete (list missing hours per subject)

\- \*\*Practical Requirements:\*\* Complete / Incomplete (list missing lab hours per subject \& batch)

\- \*\*Professor Workload Status:\*\* Valid / Warning (list overloaded professors + replacement suggestions)

\- \*\*Fixed Classroom Allocation:\*\* Valid / Violation

\- \*\*Laboratory Capacity:\*\* Valid / Warning (list capacity overrides)

\- \*\*Hard Conflicts:\*\*

&#x20; - Professor Conflicts: `0`

&#x20; - Classroom Conflicts: `0`

&#x20; - Laboratory Conflicts: `0`

&#x20; - Batch Conflicts: `0`



\*\*Enforcement:\*\*

\- If any \*\*Hard Conflict\*\* (`> 0`) or unfulfilled mandatory requirement exists, display the exact affected professor, subject, batch, day, and slot and block applying until resolved.

\- If only \*\*Soft Warnings\*\* exist (workload overload or lab capacity override), allow applying with explicit Admin/HOD acknowledgement.



\---



\# PHASE 11: DATABASE MIGRATIONS \& BACKEND INTEGRITY



1\. Create clean, sequential, idempotent SQL migration files in `database/migrations/` (starting after `017\_promotion.sql`) and update `database/college\_portal.sql` / seed scripts so fresh installs and existing DBs both work cleanly.

2\. Add/update schema structures with proper foreign keys, unique/exclusion constraints, and indexes for:

&#x20;  - Professor `weekly\_workload\_hours` and `is\_hod` / delegated `can\_edit\_timetable` permissions

&#x20;  - Subject `lecture\_hours` (`CHECK >= 1`) and `lab\_hours` (`CHECK >= 0 AND lab\_hours % 2 = 0`)

&#x20;  - Division semester-wise `fixed\_classroom\_id`

&#x20;  - Room `room\_type` (`CLASSROOM`, `COMPUTER\_LAB`, `PRACTICAL\_LAB`, `OTHER\_LAB`), editable `capacity`, and lab-subject mapping

&#x20;  - Practical batches (`{Sem}{Div}{Batch}` for regular + 1–2 batch support for electives) and student-to-batch mappings

&#x20;  - Practical slot entries storing per-batch `(batch\_id, subject\_id, professor\_id, lab\_room\_id)`

3\. Wrap timetable apply, block edit, and slot swap operations in \*\*PostgreSQL transactions\*\*.

4\. Preserve all existing data and backward compatibility across existing portals (`accountant`, `payroll`, `promotion`, `results`, etc.).



\---



\# PHASE 12: FRONTEND DESIGN \& VISUAL CONSISTENCY



Maintain the existing Tailwind CSS and custom `components/ui/` design system. Do NOT redesign unrelated pages. Improve only relevant pages and components with clear visual hierarchy:

\- Prominent \*\*Fixed Classroom Badge\*\* in the Timetable Header across all portals.

\- Distinct visual tags/colours for \*\*Theory\*\* vs. \*\*Practical/Lab\*\* (with multi-batch sub-rows inside lab blocks).

\- \*\*Red Overload Warnings\*\* with one-click \*\*Smart Replacement Suggestion\*\* pills.

\- \*\*Yellow Capacity Warnings\*\* with explicit override toggle.

\- Locked/Disabled state badges for busy professors and busy labs during block editing.

\- Live \*\*Weekly Workload Progress Bar \& Daily Breakdown\*\* on `MyTimetable.jsx`.

\- Clean responsive layouts and clear validation feedback.



\---



\# PHASE 13: COMPREHENSIVE AUTOMATED TESTING



Add and execute automated tests inside `backend/tests/` (and verify frontend builds cleanly with `npm run build`):



1\. Professor with 18-hour and 20-hour customizable weekly workload calculation (1 lec = 1 hr, 1 lab = 2 hrs).

2\. Workload overload returns Red Warning + accurate Smart Replacement Suggestions (same subject, slot-free, lowest load) and allows override.

3\. HOD (inside Professor account) can edit own department workload/timetable; cannot edit another department.

4\. Regular professor blocked from editing timetable until Admin/HOD grants delegated permission; blocked again after revocation.

5\. Subject validation rejects `lecture\_hours < 1` and odd `lab\_hours` (e.g., 1, 3); accepts `lab\_hours = 0, 2, 4`.

6\. Subject with 4 lab hours schedules its 2 lab sessions on different days for the same batch.

7\. Regular division auto-balanced batch split for 75, 74, 80, and 65 students into `7C1/7C2/7C3` (max 3 batches) and recalculation on strength change.

8\. Elective subject with 37 students configured as 1 single batch scheduled in a 33-capacity lab triggers Yellow Capacity Warning and succeeds with override.

9\. Parallel labs for `7C1`, `7C2`, `7C3` in 3 different labs with 3 different professors in the same 2-hour slot + full weekly rotation.

10\. Fixed classroom auto-assigned to theory lectures and displayed in timetable payload for Admin, Professor, and Student.

11\. Strict `409 Conflict` rejection when assigning the same professor to two classes/batches at the same time slot (both theory and 2-hour lab overlap).

12\. Strict `409 Conflict` rejection on classroom clash, laboratory clash, and batch clash.

13\. Post-save individual block edit (Theory \& Lab), slot clear, and two-slot swap persist to PostgreSQL and recalculate workloads without regenerating the whole timetable.

14\. Existing locked timetable blocks preserved during regeneration.

15\. Pre-apply Validation Report accurately flags missing labs/lectures and conflicts.

16\. Faculty lab attendance endpoint returns only the specific batch's students (\~25 or 37 elective students), not the whole division.

17\. Verify all existing test suites in `backend/tests/` continue to pass.



Fix every failure before concluding.



\---



\# PHASE 14: FINAL COMPLETION REPORT



After implementation and testing are complete, provide a concise report covering:

1\. All features implemented and verified.

2\. Database migrations created and tables/columns added.

3\. Backend routes, services, middleware, and algorithm files modified.

4\. Frontend portals and components modified.

5\. Test suites executed (passed vs. failed) and frontend build status.

6\. Exact steps to run migrations and start the updated project locally.
