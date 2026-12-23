import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { ShopifyService } from '../../services/shopify.service';
import {
  ShopifyCredentialsData,
  ShopifyCredentialsDialogData,
  UpsertShopifyCredentialsRequest,
} from '../../types/shopify.types';

@Component({
  imports: [ReactiveFormsModule, DatePipe],
  selector: 'app-shopify-credentials-dialog',
  styleUrl: './shopify-credentials-dialog.css',
  templateUrl: './shopify-credentials-dialog.html',
})
export class ShopifyCredentialsDialog {
  private readonly dialogRef = inject<DialogRef<ShopifyCredentialsData | undefined>>(DialogRef);
  private readonly api = inject(ShopifyService);
  readonly data = inject<ShopifyCredentialsDialogData>(DIALOG_DATA);

  readonly current = signal<ShopifyCredentialsData | null>(this.data.credentials);
  readonly editing = signal(this.data.credentials === null);
  readonly saving = signal(false);
  readonly confirmToggle = signal(false);
  readonly error = signal<string | null>(null);
  readonly flash = signal<string | null>(null);
  private changed = false;

  readonly envLabel = this.data.environment === 'production' ? 'Producción' : 'Desarrollo';
  readonly isCreate = computed(() => this.current() === null);

  readonly form = new FormGroup({
    shopDomain: new FormControl('', { nonNullable: true }),
    apiVersion: new FormControl('', { nonNullable: true }),
    adminAccessToken: new FormControl('', { nonNullable: true }),
    webhookSecret: new FormControl('', { nonNullable: true }),
    storefrontToken: new FormControl('', { nonNullable: true }),
    manualGatewayNames: new FormControl('Bank Deposit', { nonNullable: true }),
    isActive: new FormControl(true, { nonNullable: true }),
  });

  constructor() {
    this.fillFromCurrent();
  }

  private fillFromCurrent() {
    const c = this.current();
    this.form.reset({
      shopDomain: c?.shopDomain ?? '',
      apiVersion: c?.apiVersion ?? '',
      adminAccessToken: '',
      webhookSecret: '',
      storefrontToken: '',
      manualGatewayNames: c?.manualGatewayNames?.length
        ? c.manualGatewayNames.join(', ')
        : 'Bank Deposit',
      isActive: c?.isActive ?? true,
    });
  }

  private parseGatewayNames(raw: string): string[] {
    return Array.from(
      new Set(
        raw
          .split(',')
          .map(name => name.trim())
          .filter(Boolean),
      ),
    );
  }

  startEdit() {
    this.fillFromCurrent();
    this.error.set(null);
    this.editing.set(true);
  }

  cancelEdit() {
    if (this.isCreate()) { this.close(); return; }
    this.error.set(null);
    this.editing.set(false);
  }

  private validate(): string | null {
    const v = this.form.getRawValue();
    if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(v.shopDomain.trim())) {
      return 'El dominio debe ser tipo mi-tienda.myshopify.com.';
    }
    if (!/^\d{4}-\d{2}$/.test(v.apiVersion.trim())) {
      return 'La versión de API debe ser tipo 2026-10.';
    }
    if (this.isCreate()) {
      if (!v.adminAccessToken.trim()) return 'El token de administrador es obligatorio al crear.';
      if (!v.webhookSecret.trim()) return 'El secreto de webhook es obligatorio al crear.';
    }
    return null;
  }

  save() {
    if (this.saving()) return;
    const msg = this.validate();
    if (msg) { this.error.set(msg); return; }

    const v = this.form.getRawValue();
    const body: UpsertShopifyCredentialsRequest = {
      environment: this.data.environment,
      shopDomain: v.shopDomain.trim(),
      apiVersion: v.apiVersion.trim(),
      manualGatewayNames: this.parseGatewayNames(v.manualGatewayNames),
      isActive: v.isActive,
    };
    // Secretos: solo se envían si se escribió algo (si no, el backend conserva los guardados)
    if (v.adminAccessToken.trim()) body.adminAccessToken = v.adminAccessToken.trim();
    if (v.webhookSecret.trim()) body.webhookSecret = v.webhookSecret.trim();
    if (v.storefrontToken.trim()) body.storefrontToken = v.storefrontToken.trim();

    this.saving.set(true);
    this.error.set(null);
    this.api.upsert(body).subscribe({
      next: res => {
        this.current.set(res);
        this.changed = true;
        this.editing.set(false);
        this.saving.set(false);
        this.showFlash('Credenciales guardadas.');
      },
      error: err => {
        this.error.set(this.errorMessage(err, 'No se pudieron guardar las credenciales.'));
        this.saving.set(false);
      },
    });
  }

  askToggle() { this.confirmToggle.set(true); }
  cancelToggle() { this.confirmToggle.set(false); }

  confirmActive() {
    const c = this.current();
    if (!c || this.saving()) return;
    this.saving.set(true);
    this.error.set(null);
    this.api.setActive(this.data.environment, !c.isActive).subscribe({
      next: res => {
        this.current.set(res);
        this.changed = true;
        this.confirmToggle.set(false);
        this.saving.set(false);
        this.showFlash(res.isActive ? 'Integración activada.' : 'Integración desactivada.');
      },
      error: err => {
        this.error.set(this.errorMessage(err, 'No se pudo cambiar el estado.'));
        this.confirmToggle.set(false);
        this.saving.set(false);
      },
    });
  }

  close() {
    if (this.saving()) return;
    this.dialogRef.close(this.changed ? (this.current() ?? undefined) : undefined);
  }

  private showFlash(text: string) {
    this.flash.set(text);
    setTimeout(() => this.flash.set(null), 4000);
  }

  private errorMessage(err: any, fallback: string) {
    const msg = err?.error?.message;
    return Array.isArray(msg) ? msg.join(', ') : (msg ?? fallback);
  }
}