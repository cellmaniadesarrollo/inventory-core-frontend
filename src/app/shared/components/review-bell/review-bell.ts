import { Dialog } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { Component, DestroyRef, HostListener, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, forkJoin, of, switchMap, timer } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { StockVouchersService } from '../../../features/stock-vouchers/services/stock-vouchers.service';
import { VoucherListItem } from '../../../features/stock-vouchers/types/stock-voucher.types';
import { StockVoucherReviewDialog } from '../../../features/stock-vouchers/components/stock-voucher-review-dialog/stock-voucher-review-dialog';

const POLL_MS = 30_000;
const SHOWN_KEY = 'review-modal-shown';

// Solo estos roles ven la campanita y reciben las notificaciones
const BELL_GROUPS = ['COMPANY_ADMIN', 'ADMINS', 'CONTADOR'] as const;

@Component({
  selector: 'app-review-bell',
  imports: [DatePipe],
  templateUrl: './review-bell.html',
})
export class ReviewBell {
  private readonly auth = inject(AuthService);
  private readonly vouchers = inject(StockVouchersService);
  private readonly dialog = inject(Dialog);
  private readonly destroyRef = inject(DestroyRef);

  readonly pending = signal(0);
  readonly autoItems = signal<VoucherListItem[]>([]);
  readonly total = computed(() => this.pending() + this.autoItems().length);
  readonly newAlert = signal(false);
  readonly alertText = signal('');
  readonly open = signal(false);
  readonly loading = signal(false);
  readonly items = signal<VoucherListItem[]>([]);

  // Antes: this.auth.hasAnyGroup(ACCESS.movements)
  readonly canReview = computed(() => this.auth.hasAnyGroup(BELL_GROUPS));

  constructor() {
    if (!this.canReview()) return;

    let first = true;
    timer(0, POLL_MS)
      .pipe(
        switchMap(() =>
          forkJoin({
            n: this.vouchers.pendingReviewCount().pipe(catchError(() => of(null))),
            auto: this.vouchers.autoAcceptedList().pipe(catchError(() => of(null))),
          }),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ n, auto }) => {
        if (n === null || auto === null) return; // si una falla, se salta este ciclo

        const autoCount = auto.items.length;

        if (first) {
          // Primera carga de la sesión: abre el modal si hay algo por atender
          if (n + autoCount > 0 && !this.alreadyShown()) {
            this.markShown();
            this.openModal();
          }
        } else if (n > this.pending()) {
          this.showAlert('Nueva solicitud de repuesto por revisar');
        } else if (autoCount > this.autoItems().length) {
          this.showAlert('Una solicitud fue autoaceptada: la orden fue entregada');
        }

        first = false;
        this.pending.set(n);
        this.autoItems.set(auto.items);
        if (this.open()) this.loadList();
      });
  }

  openModal() {
    this.open.set(true);
    this.loadList();
  }

  close() { this.open.set(false); }

  @HostListener('document:keydown.escape')
  onEscape() { if (this.open()) this.close(); }

  private loadList() {
    this.loading.set(true);
    this.vouchers.pendingReviewList().subscribe({
      next: (r) => {
        this.items.set(r.items);
        this.pending.set(r.meta.total);
        this.loading.set(false);
      },
      error: () => { this.items.set([]); this.loading.set(false); },
    });
  }

  openDetail(id: string) {
    this.dialog
      .open<boolean>(StockVoucherReviewDialog, {
        data: { id },
        width: '40rem',
        maxWidth: '95vw',
        autoFocus: false,
      })
      .closed.subscribe((changed) => { if (changed) this.loadList(); });
  }

  /** El encargado ya vio las autoaceptadas: no vuelven a aparecer. */
  dismissAuto() {
    const ids = this.autoItems().map((v) => v.id);
    if (!ids.length) return;
    this.vouchers.markAutoSeen(ids).subscribe({
      next: () => this.autoItems.set([]),
    });
  }

  private showAlert(text: string) {
    this.alertText.set(text);
    this.newAlert.set(true);
    setTimeout(() => this.newAlert.set(false), 6000);
  }

  private alreadyShown(): boolean {
    try { return sessionStorage.getItem(SHOWN_KEY) === '1'; } catch { return false; }
  }
  private markShown() {
    try { sessionStorage.setItem(SHOWN_KEY, '1'); } catch { }
  }
}