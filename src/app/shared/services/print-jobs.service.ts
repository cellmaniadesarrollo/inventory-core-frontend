import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { NEVER, Observable, Subject, catchError, defer, of, repeat, startWith, switchMap, tap, timer } from 'rxjs';
import { environment } from '../../../environments/environment';   // ajusta la ruta
import { PrinterType } from '../types/label.types';

export type PrintStatus = 'PENDING' | 'PRINTING' | 'SENT' | 'FAILED' | 'UNKNOWN' | 'PAUSED' | 'CANCELLED';
export interface PrintItem { id: string; lotId: string; name: string; cant: number; status: PrintStatus; error: string | null; }
export interface PrintJob { jobId: string; receiptId: string | null; printer: PrinterType; items: PrintItem[]; }

@Injectable({ providedIn: 'root' })
export class PrintJobsStore {
    private readonly http = inject(HttpClient);
    private readonly base = `${environment.apiUrl}/print-jobs`;
    private readonly refresh$ = new Subject<void>();

    readonly jobs = signal<PrintJob[]>([]);
    private readonly working = computed(() =>
        this.jobs().some(j => j.items.some(i => i.status === 'PENDING' || i.status === 'PRINTING')));

    /** Consulta cada segundo mientras haya trabajo; sin trabajo, se detiene */
    readonly poll$ = this.refresh$.pipe(
        startWith(undefined),
        switchMap(() => {
            let failed = false;
            return defer(() => this.http.get<PrintJob[]>(`${this.base}/active`)).pipe(
                tap(list => {
                    failed = false;
                    this.jobs.set(list);
                }),
                catchError(() => {
                    failed = true;
                    return of(null);
                }),
                repeat({
                    delay: () => {
                        if (failed) return timer(5000);   // sin conexión: reintenta
                        return this.working() ? timer(1000) : NEVER;
                    },
                }),
            );
        }),
    );

    refresh() { this.refresh$.next(); }

    create(body: { printer: PrinterType; items: { lotId: string; cant: number }[] }) {
        return this.after(this.http.post(this.base, body));
    }
    retry(jobId: string) { this.run(`${jobId}/retry`); }
    cancel(jobId: string) { this.run(`${jobId}/cancel`); }
    reprint(itemId: string) { this.run(`items/${itemId}/reprint`); }
    confirm(itemId: string) { this.run(`items/${itemId}/confirm`); }

    private run(path: string) {
        this.after(this.http.post(`${this.base}/${path}`, {}))
            .subscribe({ error: () => this.refresh() });
    }
    private after<T>(req: Observable<T>) { return req.pipe(tap(() => this.refresh())); }
}