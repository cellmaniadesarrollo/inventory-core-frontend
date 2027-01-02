import { Dialog } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { Component, DestroyRef, HostListener, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, catchError, forkJoin, of, switchMap, timer } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { SpareReturnItem, StockVouchersService } from '../../../features/stock-vouchers/services/stock-vouchers.service';
import { StockVoucherReason, VoucherListItem } from '../../../features/stock-vouchers/types/stock-voucher.types';
import { StockVoucherReviewDialog } from '../../../features/stock-vouchers/components/stock-voucher-review-dialog/stock-voucher-review-dialog';

const POLL_MS = 30_000;
const SHOWN_KEY = 'review-modal-shown';

// Solo estos roles ven la campanita y reciben las notificaciones
const BELL_GROUPS = ['COMPANY_ADMIN', 'ADMINS', 'CONTADOR'] as const;

type ReturnAction = { id: string; type: 'approve' | 'reject' };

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
  readonly returns = signal<SpareReturnItem[]>([]);
  readonly items = signal<VoucherListItem[]>([]);
  readonly newAlert = signal(false);
  readonly alertText = signal('');
  readonly open = signal(false);
  readonly loading = signal(false);

  // Aprobar / rechazar retorno
  readonly returnReasons = signal<StockVoucherReason[]>([]);
  readonly action = signal<ReturnAction | null>(null);
  readonly reasonId = signal('');
  readonly note = signal('');
  readonly saving = signal(false);
  readonly actionError = signal('');

  // Salidas que todavía no se aceptan
  readonly unreviewedIds = computed(() => new Set(this.items().map((v) => v.id)));

  readonly total = computed(
    () => this.pending() + this.autoItems().length + this.returns().length,
  );

  readonly canConfirm = computed(() => {
    const a = this.action();
    if (!a || this.saving()) return false;
    return a.type === 'approve' ? !!this.reasonId() : this.note().trim().length >= 3;
  });

  readonly canReview = computed(() => this.auth.hasAnyGroup(BELL_GROUPS));

  constructor() {
    if (!this.canReview()) return;

    let first = true;
    timer(0, POLL_MS)
      .pipe(
        switchMap(() =>
          forkJoin({
            list: this.vouchers.pendingReviewList().pipe(catchError(() => of(null))),
            auto: this.vouchers.autoAcceptedList().pipe(catchError(() => of(null))),
            ret: this.vouchers.pendingReturns().pipe(catchError(() => of(null))),
          }),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ list, auto, ret }) => {
        if (!list || !auto) return; // si una falla, se salta este ciclo

        const n = list.meta.total;
        const newReturn = !!ret && ret.items.some((r) => !this.returns().some((x) => x.id === r.id));
        const newVoucher = n > this.pending();
        const newAuto = auto.items.length > this.autoItems().length;

        this.pending.set(n);
        this.items.set(list.items);
        this.autoItems.set(auto.items);
        if (ret) this.returns.set(ret.items); // si falla, se conservan los anteriores

        if (first) {
          // Primera carga de la sesión: abre el modal si hay algo por atender
          if (this.total() > 0 && !this.alreadyShown()) {
            this.markShown();
            this.openModal();
          }
        } else if (newReturn) {
          this.showAlert('Quitaron un repuesto de una orden: confirma el retorno');
        } else if (newVoucher) {
          this.showAlert('Nueva solicitud de repuesto por revisar');
        } else if (newAuto) {
          this.showAlert('Una solicitud fue autoaceptada: la orden fue entregada');
        }

        first = false;
      });
  }

  openModal() {
    this.open.set(true);
    this.loadList();
    this.loadReasons();
  }

  close() {
    this.open.set(false);
    this.cancelAction();
  }

  @HostListener('document:keydown.escape')
  onEscape() { if (this.open()) this.close(); }

  private loadList() {
    this.loading.set(true);
    forkJoin({
      list: this.vouchers.pendingReviewList().pipe(catchError(() => of(null))),
      ret: this.vouchers.pendingReturns().pipe(catchError(() => of(null))),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({ list, ret }) => {
        if (list) {
          this.items.set(list.items);
          this.pending.set(list.meta.total);
        }
        if (ret) this.returns.set(ret.items);
        this.loading.set(false);
      });
  }

  private loadReasons() {
    if (this.returnReasons().length) return;
    this.vouchers
      .getNewData()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.returnReasons.set(data.reasons.filter((r) => r.direction === 'IN'));
          if (this.action()?.type === 'approve' && !this.reasonId()) {
            this.reasonId.set(this.defaultReasonId());
          }
        },
        error: () => this.actionError.set('No se pudieron cargar los motivos de retorno'),
      });
  }

  private defaultReasonId(): string {
    const reasons = this.returnReasons();
    return (reasons.find((r) => r.code === 'NO_REQUERIDO') ?? reasons[0])?.id ?? '';
  }

  startAction(id: string, type: ReturnAction['type']) {
    this.action.set({ id, type });
    this.note.set('');
    this.actionError.set('');
    this.reasonId.set(type === 'approve' ? this.defaultReasonId() : '');
    if (type === 'approve') this.loadReasons();
  }

  cancelAction() {
    this.action.set(null);
    this.actionError.set('');
  }

  confirmAction() {
    const a = this.action();
    if (!a || !this.canConfirm()) return;

    const note = this.note().trim();
    const request$: Observable<unknown> =
      a.type === 'approve'
        ? this.vouchers.approveReturn(a.id, { reasonId: this.reasonId(), note: note || undefined })
        : this.vouchers.rejectReturn(a.id, note);

    this.saving.set(true);
    this.actionError.set('');
    request$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.saving.set(false);
        this.action.set(null);
        this.returns.update((list) => list.filter((r) => r.id !== a.id));
        this.showAlert(a.type === 'approve' ? 'Retorno aprobado' : 'Retorno rechazado');
        this.loadList();
      },
      error: (e) => {
        this.saving.set(false);
        const msg = e.error?.message;
        this.actionError.set((Array.isArray(msg) ? msg[0] : msg) || 'No se pudo procesar el retorno');
      },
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