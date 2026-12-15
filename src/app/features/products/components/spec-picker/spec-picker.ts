import { Component, computed, inject, input, linkedSignal, model, signal } from '@angular/core';
import { CatalogsService } from '../../services/catalogs.service';
import { Dialog } from '@angular/cdk/dialog';
import { SpecOption } from '../../types/product.types';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { CatalogCreateDialog } from '../catalog-create-dialog/catalog-create-dialog';
import { SearchSelect } from '../../../../shared/components/search-select/search-select';
import { AuthService } from '../../../../core/services/auth.service';
import { ACCESS } from '../../../../core/constants/groups';
import { ConfirmService } from '../../../../shared/services/confirm.service';

export interface SelectedSpec {
  specDefinitionId: string;
  name: string;
  unit: string | null;
  value: string | null;
}

@Component({
  imports: [ReactiveFormsModule, SearchSelect],
  selector: 'app-spec-picker',
  styleUrl: './spec-picker.css',
  templateUrl: './spec-picker.html',
})
export class SpecPicker {
  private readonly dialog = inject(Dialog);
  private readonly service = inject(CatalogsService);
  private readonly auth = inject(AuthService);
  private readonly confirmService = inject(ConfirmService);

  readonly catalog = input.required<SpecOption[]>();
  readonly selected = model<SelectedSpec[]>([]);

  // Copia local: se agregan y quitan sin recargar new-data
  readonly list = linkedSignal(() => this.catalog());
  readonly error = signal<string | null>(null);

  readonly specControl = new FormControl<string | number | null>(null);
  readonly valueControl = new FormControl('', { nonNullable: true });

  // Solo COMPANY_ADMIN, ADMINS y CATALOG_MANAGER pueden crear o eliminar catálogos
  readonly canManageCatalog = computed(() => {
    const groups = this.auth.user()?.groups ?? [];
    return ACCESS.catalogs.some(g => groups.includes(g));
  });

  /** Las ya agregadas no se ofrecen otra vez. */
  readonly available = computed(() => {
    const used = new Set(this.selected().map(s => s.specDefinitionId));
    return this.list().filter(s => !used.has(s.id));
  });

  readonly unitHint = computed(() => {
    const id = this.specControl.value;
    return this.list().find(s => s.id === id)?.unit ?? '';
  });

  // La plantilla de SearchSelect entrega SearchOption; aquí sabemos que es SpecOption
  asSpec(o: unknown): SpecOption { return o as SpecOption; }

  label(s: SelectedSpec): string {
    if (!s.value) return s.name;
    return `${s.name}: ${s.value}${s.unit ? ' ' + s.unit : ''}`;
  }

  add() {
    const spec = this.list().find(s => s.id === this.specControl.value);
    if (!spec) return;
    this.error.set(null);
    this.selected.update(list => [
      ...list,
      {
        specDefinitionId: spec.id,
        name: spec.name,
        unit: spec.unit ?? null,
        value: this.valueControl.value.trim() || null,
      },
    ]);
    this.specControl.setValue(null);
    this.valueControl.setValue('');
  }

  remove(id: string) {
    this.selected.update(list => list.filter(s => s.specDefinitionId !== id));
  }

  create() {
    if (!this.canManageCatalog()) return;

    this.error.set(null);
    const ref = this.dialog.open<SpecOption>(CatalogCreateDialog, {
      data: { catalog: 'specs', kinds: [], areas: [] },
    });
    ref.closed.subscribe(item => {
      if (!item) return;
      const created: SpecOption = { ...item, unit: item.unit ?? null };
      this.list.update(l => [...l, created].sort((a, b) => a.name.localeCompare(b.name)));
      this.specControl.setValue(created.id); // queda elegida; solo falta el valor
    });
  }

  removeFromCatalog(spec: SpecOption, e: Event) {
    e.stopPropagation();
    if (!this.canManageCatalog()) return;

    this.confirmService
      .confirm({
        title: 'Eliminar especificación',
        message: `¿Eliminar la especificación "${spec.name}"?`,
        detail: 'Esta acción no se puede deshacer. Si está en uso, no se podrá eliminar.',
        confirmLabel: 'Sí, eliminar',
        loadingLabel: 'Eliminando...',
        successLabel: 'Eliminada',
        action: () => this.service.remove('specs', spec.id),
      })
      .subscribe(ok => {
        if (!ok) return;
        this.list.update(l => l.filter(x => x.id !== spec.id));
        this.remove(spec.id);
        if (this.specControl.value === spec.id) this.specControl.setValue(null);
      });
  }
}