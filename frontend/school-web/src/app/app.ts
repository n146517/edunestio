import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { NotificationService } from './core/services/notification.service';
import { ConfirmHostComponent } from './shared/ui/confirm-host.component';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, ConfirmHostComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App {
  protected readonly notifications = inject(NotificationService);
}
