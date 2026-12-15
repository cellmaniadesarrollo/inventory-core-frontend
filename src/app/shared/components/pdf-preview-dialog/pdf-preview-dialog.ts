import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { SafeUrl } from '@angular/platform-browser';
import * as pdfjsLib from 'pdfjs-dist';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

export interface PreviewDialogData {
  name: string;
  url: string;
  safeUrl: SafeUrl;
  isPdf: boolean;
  file?: File;
}

@Component({
  imports: [],
  selector: 'app-pdf-preview-dialog',
  styleUrl: './pdf-preview-dialog.css',
  templateUrl: './pdf-preview-dialog.html',
})
export class PdfPreviewDialog {
  readonly dialogRef = inject(DialogRef);
  readonly data = inject<PreviewDialogData>(DIALOG_DATA);
  private readonly destroyRef = inject(DestroyRef);

  private readonly canvasRef = viewChild<ElementRef<HTMLCanvasElement>>('pdfCanvas');
  private readonly viewerRef = viewChild<ElementRef<HTMLDivElement>>('viewerContainer');

  readonly loading = signal(false);
  readonly rendering = signal(false);
  readonly error = signal<string | null>(null);

  readonly currentPage = signal(1);
  readonly totalPages = signal(0);
  readonly zoom = signal(1);

  readonly zoomPercent = computed(() => Math.round(this.zoom() * 100));
  readonly canPrev = computed(() => this.currentPage() > 1 && !this.rendering());
  readonly canNext = computed(
    () => this.totalPages() > 0 && this.currentPage() < this.totalPages() && !this.rendering(),
  );

  private pdfDoc: pdfjsLib.PDFDocumentProxy | null = null;
  private renderToken = 0;

  constructor() {
    this.destroyRef.onDestroy(() => {
      void this.cleanupPdf();
    });

    effect(() => {
      const page = this.currentPage();
      const scale = this.zoom();
      const canvas = this.canvasRef()?.nativeElement;

      if (this.pdfDoc && canvas && !this.error()) {
        void this.renderPage(page, scale, canvas);
      }
    });

    if (this.data.isPdf) {
      afterNextRender(() => {
        void this.loadPdf();
      });
    }
  }

  prevPage() {
    if (this.canPrev()) {
      this.currentPage.update(p => p - 1);
    }
  }

  nextPage() {
    if (this.canNext()) {
      this.currentPage.update(p => p + 1);
    }
  }

  zoomIn() {
    this.zoom.update(z => Math.min(2.5, Number((z + 0.2).toFixed(2))));
  }

  zoomOut() {
    this.zoom.update(z => Math.max(0.5, Number((z - 0.2).toFixed(2))));
  }

  resetZoom() {
    this.zoom.set(1);
  }

  private async loadPdf(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    this.totalPages.set(0);
    this.currentPage.set(1);

    try {
      await this.cleanupPdf();

      let sourceData: ArrayBuffer;
      if (this.data.file) {
        sourceData = await this.data.file.arrayBuffer();
      } else {
        const res = await fetch(this.data.url, { credentials: 'include' });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} al obtener el PDF`);
        }
        sourceData = await res.arrayBuffer();
      }

      const loadingTask = pdfjsLib.getDocument({ data: sourceData });
      this.pdfDoc = await loadingTask.promise;
      this.totalPages.set(this.pdfDoc.numPages);
      this.loading.set(false);

      await Promise.resolve();
      const canvas = this.canvasRef()?.nativeElement;
      if (canvas) {
        await this.renderPage(this.currentPage(), this.zoom(), canvas);
      }
    } catch (err) {
      console.error('Error renderizando PDF en modal:', err);
      this.loading.set(false);
      this.error.set('No se pudo renderizar el PDF dentro del modal.');
    }
  }

  private async renderPage(
    pageNumber: number,
    zoomMultiplier: number,
    canvas: HTMLCanvasElement,
  ): Promise<void> {
    if (!this.pdfDoc) return;

    const token = ++this.renderToken;
    this.rendering.set(true);

    try {
      const page = await this.pdfDoc.getPage(pageNumber);
      if (token !== this.renderToken) return;

      const containerWidth = this.viewerRef()?.nativeElement.clientWidth ?? 800;
      const baseWidth = Math.max(260, Math.min(containerWidth - 32, 820));
      const baseViewport = page.getViewport({ scale: 1 });
      const fitScale = baseWidth / baseViewport.width;
      const viewport = page.getViewport({ scale: fitScale * zoomMultiplier });

      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    } catch {
      if (token === this.renderToken) {
        this.error.set('No se pudo renderizar la página del PDF.');
      }
    } finally {
      if (token === this.renderToken) {
        this.rendering.set(false);
      }
    }
  }

  private async cleanupPdf(): Promise<void> {
    if (!this.pdfDoc) return;
    this.pdfDoc.cleanup();
    await this.pdfDoc.loadingTask?.destroy();
    this.pdfDoc = null;
  }
}