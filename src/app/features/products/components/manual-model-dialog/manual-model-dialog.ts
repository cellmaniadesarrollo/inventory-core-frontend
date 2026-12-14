import { Component, computed, inject, signal } from '@angular/core';
import { CreateManualModelResponse, MODEL_CATEGORIES, ModelCategory, SpecGroupInput } from '../../types/manual-catalog.types';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ManualCatalogService } from '../../services/manual-catalog.service';
import { FormArray, FormControl, FormGroup, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
export interface ManualModelDialogData {
  brandId: number;
  brandName: string;
}
export type ManualModelResult = CreateManualModelResponse & { name: string };

const LAPTOP_TEMPLATE: { category: string; keys: string[] }[] = [
  { category: 'Procesador', keys: ['Modelo'] },
  { category: 'Memoria', keys: ['RAM', 'Tipo de RAM'] },
  { category: 'Almacenamiento', keys: ['Capacidad', 'Tipo'] },
  { category: 'Pantalla', keys: ['Tamaño', 'Resolución', 'Tipo de panel'] },
  { category: 'Gráficos', keys: ['GPU'] },
  { category: 'Sistema', keys: ['Sistema operativo'] },
  { category: 'Batería', keys: ['Capacidad'] },
  { category: 'Conectividad', keys: ['WiFi', 'Bluetooth', 'Puertos'] },
];

@Component({
  imports: [ReactiveFormsModule],
  selector: 'app-manual-model-dialog',
  styleUrl: './manual-model-dialog.css',
  templateUrl: './manual-model-dialog.html',
})
export class ManualModelDialog {
  private readonly ref = inject(DialogRef<ManualModelResult>);
  private readonly service = inject(ManualCatalogService);
  private readonly fb = inject(NonNullableFormBuilder);
  readonly data = inject<ManualModelDialogData>(DIALOG_DATA);

  readonly categories = MODEL_CATEGORIES;
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);

  // Códigos técnicos como chips
  readonly codes = signal<string[]>([]);
  readonly codeInput = new FormControl('', { nonNullable: true });

  readonly groups = new FormArray<FormGroup>([]);
  readonly form = this.fb.group({
    name: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(120)]],
    category: ['', Validators.required],
    description: ['', Validators.maxLength(1000)],
    imgUrl: [''],
    groups: this.groups,
  });

  private readonly category = toSignal(this.form.controls.category.valueChanges, { initialValue: '' });
  readonly showTemplate = computed(() => this.category() === 'laptop' && this.groups.length === 0);

  // ===== Códigos técnicos =====
  addCode() {
    const parts = this.codeInput.value.split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
    if (parts.length) {
      this.codes.update(l => [...new Set([...l, ...parts])].slice(0, 50));
    }
    this.codeInput.setValue('');
  }

  onCodeKey(e: KeyboardEvent) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      this.addCode();
    } else if (e.key === 'Backspace' && !this.codeInput.value && this.codes().length) {
      this.codes.update(l => l.slice(0, -1));
    }
  }

  removeCode(c: string) {
    this.codes.update(l => l.filter(x => x !== c));
  }

  // ===== Especificaciones =====
  itemsOf(gi: number): FormArray<FormGroup> {
    return this.groups.at(gi).get('items') as FormArray<FormGroup>;
  }

  private newItem(key = '') {
    return this.fb.group({ key: [key, Validators.maxLength(80)], value: ['', Validators.maxLength(500)] });
  }

  private newGroup(category = '', keys: string[] = ['']) {
    return this.fb.group({
      category: [category, Validators.maxLength(80)],
      items: new FormArray<FormGroup>(keys.map(k => this.newItem(k))),
    });
  }

  addGroup() { this.groups.push(this.newGroup()); }
  removeGroup(gi: number) { this.groups.removeAt(gi); }
  addItem(gi: number) { this.itemsOf(gi).push(this.newItem()); }
  removeItem(gi: number, ii: number) { this.itemsOf(gi).removeAt(ii); }

  applyTemplate() {
    this.groups.clear();
    for (const g of LAPTOP_TEMPLATE) this.groups.push(this.newGroup(g.category, g.keys));
  }

  // ===== Guardado =====
  submit() {
    this.addCode(); // por si quedó texto sin confirmar
    if (this.form.invalid || this.saving()) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();

    // Solo se envían items con valor y grupos que quedaron con items
    const groups: SpecGroupInput[] = (v.groups as { category: string; items: { key: string; value: string }[] }[])
      .map(g => ({
        category: g.category.trim(),
        items: g.items
          .map(i => ({ key: i.key.trim(), value: i.value.trim() }))
          .filter(i => i.key && i.value),
      }))
      .filter(g => g.category && g.items.length);

    const name = v.name.trim();
    this.saving.set(true);
    this.error.set(null);

    this.service.createModel({
      brandId: this.data.brandId,
      name,
      category: v.category as ModelCategory,
      description: v.description.trim() || undefined,
      imgUrl: v.imgUrl.trim() || undefined,
      technicalModels: this.codes().length ? this.codes() : undefined,
      groups: groups.length ? groups : undefined,
    }).subscribe({
      next: res => this.ref.close({ ...res, name }),
      error: err => {
        this.saving.set(false);
        const msg = err?.error?.message;
        this.error.set(
          err?.status === 0 ? 'No se pudo conectar con el servidor'
            : Array.isArray(msg) ? msg.join(', ') : (msg ?? 'No se pudo crear el modelo'),
        );
      },
    });
  }

  close() { this.ref.close(); }
}
