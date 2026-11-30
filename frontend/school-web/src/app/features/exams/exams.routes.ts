import { Routes } from '@angular/router';
import { permissionGuard } from '../../core/auth/auth.guard';

export const examsRoutes: Routes = [
  {
    path: 'exams',
    canActivate: [permissionGuard('exam.view')],
    loadComponent: () => import('./exams.component').then((m) => m.ExamsComponent)
  },
  {
    path: 'exams/new',
    canActivate: [permissionGuard('exam.manage')],
    loadComponent: () => import('./exam-wizard.component').then((m) => m.ExamWizardComponent)
  },
  {
    path: 'exams/marks',
    canActivate: [permissionGuard('exam.marks')],
    loadComponent: () => import('./marks-entry.component').then((m) => m.MarksEntryComponent)
  },
  {
    path: 'exams/results',
    canActivate: [permissionGuard('exam.view')],
    loadComponent: () => import('./results.component').then((m) => m.ResultsComponent)
  },
  {
    path: 'exams/report-cards',
    canActivate: [permissionGuard('exam.reportcard')],
    loadComponent: () => import('./report-cards.component').then((m) => m.ReportCardsComponent)
  },
  {
    path: 'exams/:examId/report-card/:studentId',
    canActivate: [permissionGuard('exam.reportcard')],
    loadComponent: () => import('./report-card-view.component').then((m) => m.ReportCardViewComponent)
  },
  {
    path: 'exams/:id/edit',
    canActivate: [permissionGuard('exam.manage')],
    loadComponent: () => import('./exam-wizard.component').then((m) => m.ExamWizardComponent)
  },
  {
    path: 'exams/:id',
    canActivate: [permissionGuard('exam.view')],
    loadComponent: () => import('./exam-wizard.component').then((m) => m.ExamWizardComponent)
  }
];
