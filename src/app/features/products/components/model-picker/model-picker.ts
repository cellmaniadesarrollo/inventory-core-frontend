import { Component, computed, DestroyRef, inject, input, linkedSignal, model, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Dialog } from '@angular/cdk/dialog';
import { ProductsService } from '../../services/products.service';
import { Brand, CompatModel, ProductModel } from '../../types/product.types';
import {
  catchError,
  combineLatest,
  debounceTime,
  distinctUntilChanged,
  filter,
  map,
  of,
  startWith,
  Subscription,
  switchMap,
  take,
  tap,
  timer,
} from 'rxjs';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { SearchSelect } from '../../../../shared/components/search-select/search-select';
import { AuthService } from '../../../../core/services/auth.service';
import { ACCESS } from '../../../../core/constants/groups';
import { CreateManualBrandResponse } from '../../types/manual-catalog.types';
import { ManualBrandDialog } from '../manual-brand-dialog/manual-brand-dialog';
import {
  ManualModelDialog,
  ManualModelDialogData,
  ManualModelResult,
} from '../manual-model-dialog/manual-model-dialog';

@Component({
  imports: [ReactiveFormsModule, SearchSelect],
  selector: 'app-model-picker',
  styleUrl: './model-picker.css',
  templateUrl: './model-picker.html',
})
export class ModelPicker {
  private readonly service = inject(ProductsService);
  private readonly dialog = inject(Dialog);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  readonly brands = input.required<Brand[]>();
  readonly single = input(false); // equipo completo: un solo modelo
  readonly selected = model<CompatModel[]>([]);

  // Copia local: permite mostrar una marca recién creada sin recargar new-data
  readonly brandList = linkedSignal(() => this.brands());

  readonly brandControl = new FormControl<string | number | null>(null);
  readonly brandId = signal<number | null>(null);
  readonly brandName = computed(() => this.brandList().find(b => b.id === this.brandId())?.name ?? '');
  readonly search = new FormControl('', { nonNullable: true });
  readonly results = signal<ProductModel[]>([]);
  readonly loading = signal(false);

  // Estado de sincronización del modelo recién creado (llega a inventario por Kafka)
  readonly syncNote = signal<{ text: string; pending: boolean } | null>(null);
  private pollSub?: Subscription;
  // Sirve para forzar la recarga de la lista tras crear un modelo
  private readonly reloadTick = signal(0);

  readonly canManageCatalog = computed(() => {
    const groups = this.auth.user()?.groups ?? [];
    return ACCESS.catalogs.some(g => groups.includes(g));
  });

  constructor() {
    this.brandControl.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(v => this.onBrand(v));

    combineLatest([
      toObservable(this.brandId),
      toObservable(this.reloadTick),
      this.search.valueChanges.pipe(startWith(''), debounceTime(300), distinctUntilChanged()),
    ])
      .pipe(
        tap(() => this.loading.set(true)),
        switchMap(([id, , q]) =>
          id === null
            ? of([] as ProductModel[])
            : this.service.getModels(id, q.trim() || undefined).pipe(catchError(() => of([] as ProductModel[]))),
        ),
        takeUntilDestroyed(),
      )
      .subscribe(list => {
        this.results.set(list);
        this.loading.set(false);
      });
  }

  onBrand(value: string | number | null) {
    this.pollSub?.unsubscribe();
    this.syncNote.set(null);
    this.search.setValue('', { emitEvent: false });
    this.brandId.set(value === null || value === '' ? null : Number(value));
  }

  // ===== Crear marca / modelo =====
  createBrand() {
    if (!this.canManageCatalog()) return;
    const ref = this.dialog.open<CreateManualBrandResponse>(ManualBrandDialog);
    ref.closed.subscribe(res => {
      if (!res) return;
      const b = res.brand;
      this.brandList.update(l =>
        (l.some(x => x.id === b.id) ? l : [...l, { id: b.id, name: b.name }])
          .sort((a, c) => a.name.localeCompare(c.name)),
      );
      this.brandControl.setValue(b.id); // dispara onBrand
    });
  }

  createModel() {
    const brandId = this.brandId();
    if (!this.canManageCatalog() || brandId === null) return;
    const ref = this.dialog.open<ManualModelResult>(ManualModelDialog, {
      data: { brandId, brandName: this.brandName() } satisfies ManualModelDialogData,
    });
    ref.closed.subscribe(res => {
      if (res) this.waitForModel(brandId, res.name);
    });
  }

  // Espera a que inventario reciba el modelo y lo selecciona
  private waitForModel(brandId: number, name: string) {
    this.pollSub?.unsubscribe();
    this.syncNote.set({ text: `Sincronizando «${name}» con inventario…`, pending: true });

    const norm = (s: string) =>
      s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const target = norm(name);
    let found = false;

    this.pollSub = timer(0, 2000).pipe(
      take(15), // ~30 s
      switchMap(() =>
        this.service.getModels(brandId, name).pipe(catchError(() => of([] as ProductModel[]))),
      ),
      map(list => list.find(m => norm(m.name) === target)),
      filter((m): m is ProductModel => !!m),
      take(1),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: m => {
        found = true;
        // Si el usuario cambió de marca mientras esperaba, no se toca la selección
        if (this.brandId() === brandId && !this.isSelected(m.id)) {
          this.toggle(m);
          this.reloadTick.update(n => n + 1);
        }
        this.syncNote.set(null);
      },
      complete: () => {
        if (!found) {
          this.syncNote.set({
            text: `«${name}» se creó, pero aún no llega a inventario. Búscalo en unos momentos.`,
            pending: false,
          });
        }
      },
    });
  }

  isSelected(id: number) {
    return this.selected().some(s => s.id === id);
  }

  toggle(m: ProductModel) {
    if (this.isSelected(m.id)) return this.remove(m.id);
    const item: CompatModel = { ...m, brandId: this.brandId()!, brandName: this.brandName() };
    this.selected.set(this.single() ? [item] : [...this.selected(), item]);
  }

  remove(id: number) {
    this.selected.set(this.selected().filter(s => s.id !== id));
  }
}