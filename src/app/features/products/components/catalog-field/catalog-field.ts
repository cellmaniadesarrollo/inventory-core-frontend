import { Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { SearchSelect } from '../../../../shared/components/search-select/search-select';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Dialog } from '@angular/cdk/dialog';
import { CatalogsService } from '../../services/catalogs.service';
import { CatalogKey } from '../../types/catalog.types';
import { CatalogItem } from '../../types/product.types';
import { CatalogCreateDialog } from '../catalog-create-dialog/catalog-create-dialog';
import { AuthService } from '../../../../core/services/auth.service';
import { ACCESS } from '../../../../core/constants/groups';
import { ConfirmService } from '../../../../shared/services/confirm.service';

@Component({
  imports: [ReactiveFormsModule, SearchSelect],
  selector: 'app-catalog-field',
  styleUrl: './catalog-field.css',
  templateUrl: './catalog-field.html',
})
export class CatalogField {
  private readonly dialog = inject(Dialog);
  private readonly service = inject(CatalogsService);
  private readonly auth = inject(AuthService);
  private readonly confirmService = inject(ConfirmService);

  readonly catalog = input.required<CatalogKey>();
  readonly label = input.required<string>();
  readonly items = input.required<CatalogItem[]>();
  readonly control = input.required<FormControl<string>>();
  readonly placeholder = input('Buscar...');
  readonly kinds = input<string[]>([]); // para el catálogo "types"
  readonly areas = input<string[]>([]); // para el catálogo "usages"

  // Copia local: se reinicia si el padre manda otra lista
  readonly list = linkedSignal(() => this.items());
  readonly error = signal<string | null>(null);

  // Solo COMPANY_ADMIN, ADMINS y CATALOG_MANAGER pueden crear o eliminar catálogos
  readonly canManageCatalog = computed(() => {
    const groups = this.auth.user()?.groups ?? [];
    return ACCESS.catalogs.some(g => groups.includes(g));
  });

  asItem(o: unknown): CatalogItem {
    return o as CatalogItem;
  }

  create() {
    if (!this.canManageCatalog()) return;

    this.error.set(null);
    const ref = this.dialog.open<CatalogItem>(CatalogCreateDialog, {
      data: { catalog: this.catalog(), kinds: this.kinds(), areas: this.areas() },
    });
    ref.closed.subscribe(item => {
      if (!item) return;
      this.list.update(l => [...l, item].sort((a, b) => a.name.localeCompare(b.name)));
      this.control().setValue(item.id); // queda seleccionado
    });
  }

  remove(item: CatalogItem, e: Event) {
    e.stopPropagation();
    if (!this.canManageCatalog()) return;

    this.confirmService
      .confirm({
        title: 'Eliminar elemento',
        message: `¿Eliminar "${item.name}"?`,
        detail: 'Esta acción no se puede deshacer. Si está en uso, no se podrá eliminar.',
        confirmLabel: 'Sí, eliminar',
        loadingLabel: 'Eliminando...',
        successLabel: 'Eliminado',
        action: () => this.service.remove(this.catalog(), item.id),
      })
      .subscribe(ok => {
        if (!ok) return;
        this.list.update(l => l.filter(x => x.id !== item.id));
        if (this.control().value === item.id) this.control().setValue('');
      });
  }
}