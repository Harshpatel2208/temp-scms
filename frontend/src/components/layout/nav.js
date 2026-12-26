import {
  LayoutDashboard, Palette, UserPlus, FileSpreadsheet, Database, DoorOpen, Armchair,
  ClipboardCheck, PenLine, Clock, ShieldCheck, IdCard, CalendarCheck, GraduationCap, MapPin, Wallet,
  Receipt, Coins, AlertCircle, ScanSearch, CalendarClock, CalendarCog, Settings2, CalendarPlus, Landmark, BookOpen, Users, Presentation, Award, Layers, ListChecks, ClipboardList, TrendingUp,
} from 'lucide-react';

// `mod` = [group, key] matches the admin's module toggles (hidden + blocked server-side when off).
// `group` = sidebar heading; items of one group must stay next to each other.
export const NAV = {
  admin: [
    { to: '/admin', label: 'Analytics', icon: LayoutDashboard, end: true, mod: ['admin', 'analytics'] },
    { to: '/admin/users', label: 'User Onboarding', icon: UserPlus, group: 'People' },
    { to: '/admin/import', label: 'Bulk Excel Import', icon: FileSpreadsheet, mod: ['admin', 'excel'], group: 'People' },
    { to: '/admin/students', label: 'Students', icon: GraduationCap, group: 'People' },
    { to: '/admin/teachers', label: 'Teachers', icon: Presentation, group: 'People' },
    { to: '/admin/promotion', label: 'Promotion', icon: TrendingUp, group: 'People' },
    { to: '/admin/subjects', label: 'Subjects', icon: BookOpen, group: 'Academics' },
    { to: '/admin/semesters', label: 'Semesters', icon: Layers, group: 'Academics' },
    { to: '/admin/grading', label: 'Grading', icon: Award, group: 'Academics' },
    { to: '/admin/master', label: 'Master Data', icon: Database, group: 'Academics' },
    { to: '/admin/timetable', label: 'Timetable', icon: CalendarClock, mod: ['admin', 'timetable'], group: 'Operations' },
    { to: '/admin/timetable-setup', label: 'Timetable Setup', icon: Settings2, mod: ['admin', 'timetable'], group: 'Operations' },
    { to: '/admin/cabins', label: 'Cabin Manager', icon: DoorOpen, mod: ['admin', 'cabins'], group: 'Operations' },
    { to: '/admin/seating', label: 'Seating Builder', icon: Armchair, mod: ['admin', 'seating'], group: 'Operations' },
    { to: '/admin/terms', label: 'Semester & Fees', icon: CalendarPlus, group: 'Finance & Settings' },
    { to: '/admin/payroll', label: 'Staff Payroll', icon: Landmark, mod: ['admin', 'payroll'], group: 'Finance & Settings' },
    { to: '/admin/customize', label: 'Portal Customizer', icon: Palette, group: 'Finance & Settings' },
  ],
  professor: [
    { to: '/professor/class', label: 'My Class', icon: Users, needs: 'mentor', group: 'Classes' },
    { to: '/professor/other-classes', label: 'Other Classes', icon: Layers, group: 'Classes' },
    { to: '/professor', label: 'Attendance', icon: ClipboardCheck, end: true, mod: ['professor', 'attendance'], group: 'Classes' },
    { to: '/professor/marks', label: 'Marks Entry', icon: PenLine, mod: ['professor', 'marks'], group: 'Classes' },
    { to: '/professor/timetable', label: 'My Timetable', icon: CalendarClock, mod: ['professor', 'timetable'], group: 'Schedule & Duties' },
    { to: '/professor/manage-timetable', label: 'Manage Timetable', icon: CalendarCog, mod: ['professor', 'timetable'], needs: 'ttManager', group: 'Schedule & Duties' },
    { to: '/professor/cabin', label: 'Cabin Hours', icon: Clock, mod: ['professor', 'cabin'], group: 'Schedule & Duties' },
    { to: '/professor/duties', label: 'Exam Duty', icon: ShieldCheck, mod: ['professor', 'duties'], group: 'Schedule & Duties' },
    { to: '/professor/salary', label: 'My Salary', icon: Landmark, mod: ['professor', 'salary'], group: 'My Salary' },
  ],
  student: [
    { to: '/student/timetable', label: 'Timetable', icon: CalendarClock, mod: ['student', 'timetable'], group: 'Academics' },
    { to: '/student/attendance', label: 'Attendance', icon: CalendarCheck, mod: ['student', 'attendance'], group: 'Academics' },
    { to: '/student/marks', label: 'Marksheet', icon: GraduationCap, mod: ['student', 'marks'], group: 'Academics' },
    { to: '/student/electives', label: 'Choose Subjects', icon: ListChecks, group: 'Academics' },
    { to: '/student/fees', label: 'Fee Portal', icon: Wallet, mod: ['student', 'fees'], group: 'Fees' },
    { to: '/student', label: 'Digital ID', icon: IdCard, end: true, mod: ['student', 'profile'], group: 'Campus & ID' },
    { to: '/student/seat-cabin', label: 'Seat & Cabin', icon: MapPin, mod: ['student', 'seatCabin'], group: 'Campus & ID' },
    { to: '/student/details', label: 'My Details', icon: ClipboardList, group: 'Profile' },
  ],
  lab_assistant: [
    { to: '/lab', label: 'My Salary', icon: Landmark, end: true, mod: ['labAssistant', 'salary'] },
  ],
  accountant: [
    { to: '/accountant', label: 'Collection', icon: Coins, end: true, mod: ['accountant', 'collection'], group: 'Fee Desk' },
    { to: '/accountant/receipts', label: 'Receipts', icon: ScanSearch, mod: ['accountant', 'receipts'], group: 'Fee Desk' },
    { to: '/accountant/defaulters', label: 'Defaulters', icon: AlertCircle, mod: ['accountant', 'defaulters'], group: 'Fee Desk' },
    { to: '/accountant/structures', label: 'Fee Structures', icon: Receipt, mod: ['accountant', 'structures'], group: 'Fee Setup' },
    { to: '/accountant/terms', label: 'Semester Fees', icon: CalendarPlus, mod: ['accountant', 'structures'], group: 'Fee Setup' },
    { to: '/accountant/payroll', label: 'Staff Salaries', icon: Landmark, mod: ['accountant', 'payroll'], group: 'Payroll' },
  ],
};

export const ROLE_LABEL = { admin: 'Administrator', professor: 'Professor', student: 'Student', accountant: 'Accountant', lab_assistant: 'Lab Assistant' };
/** URL segment of a role's portal (lab assistants live under /lab). */
export const rolePath = (role) => (role === 'lab_assistant' ? 'lab' : role);
export const roleHome = (role) => `/${rolePath(role)}`;
