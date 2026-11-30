import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TransportService } from './data/transport.service';
import { AuthStore } from '../../core/auth/auth.store';
import { NotificationService } from '../../core/services/notification.service';
import { ConfirmService } from '../../shared/ui/confirm.service';
import { ModalComponent } from '../../shared/ui/modal.component';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { RouteList, TransportCandidate, TransportRoute, TransportStudent, Vehicle } from '../../core/models/ops.models';

type Tab = 'routes' | 'vehicles' | 'students' | 'fees';

interface StopRow { stopId: number | null; name: string; time: string; fare: number | null; }
interface RouteForm { id: number | null; name: string; start: string; end: string; description: string; active: boolean; stops: StopRow[]; }
interface VehicleForm { id: number | null; reg: string; type: string; capacity: number | null; driver: string; phone: string; attendant: string; routeId: number | null; active: boolean; }
interface AssignForm { query: string; picked: TransportCandidate | null; routeId: number | null; stopId: number | null; start: string; }

/** Transport: routes with stop fares, vehicles, students on transport and monthly transport fees. */
@Component({
  selector: 'app-transport',
  imports: [DatePipe, FormsModule, ModalComponent, MoneyPipe],
  templateUrl: './transport.component.html',
  styles: `
    .rgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 1rem; }
    .rc { background: #fff; border: 1px solid #e5e9ef; border-radius: 18px; padding: 1rem 1.1rem; box-shadow: 0 1px 2px rgba(16,24,40,.06), 0 6px 20px rgba(16,24,40,.05); display: flex; flex-direction: column; gap: .5rem; }
    .rc--off { opacity: .6; }
    .rc header { display: flex; gap: .8rem; align-items: center; } .rc h3 { margin: 0; font-size: 1.02rem; }
    .rc__ic { width: 44px; height: 44px; border-radius: 14px; background: #fef3c7; display: grid; place-items: center; font-size: 1.4rem; flex: none; }
    .path { font-size: .8rem; color: #667085; }
    .stops { list-style: none; margin: .2rem 0; padding: 0 0 0 .9rem; border-left: 2px dashed #d0d5dd; display: grid; gap: .45rem; }
    .stops li { position: relative; display: flex; justify-content: space-between; gap: .6rem; font-size: .84rem; }
    .stops li::before { content: ''; position: absolute; left: -1.28rem; top: .35rem; width: 9px; height: 9px; border-radius: 50%; background: #16a34a; border: 2px solid #fff; box-shadow: 0 0 0 1.5px #16a34a; }
    .stops small { color: #667085; } .stops b { white-space: nowrap; }
    .cap { height: 8px; border-radius: 999px; background: #eef2f6; overflow: hidden; } .cap i { display: block; height: 100%; background: linear-gradient(90deg, #4ade80, #16a34a); } .cap i.full { background: linear-gradient(90deg, #fca5a5, #ef4444); }
    .rc footer { display: flex; gap: .4rem; margin-top: .2rem; align-items: center; }
    .stoprow { display: grid; grid-template-columns: 1.4fr 110px 110px 34px; gap: .5rem; align-items: start; margin-bottom: .45rem; }
    @media (max-width: 560px) { .stoprow { grid-template-columns: 1fr 1fr; } }
    .hits2 { list-style: none; margin: .3rem 0 0; padding: 0; border: 1px solid #e5e9ef; border-radius: 12px; max-height: 190px; overflow: auto; }
    .hits2 li { padding: .5rem .7rem; cursor: pointer; font-size: .86rem; border-bottom: 1px solid #f2f4f7; } .hits2 li:hover { background: #f0fdf4; }
    .picked { display: flex; align-items: center; justify-content: space-between; background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px; padding: .5rem .8rem; }
  `
})
export class TransportComponent {
  private readonly api = inject(TransportService);
  private readonly notify = inject(NotificationService);
  private readonly confirm = inject(ConfirmService);
  protected readonly canManage = inject(AuthStore).hasPermission('transport.manage');

  protected readonly tab = signal<Tab>('routes');
  protected readonly busy = signal(false);
  protected readonly touched = signal(false);
  protected readonly routes = signal<RouteList | null>(null);
  protected readonly vehicles = signal<Vehicle[]>([]);
  protected readonly students = signal<TransportStudent[]>([]);
  protected readonly currency = computed(() => this.routes()?.currency_code ?? 'INR');
  protected readonly today = new Date().toLocaleDateString('en-CA');

  protected readonly routeForm = signal<RouteForm | null>(null);
  protected readonly vehicleForm = signal<VehicleForm | null>(null);
  protected readonly assign = signal<AssignForm | null>(null);
  protected readonly candidates = signal<TransportCandidate[]>([]);
  protected readonly stopForm = signal<{ s: TransportStudent; date: string; reason: string } | null>(null);
  protected readonly changeForm = signal<{ s: TransportStudent; routeId: number; stopId: number } | null>(null);

  protected stFilter: { routeId: number | null; search: string; status: string } = { routeId: null, search: '', status: 'Active' };
  protected feeYear = new Date().getFullYear();
  protected feeMonth = new Date().getMonth() + 1;
  protected feeDue = '';
  private timer: ReturnType<typeof setTimeout> | undefined;
  protected readonly months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  constructor() { this.loadRoutes(); }

  protected setTab(t: Tab): void {
    this.tab.set(t);
    if (t === 'routes') this.loadRoutes();
    if (t === 'vehicles') { this.loadVehicles(); this.loadRoutes(); }
    if (t === 'students') { this.loadStudents(); this.loadRoutes(); }
  }

  protected loadRoutes(): void { this.api.routes().subscribe((r) => this.routes.set(r)); }
  protected loadVehicles(): void { this.api.vehicles().subscribe((v) => this.vehicles.set(v)); }
  protected loadStudents(): void { this.api.transportStudents({ routeId: this.stFilter.routeId, search: this.stFilter.search.trim(), status: this.stFilter.status }).subscribe((s) => this.students.set(s)); }
  protected onSearch(): void { clearTimeout(this.timer); this.timer = setTimeout(() => this.loadStudents(), 300); }
  protected pct(r: TransportRoute): number { return r.capacity ? Math.min(100, (r.students / r.capacity) * 100) : 0; }
  protected t5(v: string | null): string { return v ? v.slice(0, 5) : ''; }
  protected stopsOf(routeId: number | null): TransportRoute['stops'] { return this.routes()?.items.find((r) => r.route_id === Number(routeId))?.stops ?? []; }
  protected fareOf(routeId: number | null, stopId: number | null): number | null { return this.stopsOf(routeId).find((s) => s.stop_id === Number(stopId))?.monthly_fare ?? null; }
  protected activeRoutes(): TransportRoute[] { return (this.routes()?.items ?? []).filter((r) => r.is_active); }

  // ---------------- routes ----------------
  protected openRoute(r?: TransportRoute): void {
    this.touched.set(false);
    this.routeForm.set({
      id: r?.route_id ?? null, name: r?.name ?? '', start: r?.start_point ?? '', end: r?.end_point ?? '', description: r?.description ?? '', active: r?.is_active ?? true,
      stops: r ? r.stops.map((s) => ({ stopId: s.stop_id, name: s.name, time: this.t5(s.pickup_time), fare: s.monthly_fare })) : [{ stopId: null, name: '', time: '', fare: null }]
    });
  }
  protected addStop(f: RouteForm): void { f.stops.push({ stopId: null, name: '', time: '', fare: null }); }
  protected removeStop(f: RouteForm, i: number): void { if (f.stops.length > 1) f.stops.splice(i, 1); }

  protected routeErrors(f: RouteForm): Record<string, string> {
    const e: Record<string, string> = {};
    const name = f.name.trim();
    if (!name) e['name'] = 'Enter the route name.';
    else if ((this.routes()?.items ?? []).some((r) => r.route_id !== f.id && r.name.toLowerCase() === name.toLowerCase())) e['name'] = 'A route with this name already exists.';
    f.stops.forEach((s, i) => {
      if (!s.name.trim()) e['stop' + i] = 'Stop name is required.';
      else if (s.fare === null || (s.fare as unknown) === '' || Number(s.fare) < 0) e['fare' + i] = 'Enter the monthly fare.';
    });
    return e;
  }

  protected saveRoute(): void {
    const f = this.routeForm();
    if (!f) return;
    this.touched.set(true);
    if (Object.keys(this.routeErrors(f)).length) { this.notify.error('Please fix the highlighted fields.'); return; }
    this.busy.set(true);
    this.api.saveRoute({
      RouteId: f.id, Name: f.name.trim(), StartPoint: f.start.trim() || null, EndPoint: f.end.trim() || null, Description: f.description.trim() || null, IsActive: f.active,
      Stops: f.stops.map((s) => ({ StopId: s.stopId, Name: s.name.trim(), PickupTime: s.time || null, MonthlyFare: Number(s.fare) }))
    }).subscribe({
      next: (r) => { this.busy.set(false); if (r.isSuccess) { this.notify.success('Route saved.'); this.routeForm.set(null); this.loadRoutes(); } else this.notify.error(r.resultCodeDescription ?? 'Failed.'); },
      error: () => this.busy.set(false)
    });
  }

  protected async removeRoute(r: TransportRoute): Promise<void> {
    const c = await this.confirm.ask({ title: `Delete route “${r.name}”?`, message: 'Routes that ever had students cannot be deleted; mark them inactive instead.', confirmText: 'Delete', danger: true });
    if (!c.ok) return;
    this.api.deleteRoute(r.route_id).subscribe((x) => { if (x.isSuccess) { this.notify.success('Route deleted.'); this.loadRoutes(); } else this.notify.error(x.resultCodeDescription ?? 'Failed.'); });
  }

  // ---------------- vehicles ----------------
  protected openVehicle(v?: Vehicle): void {
    this.touched.set(false);
    this.vehicleForm.set({ id: v?.vehicle_id ?? null, reg: v?.reg_number ?? '', type: v?.vehicle_type ?? 'Bus', capacity: v?.capacity ?? null, driver: v?.driver_name ?? '', phone: v?.driver_phone ?? '', attendant: v?.attendant_name ?? '', routeId: v?.route_id ?? null, active: v?.is_active ?? true });
  }

  protected vehicleErrors(f: VehicleForm): Record<string, string> {
    const e: Record<string, string> = {};
    if (!f.reg.trim()) e['reg'] = 'Enter the registration number.';
    if (!f.capacity || Number(f.capacity) < 1 || Number(f.capacity) > 200) e['capacity'] = 'Seats must be 1 to 200.';
    if (f.phone.trim() && (f.phone.replace(/\D/g, '').length < 7 || f.phone.replace(/\D/g, '').length > 15)) e['phone'] = 'Enter a valid phone number.';
    return e;
  }

  protected saveVehicle(): void {
    const f = this.vehicleForm();
    if (!f) return;
    this.touched.set(true);
    if (Object.keys(this.vehicleErrors(f)).length) return;
    this.busy.set(true);
    this.api.saveVehicle({ VehicleId: f.id, RegNumber: f.reg.trim(), VehicleType: f.type, Capacity: Number(f.capacity), DriverName: f.driver.trim() || null, DriverPhone: f.phone.trim() || null, AttendantName: f.attendant.trim() || null, RouteId: f.routeId, IsActive: f.active }).subscribe({
      next: (r) => { this.busy.set(false); if (r.isSuccess) { this.notify.success('Vehicle saved.'); this.vehicleForm.set(null); this.loadVehicles(); this.loadRoutes(); } else this.notify.error(r.resultCodeDescription ?? 'Failed.'); },
      error: () => this.busy.set(false)
    });
  }

  protected async removeVehicle(v: Vehicle): Promise<void> {
    const c = await this.confirm.ask({ title: `Delete vehicle ${v.reg_number}?`, message: 'Students stay on their route.', confirmText: 'Delete', danger: true });
    if (!c.ok) return;
    this.api.deleteVehicle(v.vehicle_id).subscribe((x) => { if (x.isSuccess) { this.notify.success('Vehicle deleted.'); this.loadVehicles(); this.loadRoutes(); } else this.notify.error(x.resultCodeDescription ?? 'Failed.'); });
  }

  // ---------------- students ----------------
  protected openAssign(): void { this.touched.set(false); this.candidates.set([]); this.assign.set({ query: '', picked: null, routeId: null, stopId: null, start: this.today }); this.findCandidates(''); }

  protected findCandidates(q: string): void { this.api.candidates(q.trim()).subscribe((c) => this.candidates.set(c)); }
  protected onCandidateSearch(f: AssignForm): void { clearTimeout(this.timer); this.timer = setTimeout(() => this.findCandidates(f.query), 250); }

  protected assignErrors(f: AssignForm): Record<string, string> {
    const e: Record<string, string> = {};
    if (!f.picked) e['student'] = 'Select a student.';
    if (!f.routeId) e['route'] = 'Select a route.';
    if (f.routeId && !f.stopId) e['stop'] = 'Select the pickup stop.';
    if (!f.start) e['start'] = 'Choose the start date.';
    return e;
  }

  protected saveAssign(): void {
    const f = this.assign();
    if (!f) return;
    this.touched.set(true);
    if (Object.keys(this.assignErrors(f)).length) return;
    this.busy.set(true);
    this.api.assign({ StudentId: f.picked!.student_id, RouteId: Number(f.routeId), StopId: Number(f.stopId), StartDate: f.start }).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r.isSuccess) { this.notify.success(r.data?.billed ? 'Student added. This month’s transport fee is added to their fees.' : 'Student added to transport.'); this.assign.set(null); this.loadStudents(); this.loadRoutes(); }
        else this.notify.error(r.resultCodeDescription ?? 'Failed.');
      },
      error: () => this.busy.set(false)
    });
  }

  protected openStop(s: TransportStudent): void { this.stopForm.set({ s, date: this.today, reason: '' }); }
  protected saveStop(): void {
    const f = this.stopForm();
    if (!f) return;
    this.busy.set(true);
    this.api.stopTransport({ StId: f.s.st_id, EndDate: f.date || null, Reason: f.reason.trim() || null }).subscribe({
      next: (r) => { this.busy.set(false); if (r.isSuccess) { this.notify.success('Transport stopped. No more monthly fees will be created.'); this.stopForm.set(null); this.loadStudents(); this.loadRoutes(); } else this.notify.error(r.resultCodeDescription ?? 'Failed.'); },
      error: () => this.busy.set(false)
    });
  }

  protected openChange(s: TransportStudent): void { this.changeForm.set({ s, routeId: s.route_id, stopId: s.stop_id }); }
  protected saveChange(): void {
    const f = this.changeForm();
    if (!f) return;
    this.busy.set(true);
    this.api.changeStop({ StId: f.s.st_id, RouteId: Number(f.routeId), StopId: Number(f.stopId) }).subscribe({
      next: (r) => { this.busy.set(false); if (r.isSuccess) { this.notify.success('Route / stop updated. Fees already billed are unchanged.'); this.changeForm.set(null); this.loadStudents(); this.loadRoutes(); } else this.notify.error(r.resultCodeDescription ?? 'Failed.'); },
      error: () => this.busy.set(false)
    });
  }

  // ---------------- fees ----------------
  protected async generate(): Promise<void> {
    const c = await this.confirm.ask({
      title: 'Bill transport fees?',
      message: `Every student on transport gets the ${this.months[this.feeMonth - 1]} ${this.feeYear} transport fee (their stop's monthly fare) in the fee ledger. Students already billed for that month are skipped.`,
      confirmText: 'Generate fees'
    });
    if (!c.ok) return;
    this.busy.set(true);
    this.api.generateTransportFees({ Year: Number(this.feeYear), Month: Number(this.feeMonth), DueDate: this.feeDue || null }).subscribe({
      next: (r) => { this.busy.set(false); if (r.isSuccess && r.data) this.notify.success(`${r.data.created} fee entries created, ${r.data.skipped} skipped (already billed or not on transport that month).`); else this.notify.error(r.resultCodeDescription ?? 'Failed.'); },
      error: () => this.busy.set(false)
    });
  }
}
