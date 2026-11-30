import { Component, computed, inject, signal } from '@angular/core';
import { TimetableService } from '../../timetable/data/timetable.service';
import { TeacherSlot } from '../../../core/models/api.models';

type LoadState = 'loading' | 'success' | 'error';

/** Soft colour pairs used to tell subjects apart at a glance. */
const PALETTE = [
  { bg: '#ecfdf5', fg: '#047857' }, { bg: '#eff6ff', fg: '#1d4ed8' }, { bg: '#fef3c7', fg: '#b45309' },
  { bg: '#fce7f3', fg: '#be185d' }, { bg: '#ede9fe', fg: '#6d28d9' }, { bg: '#e0f2fe', fg: '#0369a1' },
  { bg: '#fee2e2', fg: '#b91c1c' }, { bg: '#f1f5f9', fg: '#334155' }
];

/** Teacher self-service: which class, subject, room and time I teach each day (read-only). */
@Component({
  selector: 'app-my-class-schedule',
  imports: [],
  templateUrl: './my-class-schedule.component.html',
  styleUrl: './my-class-schedule.component.scss'
})
export class MyClassScheduleComponent {
  private readonly api = inject(TimetableService);
  protected readonly state = signal<LoadState>('loading');
  protected readonly slots = signal<TeacherSlot[]>([]);

  protected readonly days = [
    { n: 1, short: 'Mon', label: 'Monday' }, { n: 2, short: 'Tue', label: 'Tuesday' },
    { n: 3, short: 'Wed', label: 'Wednesday' }, { n: 4, short: 'Thu', label: 'Thursday' },
    { n: 5, short: 'Fri', label: 'Friday' }, { n: 6, short: 'Sat', label: 'Saturday' }
  ];

  /** Today as 1 (Mon) .. 7 (Sun). */
  protected readonly today = ((new Date().getDay() + 6) % 7) + 1;

  /** Selected day tab; defaults to today (or Monday on Sunday). */
  protected readonly selected = signal<number>(this.today <= 6 ? this.today : 1);

  private readonly sorted = computed(() =>
    [...this.slots()].sort((a, b) =>
      a.day_of_week - b.day_of_week ||
      (a.start_time ?? '').localeCompare(b.start_time ?? '') ||
      a.period_no - b.period_no));

  protected readonly dayItems = computed(() => this.sorted().filter((s) => s.day_of_week === this.selected()));

  protected readonly countFor = (day: number): number => this.slots().filter((s) => s.day_of_week === day).length;

  protected readonly stats = computed(() => {
    const s = this.slots();
    return {
      periods: s.length,
      classes: new Set(s.map((x) => `${x.class_id}-${x.section_id ?? ''}`)).size,
      subjects: new Set(s.map((x) => x.subject_name ?? '')).size,
      todayCount: s.filter((x) => x.day_of_week === this.today).length
    };
  });

  private readonly colorMap = computed(() => {
    const names = [...new Set(this.sorted().map((s) => s.subject_name ?? ''))];
    return new Map(names.map((n, i) => [n, PALETTE[i % PALETTE.length]]));
  });

  constructor() {
    this.api.teacherMine().subscribe({
      next: (t) => { this.slots.set(t?.items ?? []); this.state.set('success'); },
      error: () => this.state.set('error')
    });
  }

  protected color(s: TeacherSlot) {
    return this.colorMap().get(s.subject_name ?? '') ?? PALETTE[PALETTE.length - 1];
  }

  protected classLabel(s: TeacherSlot): string {
    if (!s.class_name) return '—';
    return `Class ${s.class_name}${s.section_name ? ' - ' + s.section_name : ''}`;
  }

  /** Minutes between start and end, e.g. "45 min". */
  protected duration(s: TeacherSlot): string {
    if (!s.start_time || !s.end_time) return '';
    const m = (t: string) => { const [h, mm] = t.split(':').map(Number); return h * 60 + mm; };
    const d = m(s.end_time) - m(s.start_time);
    return d > 0 ? `${d} min` : '';
  }

  /** "now" while the class is running today, "next" for the first upcoming one today. */
  protected status(s: TeacherSlot): 'now' | 'next' | 'done' | '' {
    if (s.day_of_week !== this.today || !s.start_time || !s.end_time) return '';
    const d = new Date();
    const now = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    if (now >= s.start_time && now < s.end_time) return 'now';
    if (now >= s.end_time) return 'done';
    const next = this.dayItems().find((x) => x.start_time && x.start_time > now);
    return next?.slot_id === s.slot_id ? 'next' : '';
  }
}
