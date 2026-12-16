// src/app/shared/components/qr-scanner-dialog/qr-scanner-dialog.ts
import { Component, ElementRef, OnDestroy, AfterViewInit, inject, signal, viewChild } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { BarcodeDetector as BarcodeDetectorPonyfill } from 'barcode-detector/ponyfill';
import { ScannedLabel, parseLabelQr } from '../../utils/qr-label';

const CAMERA_KEY = 'qr-scanner-camera';

@Component({
  selector: 'app-qr-scanner-dialog',
  templateUrl: './qr-scanner-dialog.html',
})
export class QrScannerDialog implements AfterViewInit, OnDestroy {
  private readonly ref = inject<DialogRef<ScannedLabel, QrScannerDialog>>(DialogRef);
  private readonly videoEl = viewChild.required<ElementRef<HTMLVideoElement>>('video');

  readonly error = signal<string | null>(null);
  readonly hint = signal<string | null>(null);
  readonly cameras = signal<MediaDeviceInfo[]>([]);
  readonly selectedId = signal('');

  private stream: MediaStream | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private busy = false;
  private destroyed = false;
  /** Identifica la última solicitud de cámara, para descartar las anteriores. */
  private request = 0;

  private readonly onDeviceChange = () => void this.loadCameras();

  async ngAfterViewInit() {
    // La cámara solo funciona en HTTPS o en localhost.
    if (!navigator.mediaDevices?.getUserMedia) {
      this.error.set('La cámara requiere abrir el sistema con HTTPS.');
      return;
    }
    navigator.mediaDevices.addEventListener('devicechange', this.onDeviceChange);

    this.startScanning();
    await this.startCamera(this.readSavedCamera());
  }

  async selectCamera(deviceId: string) {
    this.selectedId.set(deviceId);
    this.hint.set(null);
    if (await this.startCamera(deviceId)) this.saveCamera(deviceId);
  }

  close() {
    this.ref.close();
  }

  ngOnDestroy() {
    this.destroyed = true;
    navigator.mediaDevices?.removeEventListener('devicechange', this.onDeviceChange);
    if (this.timer) clearInterval(this.timer);
    this.stopCamera();
  }

  private async startCamera(deviceId?: string): Promise<boolean> {
    const request = ++this.request;
    // En varios celulares hay que apagar una cámara antes de abrir otra.
    this.stopCamera();
    this.error.set(null);

    let stream: MediaStream;
    try {
      stream = await this.openStream(deviceId);
    } catch {
      if (request === this.request && !this.destroyed) {
        this.error.set('No se pudo acceder a la cámara. Revisa los permisos o elige otra.');
      }
      return false;
    }

    // Se cerró el diálogo o se eligió otra cámara mientras se abría esta.
    if (this.destroyed || request !== this.request) {
      stream.getTracks().forEach((t) => t.stop());
      return false;
    }
    this.stream = stream;

    const video = this.videoEl().nativeElement;
    video.srcObject = stream;
    await video.play().catch(() => undefined);

    // Los nombres de las cámaras solo aparecen después de dar el permiso.
    await this.loadCameras();
    return true;
  }

  private async openStream(deviceId?: string): Promise<MediaStream> {
    const fallback: MediaStreamConstraints = {
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    };
    if (!deviceId) return navigator.mediaDevices.getUserMedia(fallback);

    try {
      return await navigator.mediaDevices.getUserMedia({
        video: { deviceId: { exact: deviceId } },
        audio: false,
      });
    } catch {
      // La cámara guardada ya no existe o está ocupada: usar la trasera.
      return navigator.mediaDevices.getUserMedia(fallback);
    }
  }

  private async loadCameras() {
    const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    if (this.destroyed) return;

    this.cameras.set(devices.filter((d) => d.kind === 'videoinput' && d.deviceId));

    // Marcar en la lista la cámara que realmente está encendida.
    const activeId = this.stream?.getVideoTracks()[0]?.getSettings().deviceId;
    if (activeId) this.selectedId.set(activeId);
  }

  private startScanning() {
    const video = this.videoEl().nativeElement;

    // Usa el detector nativo si existe; si no, el de la librería.
    const Detector = (window as any).BarcodeDetector ?? BarcodeDetectorPonyfill;
    const detector = new Detector({ formats: ['qr_code'] });

    this.timer = setInterval(async () => {
      if (this.busy || !this.stream || video.readyState < 2) return;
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

  private stopCamera() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  private readSavedCamera(): string | undefined {
    try {
      return localStorage.getItem(CAMERA_KEY) ?? undefined;
    } catch {
      return undefined;
    }
  }

  private saveCamera(deviceId: string) {
    try {
      localStorage.setItem(CAMERA_KEY, deviceId);
    } catch {
      // Sin almacenamiento disponible: simplemente no se recuerda.
    }
  }
}