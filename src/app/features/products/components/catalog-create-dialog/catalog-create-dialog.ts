import { Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { CatalogKey } from '../../types/catalog.types';
import { CatalogItem } from '../../types/product.types';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { CatalogsService } from '../../services/catalogs.service';

interface Field {
  key: string;
  label: string;
  type: 'text' | 'color' | 'select';
  required: boolean;
  upper?: boolean;
  max?: number;
  pattern?: RegExp;
}

const FIELDS: Record<CatalogKey, Field[]> = {
  types: [
    { key: 'kind', label: 'Clase', type: 'select', required: true },
    { key: 'code', label: 'Código (ej. BAT)', type: 'text', required: true, upper: true, max: 10, pattern: /^[A-Z0-9]{2,10}$/ },
    { key: 'name', label: 'Nombre', type: 'text', required: true, max: 100 },
  ],
  colors: [
    { key: 'name', label: 'Nombre', type: 'text', required: true, max: 100 },
    { key: 'hex', label: 'Color', type: 'color', required: false },
  ],
  qualities: [
    { key: 'code', label: 'Código (ej. OEM)', type: 'text', required: true, upper: true, max: 30, pattern: /^[A-Z0-9_]{2,30}$/ },
    { key: 'name', label: 'Nombre', type: 'text', required: true, max: 100 },
  ],
  names: [{ key: 'name', label: 'Nombre', type: 'text', required: true, max: 255 }],
  usages: [
    { key: 'code', label: 'Código (ej. SELLABLE)', type: 'text', required: true, upper: true, max: 50, pattern: /^[A-Z0-9_]{2,50}$/ },
    { key: 'name', label: 'Nombre', type: 'text', required: true, max: 100 },
    { key: 'area', label: 'Área', type: 'select', required: true },
  ],
  specs: [
    { key: 'code', label: 'Código (ej. RAM)', type: 'text', required: true, upper: true, max: 30, pattern: /^[A-Z0-9_]{2,30}$/ },
    { key: 'name', label: 'Nombre (ej. Memoria RAM)', type: 'text', required: true, max: 100 },
    { key: 'unit', label: 'Unidad (ej. GB, opcional)', type: 'text', required: false, max: 20 },
  ],
};

const TITLES: Record<CatalogKey, string> = {
  types: 'Nuevo tipo', colors: 'Nuevo color', qualities: 'Nueva calidad',
  names: 'Nuevo nombre', usages: 'Nuevo uso',
  specs: 'Nueva especificación',
};

export interface CatalogCreateData {
  catalog: CatalogKey;
  kinds: string[];
  areas: string[];
}

@Component({
  imports: [ReactiveFormsModule],
  selector: 'app-catalog-create-dialog',
  styleUrl: './catalog-create-dialog.css',
  templateUrl: './catalog-create-dialog.html',
})
export class CatalogCreateDialog {
  private readonly dialogRef = inject(DialogRef<CatalogItem>);
  private readonly service = inject(CatalogsService);
  readonly data = inject<CatalogCreateData>(DIALOG_DATA);

  readonly fields = FIELDS[this.data.catalog];
  readonly title = TITLES[this.data.catalog];
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);

  readonly form = new FormGroup(
    Object.fromEntries(
      this.fields.map(f => {
        const validators = [
          ...(f.required ? [Validators.required] : []),
          ...(f.max ? [Validators.maxLength(f.max)] : []),
          ...(f.pattern ? [Validators.pattern(f.pattern)] : []),
        ];
        return [f.key, new FormControl('', { nonNullable: true, validators })];
      }),
    ),
  );

  optionsFor(key: string): string[] {
    return key === 'kind' ? this.data.kinds : this.data.areas;
  }

  submit() {
    if (this.form.invalid || this.saving()) {
      this.form.markAllAsTouched();
      return;
    }
    const body: Record<string, unknown> = {};
    for (const f of this.fields) {
      let v = this.form.controls[f.key].value.trim();
      if (f.upper) v = v.toUpperCase();
      if (v !== '') body[f.key] = v; // el hex vacío no se envía
    }

    this.saving.set(true);
    this.error.set(null);
    this.service.create(this.data.catalog, body).subscribe({
      next: item => this.dialogRef.close(item),
      error: err => {
        this.saving.set(false);
        const msg = err?.error?.message;
        this.error.set(
          err?.status === 0 ? 'No se pudo conectar con el servidor'
            : Array.isArray(msg) ? msg.join(', ') : (msg ?? 'No se pudo crear'),
        );
      },
    });
  }

  close() { this.dialogRef.close(); }
}

