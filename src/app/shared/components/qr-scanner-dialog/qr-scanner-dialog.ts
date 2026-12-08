// src/app/shared/components/qr-scanner-dialog/qr-scanner-dialog.ts
import { Component, ElementRef, OnDestroy, AfterViewInit, inject, signal, viewChild } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { BarcodeDetector as BarcodeDetectorPonyfill } from 'barcode-detector/ponyfill';
import { ScannedLabel, parseLabelQr } from '../../utils/qr-label';

@Component({
  selector: 'app-qr-scanner-dialog',
  templateUrl: './qr-scanner-dialog.html',
})
export class QrScannerDialog implements AfterViewInit, OnDestroy {
  private readonly ref = inject<DialogRef<ScannedLabel, QrScannerDialog>>(DialogRef);
  private readonly videoEl = viewChild.required<ElementRef<HTMLVideoElement>>('video');

  readonly error = signal<string | null>(null);
  readonly hint = signal<string | null>(null);

  private stream: MediaStream | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private busy = false;
  private destroyed = false;

  async ngAfterViewInit() {
    // La cámara solo funciona en HTTPS o en localhost.
    if (!navigator.mediaDevices?.getUserMedia) {
      this.error.set('La cámara requiere abrir el sistema con HTTPS.');
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
    } catch {
      this.error.set('No se pudo acceder a la cámara. Revisa los permisos.');
      return;
    }

    // Si cerraron el diálogo mientras se pedía permiso, apagar la cámara.
    if (this.destroyed) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    this.stream = stream;

    const video = this.videoEl().nativeElement;
    video.srcObject = stream;
    await video.play().catch(() => undefined);
    if (this.destroyed) return;

    // Usa el detector nativo si existe; si no, el de la librería.
    const Detector = (window as any).BarcodeDetector ?? BarcodeDetectorPonyfill;
    const detector = new Detector({ formats: ['qr_code'] });

    this.timer = setInterval(async () => {
      if (this.busy || video.readyState < 2) return;
      this.busy = true;
      try {
        const codes = await detector.detect(video);
        if (this.destroyed) return;
        this.error.set(null);
        for (const c of codes) {
          const parsed = parseLabelQr(String(c.rawValue ?? ''));
          if (parsed) {
            if (this.timer) clearInterval(this.timer);
            this.ref.close(parsed);
            return;
          }
          this.hint.set('QR leído, pero no es una etiqueta válida (faltan S o BT).');
        }
      } catch (e) {
        console.error(e);
        this.error.set('No se pudo iniciar el lector de QR. Revisa tu conexión.');
      } finally {
        this.busy = false;
      }
    }, 250);
  }

  close() {
    this.ref.close();
  }

  ngOnDestroy() {
    this.destroyed = true;
    if (this.timer) clearInterval(this.timer);
    this.stream?.getTracks().forEach((t) => t.stop());
  }
}