import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { PrintItem, PrintJob, PrintJobsStore, PrintStatus } from '../../services/print-jobs.service';
const PRIORITY: PrintStatus[] = ['PRINTING', 'UNKNOWN', 'FAILED', 'PAUSED', 'PENDING', 'SENT', 'CANCELLED'];
const LABELS: Record<PrintStatus, string> = {
  PRINTING: 'Imprimiendo', UNKNOWN: 'Por verificar', FAILED: 'Fallida', PAUSED: 'En pausa',
  PENDING: 'Pendiente', SENT: 'Completada', CANCELLED: 'Cancelada',
};
const sum = (items: PrintItem[]) => items.reduce((s, i) => s + i.cant, 0);

function toView(job: PrintJob) {
  const groups = new Map<string, PrintItem[]>();
  for (const i of job.items) groups.set(i.lotId, [...(groups.get(i.lotId) ?? []), i]);
  const products = [...groups.values()].map(items => {
    const status = PRIORITY.find(s => items.some(i => i.status === s))!;
    return {
      lotId: items[0].lotId, name: items[0].name, status, text: LABELS[status],
      sent: sum(items.filter(i => i.status === 'SENT')), total: sum(items),
      error: items.find(i => i.error)?.error ?? null,
      doubtful: items.filter(i => i.status === 'UNKNOWN'),
    };
  });
  const live = job.items.filter(i => i.status !== 'CANCELLED');
  return {
    jobId: job.jobId, printer: job.printer, products,
    sent: sum(live.filter(i => i.status === 'SENT')), total: sum(live),
    canRetry: live.some(i => i.status === 'FAILED' || i.status === 'PAUSED'),
    done: live.every(i => i.status === 'SENT'),
  };
}
@Component({
  imports: [],
  selector: 'app-app-print-panel',
  styleUrl: './app-print-panel.css',
  templateUrl: './app-print-panel.html',
})
export class AppPrintPanel {
  readonly store = inject(PrintJobsStore);
  readonly open = signal(localStorage.getItem('printPanelOpen') !== 'false');
  private readonly hidden = signal<Set<string>>(new Set());

  readonly visible = computed(() => this.store.jobs()
    .filter(j => !this.hidden().has(j.jobId) && j.items.some(i => i.status !== 'CANCELLED'))
    .map(toView));

  readonly totals = computed(() => {
    const v = this.visible();
    return {
      sent: v.reduce((s, j) => s + j.sent, 0),
      total: v.reduce((s, j) => s + j.total, 0),
      problems: v.flatMap(j => j.products).filter(p => p.status === 'FAILED' || p.status === 'UNKNOWN').length,
    };
  });

  constructor() {
    this.store.poll$.pipe(takeUntilDestroyed()).subscribe();
  }

  toggle() {
    this.open.update(v => !v);
    localStorage.setItem('printPanelOpen', String(this.open()));
  }

  hide(jobId: string) { this.hidden.update(s => new Set(s).add(jobId)); }
}
