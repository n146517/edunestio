import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../environments/environment';
import { NotificationService } from './notification.service';

/** Downloads or opens server-made PDFs (receipts, salary slips, report cards, previews). */
@Injectable({ providedIn: 'root' })
export class DocumentService {
  private readonly http = inject(HttpClient);
  private readonly notify = inject(NotificationService);

  /** path is an API path such as /fees/payments/5/pdf. open=true shows it in a new tab instead of downloading. */
  pdf(path: string, fileName: string, open = false): void {
    this.http.get(`${environment.apiBaseUrl}${path}`, { responseType: 'blob' }).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
        if (open) { window.open(url, '_blank'); setTimeout(() => URL.revokeObjectURL(url), 60000); return; }
        const a = document.createElement('a');
        a.href = url; a.download = fileName; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      },
      error: () => this.notify.error('Could not create the PDF. Please try again.')
    });
  }
}
