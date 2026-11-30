import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { ApiResponse } from '../../../core/models/api.models';
import { Dashboard } from '../../../core/models/school.models';

@Injectable({ providedIn: 'root' })
export class DashboardService {
  private readonly http = inject(HttpClient);
  get(): Observable<Dashboard | null> {
    return this.http.get<ApiResponse<Dashboard>>(`${environment.apiBaseUrl}/dashboard`).pipe(map((r) => r.data));
  }
}
