import { Component, inject, input, linkedSignal, signal } from '@angular/core';
import { SearchSelect } from '../../../../shared/components/search-select/search-select';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Dialog } from '@angular/cdk/dialog';
import { CatalogsService } from '../../services/catalogs.service';
import { CatalogKey } from '../../types/catalog.types';
import { CatalogItem } from '../../types/product.types';
import { CatalogCreateDialog } from '../catalog-create-dialog/catalog-create-dialog';

@Component({
  imports: [ReactiveFormsModule, SearchSelect],
  selector: 'app-catalog-field',
  styleUrl: './catalog-field.css',
  templateUrl: './catalog-field.html',
})
export class CatalogField {
  private readonly dialog = inject(Dialog);
  private readonly service = inject(CatalogsService);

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

  asItem(o: unknown): CatalogItem {
    return o as CatalogItem;
  }

  create() {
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
    if (!confirm(`¿Eliminar "${item.name}"?`)) return;
    this.error.set(null);
    this.service.remove(this.catalog(), item.id).subscribe({
      next: () => {
        this.list.update(l => l.filter(x => x.id !== item.id));
        if (this.control().value === item.id) this.control().setValue('');
      },
      error: err => this.error.set(err?.error?.message ?? 'No se pudo eliminar'),
    });
  }
}