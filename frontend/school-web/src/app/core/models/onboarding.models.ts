/** Staff onboarding. Snake_case fields mirror the API's jsonb. */
export type ChecklistStatus = 'Pending' | 'Received' | 'Waived';
export type OnboardingState = 'InProgress' | 'Complete';

export interface OnboardingRow {
  teacher_id: number; employee_code: string; name: string; position: string | null; phone: string | null; joining_date: string | null;
  status: string; onboarding_status: OnboardingState; onboarding_completed_at: string | null;
  has_login: boolean; must_change_password: boolean; total_items: number; done_items: number; pending_required: number;
}
export interface ChecklistItem {
  item_id: number; item_key: string; label: string; is_required: boolean; status: ChecklistStatus; received_on: string | null; note: string | null;
}
export interface OnboardingDetail {
  teacher_id: number; employee_code: string; name: string; phone: string | null; joining_date: string | null; position: string | null;
  onboarding_status: OnboardingState; onboarding_completed_at: string | null;
  has_login: boolean; username: string | null; must_change_password: boolean; last_login_at: string | null; items: ChecklistItem[];
}
/** Result of a hire. temporary_password is present only here, once. */
export interface OnboardResult {
  teacher_id: number; user_id: number | null; employee_code: string; name: string; username: string | null; position: string;
  phone: string | null; joining_date: string | null; temporary_password?: string;
}
export interface OnboardSalary {
  Basic: number; Hra: number; Transport: number; OtherAllowance: number; Pf: number; Tax: number; OtherDeduction: number; Note?: string | null;
}
export interface OnboardRequest {
  PositionId: number; ApplyDefaultSalary: boolean; FirstName: string; LastName: string | null; Gender: string | null; DateOfBirth: string | null;
  Phone: string; Email: string | null; Address: string | null; EmergencyContact: string | null;
  Designation: string | null; Qualification: string | null; Specialization: string | null; ExperienceYears: number | null; JoiningDate: string | null;
  ClassTeacherClassId: number | null; ClassTeacherSectionId: number | null; Subjects: { SubjectId: number; ClassId: number | null }[];
  CreateLogin: boolean; Username: string | null; Password: string | null;
  Salary: OnboardSalary | null; ExtraRoleIds: number[]; Documents: { Key: string; Status: ChecklistStatus }[];
}