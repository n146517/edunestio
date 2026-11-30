/** Holidays, transport and documents (snake_case from the API). */

export type HolidayType = 'Public' | 'School' | 'Vacation' | 'Emergency';
export type HolidayAudience = 'All' | 'Students' | 'Staff';

export interface Holiday {
  holiday_id: number; title: string; description: string | null; start_date: string; end_date: string; days: number;
  holiday_type: HolidayType; applies_to: HolidayAudience; notified_at: string | null; notified_count: number;
}

export interface HolidayUpsert {
  HolidayId?: number | null; Title: string; Description?: string | null; StartDate: string; EndDate?: string | null;
  HolidayType: HolidayType; AppliesTo: HolidayAudience; Notify: boolean;
}

export interface TransportStop { stop_id: number; name: string; pickup_time: string | null; monthly_fare: number; students: number; }
export interface TransportRoute {
  route_id: number; name: string; start_point: string | null; end_point: string | null; description: string | null; is_active: boolean;
  students: number; capacity: number; stops: TransportStop[];
}
export interface RouteList { items: TransportRoute[]; currency_code: string; }

export interface Vehicle {
  vehicle_id: number; reg_number: string; vehicle_type: string; capacity: number; driver_name: string | null; driver_phone: string | null;
  attendant_name: string | null; route_id: number | null; route_name: string | null; is_active: boolean; route_students: number;
}

export interface TransportStudent {
  st_id: number; student_id: number; admission_number: string; first_name: string; last_name: string; class_name: string | null; section_name: string | null;
  guardian_phone: string | null; route_id: number; route_name: string; stop_id: number; stop_name: string; monthly_fare: number;
  start_date: string; end_date: string | null; status: 'Active' | 'Stopped'; stop_reason: string | null;
}

export interface TransportCandidate { student_id: number; admission_number: string; first_name: string; last_name: string; class_name: string | null; section_name: string | null; }

export interface MyTransport {
  transport: {
    route_name: string; start_point: string | null; end_point: string | null; stop_name: string; pickup_time: string | null; monthly_fare: number; since: string; currency_code: string;
    vehicle: { reg_number: string; driver_name: string | null; driver_phone: string | null; attendant_name: string | null } | null;
  } | null;
}

export type DocFormat = 'classic' | 'modern' | 'compact' | 'elegant' | 'minimal';
export type DocType = 'receipt' | 'payslip' | 'reportcard';