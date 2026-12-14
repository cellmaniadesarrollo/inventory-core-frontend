import { Component, inject, signal } from '@angular/core';
import { CreateManualBrandResponse } from '../../types/manual-catalog.types';
import { DialogRef } from '@angular/cdk/dialog';
import { ManualCatalogService } from '../../services/manual-catalog.service';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';

@Component({
  imports: [ReactiveFormsModule],
  selector: 'app-manual-brand-dialog',
  styleUrl: './manual-brand-dialog.css',
  templateUrl: './manual-brand-dialog.html',
})
export class ManualBrandDialog {
  private readonly ref = inject(DialogRef<CreateManualBrandResponse>);
  private readonly service = inject(ManualCatalogService);

  readonly name = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.minLength(2), Validators.maxLength(120)],
  });
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);

  submit() {
    if (this.name.invalid || this.saving()) {
      this.name.markAsTouched();
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    this.service.createBrand({ name: this.name.value.trim() }).subscribe({
      next: res => this.ref.close(res),
      error: err => {
        this.saving.set(false);
        const msg = err?.error?.message;
        this.error.set(
          err?.status === 0 ? 'No se pudo conectar con el servidor'
            : Array.isArray(msg) ? msg.join(', ') : (msg ?? 'No se pudo crear la marca'),
        );
      },
    });
  }

  close() { this.ref.close(); }
}
