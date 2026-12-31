# EduNestIO - Roles and Permissions

Source of truth: `database/06_seed_reference_data.sql` and `database/modules/*.sql` (role to permission mappings), and `backend/EduNestIO.Common/Security/Roles.cs` (constants). Permissions are the real authorization boundary, checked on the server with `[RequirePermission]`. The role only decides which permissions a user gets.

This file lists the seeded defaults. A school can create its own roles and change what people can do from the access-control screen (`access.manage`, module 41). Platform permissions (`platform.*`) can never be delegated.

## 1. Role levels

| Level | Roles | Scope |
|---|---|---|
| Platform | PlatformOwner (login `superadmin`) | Whole system, not tied to one school |
| School | SchoolAdmin, Principal, Accountant, AdmissionOfficer, Receptionist, Teacher, ClassTeacher, Librarian, TransportManager, HRPayrollManager, Staff | One tenant (school) |
| Self-service | Student, Guardian | Own data only |

PlatformOwner, Student and Guardian never appear in a school's role list on the access-control screen. There is a single platform role: the old `SaaSSuperAdmin` role was unused and was removed by module 43.

### Quick summary (Hindi)

**Platform level (पूरे सिस्टम के लिए)**

- **PlatformOwner (login `superadmin`):** आप, यानी project owner। एक ही platform role, जिसके पास पूरा access है: owner portal (schools, plans, subscriptions, payments) और किसी भी स्कूल का portal खोलने की सुविधा।
- **स्कूल का portal देखना:** owner portal के header में "Open school portal…" dropdown से स्कूल चुनें। वह स्कूल SchoolAdmin की permissions के साथ खुलेगा। "Back to owner portal" से वापस आएँ। हर बार स्कूल खोलना और बंद करना `core.audit_log` में दर्ज होता है।

**School level (हर स्कूल के अंदर)**

- **SchoolAdmin:** स्कूल का मुख्य admin। स्कूल की settings, logins और roles manage करता है (`access.manage`)।
- **Principal:** प्रिंसिपल। स्कूल के कामों की निगरानी करता है।
- **Accountant:** fees, collection और finance का काम देखता है।
- **AdmissionOfficer:** admission की enquiries और applications संभालता है।
- **Teacher:** पढ़ाने वाला शिक्षक। attendance, marks और assignments का काम करता है।
- **ClassTeacher:** किसी एक class का मुख्य शिक्षक।
- **Librarian:** library संभालता है।
- **TransportManager:** बस और transport देखता है।
- **HRPayrollManager:** staff, payroll और leave संभालता है।
- **Receptionist:** front desk का काम, जैसे visitors और enquiries।

## 2. Role details

| Role | Level | Purpose |
|---|---|---|
| **PlatformOwner** | Platform | The single platform account (login `superadmin`). Owner portal: schools, plans, subscriptions, payments. Can open any school's portal and act there with the SchoolAdmin permission set. The school sign-in refuses this role. |
| **SchoolAdmin** | School | School owner/administrator inside one tenant. Full control of the school, including logins, roles and subscription payment. |
| **Principal** | School | Runs the school day to day. Almost the same as SchoolAdmin, but it cannot manage logins/roles (`access.manage`) or pay the subscription (`billing.pay`). It also has `teacher.self` (own profile and leave). |
| **Accountant** | School | Fees, collection, reversals. Read-only view of payroll, billing and transport. |
| **AdmissionOfficer** | School | Enquiries and admissions; can create and update students. |
| **Receptionist** | School | Front desk. Enquiries, creating students, fee collection. |
| **Teacher** | School | Teaching staff. Attendance, marks, assignments, report cards. Timetable is read-only. Cannot open Examination/Results screens (`exam.view` removed). |
| **ClassTeacher** | School | Teacher plus leave approval for own class. Same timetable and exam restrictions as Teacher. |
| **Librarian** | School | Self-service only plus school activities. |
| **TransportManager** | School | Transport routes, vehicles and student assignment. |
| **HRPayrollManager** | School | Teacher/staff records and payroll. |
| **Staff** | School | General staff. Self-service only plus school activities. Seeded by module 37 (staff positions). |
| **Student** | Self-service | Student portal. Own fees, assignments, attendance, report card, leave. |
| **Guardian** | Self-service | Parent/guardian portal. Same access as Student for their child. |

## 3. Permissions by role

### PlatformOwner

- `platform.owner` - Owner portal access
- `platform.tenant.manage` - Manage tenants/subscriptions
- While a school is open: all SchoolAdmin permissions for that school only.

### SchoolAdmin

- `idcard.generate` - Generate and print student and staff ID cards
- `academic.manage` - Manage academic years/terms/classes/sections/subjects
- `academic.view` - View academic setup
- `access.manage` - Create logins and roles, and choose what each person can see and do
- `admission.convert` - Convert an accepted enquiry into a student
- `admission.manage` - Create/update enquiries and follow-ups
- `admission.view` - View enquiries/admissions
- `assignment.manage` - Create/edit and grade assignments
- `assignment.view` - View assignments
- `attendance.mark` - Mark/correct attendance
- `attendance.view` - View attendance registers and history
- `billing.pay` - Pay subscription invoices and update the billing contact
- `billing.view` - 
- `communication.manage` - Create activities and send WhatsApp messages to guardians
- `communication.view` - View school activities and the WhatsApp message log
- `exam.manage` - Create exams, subjects, grading scheme
- `exam.marks` - Enter/moderate marks
- `exam.publish` - Publish results
- `exam.reportcard` - View and generate student report cards
- `exam.view` - View exams and results
- `fee.collect` - Record payments / issue receipts
- `fee.manage` - Manage fee heads/structures and assign fees
- `fee.reverse` - Reverse a payment (authorized)
- `fee.view` - View fee structures, demands, balances, reports
- `holiday.manage` - Create, edit and cancel holidays and notify everyone
- `leave.manage` - Review, approve or reject leave requests
- `payroll.manage` - Set teacher salaries, generate payroll and mark salaries paid
- `payroll.view` - View teacher salary structures and payroll
- `settings.manage` - Change school settings
- `settings.view` - View school settings
- `student.create` - Create students
- `student.delete` - Deactivate students
- `student.promote` - Promote, graduate or withdraw students (academic progression)
- `student.status` - 
- `student.update` - Update students
- `student.view` - View students
- `teacher.manage` - Create, edit, deactivate teachers and reset their passwords
- `teacher.view` - View teacher profiles
- `timetable.manage` - Create/edit the weekly timetable
- `timetable.view` - View timetables
- `transport.manage` - Manage routes, vehicles, assign students and bill transport fees
- `transport.view` - View transport routes, vehicles and students

### Principal

- `idcard.generate` - Generate and print student and staff ID cards
- `academic.manage` - Manage academic years/terms/classes/sections/subjects
- `academic.view` - View academic setup
- `admission.convert` - Convert an accepted enquiry into a student
- `admission.manage` - Create/update enquiries and follow-ups
- `admission.view` - View enquiries/admissions
- `assignment.manage` - Create/edit and grade assignments
- `assignment.view` - View assignments
- `attendance.mark` - Mark/correct attendance
- `attendance.view` - View attendance registers and history
- `billing.view` - 
- `communication.manage` - Create activities and send WhatsApp messages to guardians
- `communication.view` - View school activities and the WhatsApp message log
- `exam.manage` - Create exams, subjects, grading scheme
- `exam.marks` - Enter/moderate marks
- `exam.publish` - Publish results
- `exam.reportcard` - View and generate student report cards
- `exam.view` - View exams and results
- `fee.collect` - Record payments / issue receipts
- `fee.manage` - Manage fee heads/structures and assign fees
- `fee.reverse` - Reverse a payment (authorized)
- `fee.view` - View fee structures, demands, balances, reports
- `holiday.manage` - Create, edit and cancel holidays and notify everyone
- `leave.manage` - Review, approve or reject leave requests
- `payroll.manage` - Set teacher salaries, generate payroll and mark salaries paid
- `payroll.view` - View teacher salary structures and payroll
- `settings.manage` - Change school settings
- `settings.view` - View school settings
- `student.create` - Create students
- `student.delete` - Deactivate students
- `student.promote` - Promote, graduate or withdraw students (academic progression)
- `student.status` - 
- `student.update` - Update students
- `student.view` - View students
- `teacher.manage` - Create, edit, deactivate teachers and reset their passwords
- `teacher.self` - Teacher self-service: own profile, attendance, leave and payslips
- `teacher.view` - View teacher profiles
- `timetable.manage` - Create/edit the weekly timetable
- `timetable.view` - View timetables
- `transport.manage` - Manage routes, vehicles, assign students and bill transport fees
- `transport.view` - View transport routes, vehicles and students

### Accountant

- `attendance.view` - View attendance registers and history
- `billing.view` - 
- `communication.view` - View school activities and the WhatsApp message log
- `fee.collect` - Record payments / issue receipts
- `fee.manage` - Manage fee heads/structures and assign fees
- `fee.reverse` - Reverse a payment (authorized)
- `fee.view` - View fee structures, demands, balances, reports
- `payroll.view` - View teacher salary structures and payroll
- `teacher.self` - Teacher self-service: own profile, attendance, leave and payslips
- `transport.view` - View transport routes, vehicles and students

### AdmissionOfficer

- `academic.view` - View academic setup
- `admission.convert` - Convert an accepted enquiry into a student
- `admission.manage` - Create/update enquiries and follow-ups
- `admission.view` - View enquiries/admissions
- `communication.view` - View school activities and the WhatsApp message log
- `student.create` - Create students
- `student.update` - Update students
- `student.view` - View students
- `teacher.self` - Teacher self-service: own profile, attendance, leave and payslips

### Receptionist

- `academic.view` - View academic setup
- `admission.manage` - Create/update enquiries and follow-ups
- `admission.view` - View enquiries/admissions
- `attendance.view` - View attendance registers and history
- `communication.view` - View school activities and the WhatsApp message log
- `fee.collect` - Record payments / issue receipts
- `fee.view` - View fee structures, demands, balances, reports
- `student.create` - Create students
- `student.update` - Update students
- `student.view` - View students
- `teacher.self` - Teacher self-service: own profile, attendance, leave and payslips
- `transport.view` - View transport routes, vehicles and students

### Teacher

- `academic.view` - View academic setup
- `assignment.manage` - Create/edit and grade assignments
- `assignment.view` - View assignments
- `attendance.mark` - Mark/correct attendance
- `attendance.view` - View attendance registers and history
- `communication.view` - View school activities and the WhatsApp message log
- `exam.marks` - Enter/moderate marks
- `exam.reportcard` - View and generate student report cards
- `student.view` - View students
- `teacher.self` - Teacher self-service: own profile, attendance, leave and payslips
- `timetable.view` - View timetables

### ClassTeacher

- `academic.view` - View academic setup
- `assignment.manage` - Create/edit and grade assignments
- `assignment.view` - View assignments
- `attendance.mark` - Mark/correct attendance
- `attendance.view` - View attendance registers and history
- `communication.view` - View school activities and the WhatsApp message log
- `exam.marks` - Enter/moderate marks
- `exam.reportcard` - View and generate student report cards
- `leave.manage` - Review, approve or reject leave requests
- `student.view` - View students
- `teacher.self` - Teacher self-service: own profile, attendance, leave and payslips
- `timetable.view` - View timetables

### Librarian

- `communication.view` - View school activities and the WhatsApp message log
- `teacher.self` - Teacher self-service: own profile, attendance, leave and payslips

### TransportManager

- `communication.view` - View school activities and the WhatsApp message log
- `teacher.self` - Teacher self-service: own profile, attendance, leave and payslips
- `transport.manage` - Manage routes, vehicles, assign students and bill transport fees
- `transport.view` - View transport routes, vehicles and students

### HRPayrollManager

- `communication.view` - View school activities and the WhatsApp message log
- `payroll.manage` - Set teacher salaries, generate payroll and mark salaries paid
- `payroll.view` - View teacher salary structures and payroll
- `teacher.manage` - Create, edit, deactivate teachers and reset their passwords
- `teacher.self` - Teacher self-service: own profile, attendance, leave and payslips
- `teacher.view` - View teacher profiles

### Staff

- `communication.view` - View school activities and the WhatsApp message log
- `teacher.self` - Teacher self-service: own profile, attendance, leave and payslips

### Student

- `academic.view` - View academic setup
- `assignment.submit` - Submit own assignment work
- `assignment.view` - View assignments
- `attendance.view` - View attendance registers and history
- `exam.reportcard` - View and generate student report cards
- `exam.view` - View exams and results
- `fee.self` - View and pay own fees (student / guardian portal)
- `leave.apply` - Apply for and cancel own leave requests
- `portal.self` - Access own student self-service portal
- `student.view` - View students
- `timetable.view` - View timetables

### Guardian

- `academic.view` - View academic setup
- `assignment.submit` - Submit own assignment work
- `assignment.view` - View assignments
- `attendance.view` - View attendance registers and history
- `exam.reportcard` - View and generate student report cards
- `exam.view` - View exams and results
- `fee.self` - View and pay own fees (student / guardian portal)
- `leave.apply` - Apply for and cancel own leave requests
- `portal.self` - Access own student self-service portal
- `student.view` - View students
- `timetable.view` - View timetables

## 4. Permission matrix

| Permission | SchoolAdmin | Principal | Accountant | AdmissionOfficer | Receptionist | Teacher | ClassTeacher | HRPayrollManager | TransportManager | Librarian | Staff | Student | Guardian |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| `academic.manage` | Y | Y | - | - | - | - | - | - | - | - | - | - | - |
| `academic.view` | Y | Y | - | Y | Y | Y | Y | - | - | - | - | Y | Y |
| `access.manage` | Y | - | - | - | - | - | - | - | - | - | - | - | - |
| `admission.convert` | Y | Y | - | Y | - | - | - | - | - | - | - | - | - |
| `admission.manage` | Y | Y | - | Y | Y | - | - | - | - | - | - | - | - |
| `admission.view` | Y | Y | - | Y | Y | - | - | - | - | - | - | - | - |
| `assignment.manage` | Y | Y | - | - | - | Y | Y | - | - | - | - | - | - |
| `assignment.submit` | - | - | - | - | - | - | - | - | - | - | - | Y | Y |
| `assignment.view` | Y | Y | - | - | - | Y | Y | - | - | - | - | Y | Y |
| `attendance.mark` | Y | Y | - | - | - | Y | Y | - | - | - | - | - | - |
| `attendance.view` | Y | Y | Y | - | Y | Y | Y | - | - | - | - | Y | Y |
| `billing.pay` | Y | - | - | - | - | - | - | - | - | - | - | - | - |
| `communication.manage` | Y | Y | - | - | - | - | - | - | - | - | - | - | - |
| `communication.view` | Y | Y | Y | Y | Y | Y | Y | Y | Y | Y | Y | - | - |
| `exam.manage` | Y | Y | - | - | - | - | - | - | - | - | - | - | - |
| `exam.marks` | Y | Y | - | - | - | Y | Y | - | - | - | - | - | - |
| `exam.publish` | Y | Y | - | - | - | - | - | - | - | - | - | - | - |
| `exam.reportcard` | Y | Y | - | - | - | Y | Y | - | - | - | - | Y | Y |
| `exam.view` | Y | Y | - | - | - | - | - | - | - | - | - | Y | Y |
| `fee.collect` | Y | Y | Y | - | Y | - | - | - | - | - | - | - | - |
| `fee.manage` | Y | Y | Y | - | - | - | - | - | - | - | - | - | - |
| `fee.reverse` | Y | Y | Y | - | - | - | - | - | - | - | - | - | - |
| `fee.self` | - | - | - | - | - | - | - | - | - | - | - | Y | Y |
| `fee.view` | Y | Y | Y | - | Y | - | - | - | - | - | - | - | - |
| `holiday.manage` | Y | Y | - | - | - | - | - | - | - | - | - | - | - |
| `idcard.generate` | Y | Y | - | - | - | - | - | - | - | - | - | - | - |
| `leave.apply` | - | - | - | - | - | - | - | - | - | - | - | Y | Y |
| `leave.manage` | Y | Y | - | - | - | - | Y | - | - | - | - | - | - |
| `payroll.manage` | Y | Y | - | - | - | - | - | Y | - | - | - | - | - |
| `payroll.view` | Y | Y | Y | - | - | - | - | Y | - | - | - | - | - |
| `portal.self` | - | - | - | - | - | - | - | - | - | - | - | Y | Y |
| `settings.manage` | Y | Y | - | - | - | - | - | - | - | - | - | - | - |
| `settings.view` | Y | Y | - | - | - | - | - | - | - | - | - | - | - |
| `student.create` | Y | Y | - | Y | Y | - | - | - | - | - | - | - | - |
| `student.delete` | Y | Y | - | - | - | - | - | - | - | - | - | - | - |
| `student.promote` | Y | Y | - | - | - | - | - | - | - | - | - | - | - |
| `student.update` | Y | Y | - | Y | Y | - | - | - | - | - | - | - | - |
| `student.view` | Y | Y | - | Y | Y | Y | Y | - | - | - | - | Y | Y |
| `teacher.manage` | Y | Y | - | - | - | - | - | Y | - | - | - | - | - |
| `teacher.self` | - | Y | Y | Y | Y | Y | Y | Y | Y | Y | Y | - | - |
| `teacher.view` | Y | Y | - | - | - | - | - | Y | - | - | - | - | - |
| `timetable.manage` | Y | Y | - | - | - | - | - | - | - | - | - | - | - |
| `timetable.view` | Y | Y | - | - | - | Y | Y | - | - | - | - | Y | Y |
| `transport.manage` | Y | Y | - | - | - | - | - | - | Y | - | - | - | - |
| `transport.view` | Y | Y | Y | - | Y | - | - | - | Y | - | - | - | - |

Platform permissions: `platform.owner` and `platform.tenant.manage` = PlatformOwner.

## 5. Demo logins

See [test-logins.md](test-logins.md). Password for all demo users is `Demo@12345` (local testing only). Platform owner: `superadmin` at `/owner/login`.

## 6. Notes

- Owner school view (module 43): `POST /api/auth/switch-school { tenantId }` (0 = back to owner portal). It needs the PlatformOwner role. The chosen school is stored on the owner's own session, which then resolves to that tenant with SchoolAdmin permissions. Every switch is written to `core.audit_log` (`OwnerEnterSchool` / `OwnerExitSchool`). The subscription gate never blocks the owner.
- ID cards (module 44): the **ID Cards** page (Administration menu) needs `idcard.generate`. Six card designs, single or bulk printing (by class/section or staff position), A4 sheets or one card per page. Photos come from `academics.student.photo_url` / `academics.teacher.photo_url`.
- If you add a module, add its permissions and role mappings in `database/modules/` and the constants in `Roles.cs`, then update this file.
- The older `modules-and-permissions.md` only covers the Student module and is out of date.

