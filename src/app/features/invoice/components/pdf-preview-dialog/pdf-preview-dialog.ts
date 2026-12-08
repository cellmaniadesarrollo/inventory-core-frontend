import { Component, DestroyRef, OnInit, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DomSanitizer, SafeResourceUrl, SafeUrl } from '@angular/platform-browser';
import { InvoicesService } from '../../services/invoice.service';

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

  readonly frameUrl = signal<SafeResourceUrl | null>(null);
  readonly linkUrl = signal<SafeUrl | null>(null);
  readonly error = signal(false);

  ngOnInit() {
    this.api
      .pdf(this.documentId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (blob) => {
          const url = URL.createObjectURL(blob);
          this.destroyRef.onDestroy(() => URL.revokeObjectURL(url));
          this.frameUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl(url));
          this.linkUrl.set(this.sanitizer.bypassSecurityTrustUrl(url));
        },
        error: () => this.error.set(true),
      });
  }
}