import { Dialog } from '@angular/cdk/dialog';
import { Component, DestroyRef, computed, inject, input, model, signal } from '@angular/core';
import { DomSanitizer, SafeUrl } from '@angular/platform-browser';
import * as pdfjsLib from 'pdfjs-dist';
import { CameraDialog } from '../camera-dialog/camera-dialog';
import { PdfPreviewDialog, PreviewDialogData } from '../pdf-preview-dialog/pdf-preview-dialog';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

interface PreviewItem {
  file: File;
  url: string;
  safeUrl: SafeUrl;
  isPdf: boolean;
  thumbnailUrl?: string;
}

/**
 * Subida de archivos/imágenes reutilizable: arrastrar y soltar, selector de archivos y cámara.
 *
 * Uso:
 *   readonly images = signal<File[]>([]);
 *   <app-image-upload [(files)]="images" [max]="5" accept="image/jpeg,image/png,image/webp,application/pdf" />
 *
 * `files` es de salida: el componente publica la lista de File; el padre la envía por FormData.
 */
@Component({
  selector: 'app-image-upload',
  imports: [],
  templateUrl: './image-upload.html',
  styleUrl: './image-upload.css',
})
export class ImageUpload {
  private readonly dialog = inject(Dialog);
  private readonly sanitizer = inject(DomSanitizer);

  readonly files = model<File[]>([]);

  readonly multiple = input(true);
  readonly max = input(5);
  readonly maxSizeMb = input(5);
  readonly accept = input('image/jpeg,image/png,image/webp');
  readonly camera = input(true);
  readonly label = input('Arrastra las imágenes aquí');

  readonly items = signal<PreviewItem[]>([]);
  readonly dragging = signal(false);
  readonly error = signal<string | null>(null);
  private dragDepth = 0;

  readonly limit = computed(() => (this.multiple() ? this.max() : 1));
  readonly canAddMore = computed(() => !this.multiple() || this.items().length < this.max());
  readonly cameraAvailable = computed(
    () => this.camera() && typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia,
  );

  readonly typesLabel = computed(() =>
    this.accept()
      .split(',')
      .map(t => t.trim())
      .filter(Boolean)
      .map(mime => {
        if (mime === 'application/pdf') return 'PDF';
        const sub = mime.split('/')[1] ?? mime;
        return sub.toUpperCase();
      })
      .join(', '),
  );

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.items().forEach(i => URL.revokeObjectURL(i.url));
    });
  }

  // ===== Selector de archivos =====
  onFileInput(e: Event) {
    const input = e.target as HTMLInputElement;
    this.addFiles(Array.from(input.files ?? []));
    input.value = ''; // permite volver a elegir el mismo archivo
  }

  // ===== Drag & drop =====
  onDragEnter(e: DragEvent) {
    e.preventDefault();
    this.dragDepth++;
    this.dragging.set(true);
  }

  onDragOver(e: DragEvent) {
    e.preventDefault(); // necesario para permitir el drop
  }

  onDragLeave() {
    this.dragDepth = Math.max(0, this.dragDepth - 1);
    if (this.dragDepth === 0) this.dragging.set(false);
  }

  onDrop(e: DragEvent) {
    e.preventDefault();
    this.dragDepth = 0;
    this.dragging.set(false);
    this.addFiles(Array.from(e.dataTransfer?.files ?? []));
  }

  // ===== Cámara =====
  openCamera() {
    if (!this.canAddMore()) return;
    const ref = this.dialog.open<File>(CameraDialog, {
      width: '40rem',
      maxWidth: '95vw',
      autoFocus: 'dialog',
    });
    ref.closed.subscribe(file => {
      if (file) this.addFiles([file]);
    });
  }

  // ===== Lista =====
  remove(item: PreviewItem) {
    URL.revokeObjectURL(item.url);
    this.items.update(list => list.filter(i => i !== item));
    this.files.set(this.items().map(i => i.file));
    this.error.set(null);
  }

  size(file: File): string {
    return file.size >= 1024 * 1024
      ? `${(file.size / 1024 / 1024).toFixed(1)} MB`
      : `${Math.max(1, Math.round(file.size / 1024))} KB`;
  }

  private addFiles(incoming: File[]) {
    this.error.set(null);
    const allowed = this.accept()
      .split(',')
      .map(t => t.trim())
      .filter(Boolean);
    const maxBytes = this.maxSizeMb() * 1024 * 1024;
    const keep = this.multiple() ? this.items() : [];
    const added: PreviewItem[] = [];
    const errors: string[] = [];

    for (const file of incoming) {
      if (!allowed.includes(file.type)) {
        errors.push(`"${file.name}": formato no permitido`);
        continue;
      }
      if (file.size > maxBytes) {
        errors.push(`"${file.name}" supera ${this.maxSizeMb()} MB`);
        continue;
      }
      if (keep.length + added.length >= this.limit()) {
        errors.push(`Máximo ${this.limit()} archivo${this.limit() === 1 ? '' : 's'}`);
        break;
      }

      const url = URL.createObjectURL(file);
      const isPdf = file.type === 'application/pdf';

      added.push({
        file,
        url,
        safeUrl: this.sanitizer.bypassSecurityTrustUrl(url),
        isPdf,
      });

      if (isPdf) {
        void this.renderPdfThumbnail(file, url);
      }
    }

    if (added.length) {
      if (!this.multiple()) this.items().forEach(i => URL.revokeObjectURL(i.url));
      this.items.set([...keep, ...added]);
      this.files.set(this.items().map(i => i.file));
    }
    if (errors.length) this.error.set(errors.join(' · '));
  }

  private async renderPdfThumbnail(file: File, objectUrl: string): Promise<void> {
    if (typeof document === 'undefined') return;

    try {
      const buffer = await file.arrayBuffer();
      const doc = await pdfjsLib.getDocument({ data: buffer }).promise;
      const page = await doc.getPage(1);

      const desiredWidth = 300;
      const baseViewport = page.getViewport({ scale: 1 });
      const scale = desiredWidth / baseViewport.width;
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        doc.cleanup();
        await doc.loadingTask?.destroy();
        return;
      }

      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      const thumbnailUrl = canvas.toDataURL('image/jpeg', 0.8);

      this.items.update(list =>
        list.map(i => (i.url === objectUrl ? { ...i, thumbnailUrl } : i)),
      );

      canvas.width = 0;
      canvas.height = 0;
      doc.cleanup();
      await doc.loadingTask?.destroy();
    } catch {
      // Mantiene el ícono PDF si el documento está protegido, dañado o falla el render
    }
  }
  preview(item: PreviewItem) {
    this.dialog.open<void, PreviewDialogData>(PdfPreviewDialog, {
      maxWidth: '95vw',
      maxHeight: '92vh',
      autoFocus: 'dialog',
      panelClass: ['flex', 'items-center', 'justify-center'],
      data: {
        name: item.file.name,
        url: item.url,
        safeUrl: item.safeUrl,
        isPdf: item.isPdf,
        file: item.file,
      },
    });
  }
}