import {
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DomSanitizer, SafeUrl } from '@angular/platform-browser';
import * as pdfjsLib from 'pdfjs-dist';
import { InvoicesService } from '../../services/invoice.service';
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();
@Component({
  selector: 'app-pdf-preview-dialog',
  templateUrl: './pdf-preview-dialog.html',
  styleUrl: './pdf-preview-dialog.css',
  host: { '(document:keydown.escape)': 'closed.emit()' },
})
export class PdfPreviewDialog implements OnInit {
  readonly documentId = input.required<string>();
  readonly number = input.required<string>();
  readonly closed = output<void>();

  private readonly api = inject(InvoicesService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly destroyRef = inject(DestroyRef);

  private readonly canvasRef = viewChild<ElementRef<HTMLCanvasElement>>('pdfCanvas');
  private readonly viewerContainerRef = viewChild<ElementRef<HTMLDivElement>>('viewerContainer');

  readonly linkUrl = signal<SafeUrl | null>(null);
  readonly loading = signal(true);
  readonly rendering = signal(false);
  readonly error = signal(false);

  readonly currentPage = signal(1);
  readonly totalPages = signal(0);
  readonly zoom = signal(1); // 1 = 100%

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

    // Re-renderiza automáticamente cuando cambia la página, el zoom o el canvas ya está montado
    effect(() => {
      const page = this.currentPage();
      const scale = this.zoom();
      const canvasEl = this.canvasRef()?.nativeElement;

      if (this.pdfDoc && canvasEl && !this.error()) {
        void this.renderPage(page, scale, canvasEl);
      }
    });
  }

  ngOnInit() {
    this.loading.set(true);
    this.error.set(false);

    this.api
      .pdf(this.documentId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: async (blob) => {
          const objectUrl = URL.createObjectURL(blob);
          this.destroyRef.onDestroy(() => URL.revokeObjectURL(objectUrl));
          this.linkUrl.set(this.sanitizer.bypassSecurityTrustUrl(objectUrl));

          try {
            const buffer = await blob.arrayBuffer();
            await this.cleanupPdf();
            this.pdfDoc = await pdfjsLib.getDocument({ data: buffer }).promise;
            this.totalPages.set(this.pdfDoc.numPages);
            this.currentPage.set(1);
            this.loading.set(false);

            const canvasEl = this.canvasRef()?.nativeElement;
            if (canvasEl) {
              await this.renderPage(1, this.zoom(), canvasEl);
            }
          } catch {
            this.loading.set(false);
            this.error.set(true);
          }
        },
        error: () => {
          this.loading.set(false);
          this.error.set(true);
        },
      });
  }

  prevPage() {
    if (this.canPrev()) {
      this.currentPage.update((p) => p - 1);
    }
  }

  nextPage() {
    if (this.canNext()) {
      this.currentPage.update((p) => p + 1);
    }
  }

  zoomIn() {
    this.zoom.update((z) => Math.min(2.5, Number((z + 0.2).toFixed(2))));
  }

  zoomOut() {
    this.zoom.update((z) => Math.max(0.5, Number((z - 0.2).toFixed(2))));
  }

  resetZoom() {
    this.zoom.set(1);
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

      const containerWidth = this.viewerContainerRef()?.nativeElement.clientWidth ?? 700;
      const baseWidth = Math.max(280, Math.min(containerWidth - 32, 760));
      const unscaledViewport = page.getViewport({ scale: 1 });
      const fitScale = baseWidth / unscaledViewport.width;
      const viewport = page.getViewport({ scale: fitScale * zoomMultiplier });

      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    } catch {
      if (token === this.renderToken) {
        this.error.set(true);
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