import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse } from '../models/api.models';

/** School name, address and logo shown in the portal header for everyone in the school. */
export interface SchoolBranding {
  tenant_id: number;
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  logo_url: string | null;
}

/** Loads and holds the current school's branding (GET api/settings/branding). */
@Injectable({ providedIn: 'root' })
export class BrandingStore {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/settings`;

  readonly branding = signal<SchoolBranding | null>(null);

  /** Reloads for the signed-in school. Failures keep the header usable with the name from sign-in. */
  load(): void {
    // Drop the previous school's logo first (sign-out / owner switching schools in the same tab).
    this.branding.set(null);
    this.http.get<ApiResponse<SchoolBranding>>(`${this.base}/branding`).subscribe({
      next: (r) => this.branding.set(r.data ?? null),
      error: () => this.branding.set(null)
    });
  }

  /** Upload (data URL) or remove (null) the logo; updates the header right away on success. */
  setLogo(logoUrl: string | null): Observable<ApiResponse> {
    return this.http.put<ApiResponse>(`${this.base}/logo`, { LogoUrl: logoUrl }).pipe(
      map((r) => {
        if (r.isSuccess) this.branding.update((b) => (b ? { ...b, logo_url: logoUrl } : b));
        return r;
      })
    );
  }

  clear(): void { this.branding.set(null); }
}
