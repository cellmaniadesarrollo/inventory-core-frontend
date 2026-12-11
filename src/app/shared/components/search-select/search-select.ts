import { CdkConnectedOverlay, CdkOverlayOrigin, ConnectedPosition } from '@angular/cdk/overlay';
import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, contentChild, ElementRef, forwardRef, input, signal, TemplateRef, viewChild } from '@angular/core';
import { NG_VALUE_ACCESSOR } from '@angular/forms';
export interface SearchOption {
  id: string | number;
  name: string;
}

const normalize = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

let uid = 0;
@Component({
  imports: [CdkOverlayOrigin, CdkConnectedOverlay, NgTemplateOutlet],
  selector: 'app-search-select',
  styleUrl: './search-select.css',
  templateUrl: './search-select.html',
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => SearchSelect), multi: true },
  ],
})
export class SearchSelect {
  readonly uid = `ss-${++uid}`;

  readonly options = input<SearchOption[]>([]);
  readonly placeholder = input('Buscar...');
  readonly clearable = input(true);
  readonly inputId = input('');
  readonly optionTpl = contentChild<TemplateRef<unknown>>('option');

  readonly value = signal<string | number | null>(null);
  readonly query = signal('');
  readonly open = signal(false);
  readonly activeIndex = signal(-1);
  readonly boxWidth = signal(0);
  readonly disabled = signal(false);

  private readonly box = viewChild<ElementRef<HTMLElement>>('box');
  private readonly inputEl = viewChild<ElementRef<HTMLInputElement>>('input');

  readonly positions: ConnectedPosition[] = [
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 4 },
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -4 },
  ];

  readonly selectedName = computed(
    () => this.options().find(o => o.id === this.value())?.name ?? '',
  );

  readonly filtered = computed(() => {
    const q = normalize(this.query());
    const all = this.options();
    return q ? all.filter(o => normalize(o.name).includes(q)) : all;
  });

  // ControlValueAccessor
  private onChange: (v: string | number | null) => void = () => { };
  private onTouched: () => void = () => { };
  writeValue(v: string | number | null): void {
    this.value.set(v === '' || v === undefined ? null : v);
  }
  registerOnChange(fn: (v: string | number | null) => void) { this.onChange = fn; }
  registerOnTouched(fn: () => void) { this.onTouched = fn; }
  setDisabledState(d: boolean) { this.disabled.set(d); }

  // UI
  focusInput() { this.inputEl()?.nativeElement.focus(); }

  openPanel() {
    if (this.disabled() || this.open()) return;
    this.boxWidth.set(this.box()?.nativeElement.offsetWidth ?? 0);
    this.query.set('');
    this.open.set(true);
    const i = this.filtered().findIndex(o => o.id === this.value());
    this.activeIndex.set(i >= 0 ? i : this.filtered().length ? 0 : -1);
  }

  closePanel() {
    this.open.set(false);
    this.activeIndex.set(-1);
  }

  onBlur() {
    this.closePanel();
    this.onTouched();
  }

  onOutsideClick(e: MouseEvent) {
    if (!this.box()?.nativeElement.contains(e.target as Node)) this.closePanel();
  }

  onInput(text: string) {
    this.query.set(text);
    if (!this.open()) this.openPanel();
    this.activeIndex.set(this.filtered().length ? 0 : -1);
  }

  select(o: SearchOption) {
    this.value.set(o.id);
    this.onChange(o.id);
    this.closePanel();
    this.inputEl()?.nativeElement.blur();
  }

  clear(e: Event) {
    e.stopPropagation();
    this.value.set(null);
    this.onChange(null);
  }

  onKeydown(e: KeyboardEvent) {
    const n = this.filtered().length;
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        e.preventDefault();
        if (!this.open()) { this.openPanel(); return; }
        if (!n) return;
        const d = e.key === 'ArrowDown' ? 1 : -1;
        const i = this.activeIndex();
        const next = i < 0 ? (d > 0 ? 0 : n - 1) : (i + d + n) % n;
        this.activeIndex.set(next);
        setTimeout(() =>
          document.getElementById(`${this.uid}-opt-${next}`)?.scrollIntoView({ block: 'nearest' }));
        break;
      }
      case 'Enter': {
        e.preventDefault(); // no envía el formulario
        const o = this.filtered()[this.activeIndex()];
        if (this.open() && o) this.select(o);
        break;
      }
      case 'Escape':
        if (this.open()) {
          e.preventDefault();
          e.stopPropagation(); // cierra la lista, no el modal
          this.closePanel();
        }
        break;
      case 'Tab':
        this.closePanel();
        break;
    }
  }
}
