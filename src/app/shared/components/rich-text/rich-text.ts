import { AfterViewInit, Component, ElementRef, forwardRef, input, viewChild } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';

// Mismos tags que acepta el backend
const ALLOWED = new Set(['P', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'UL', 'OL', 'LI', 'H2', 'H3', 'H4', 'A', 'BLOCKQUOTE']);

/** Deja solo los tags y atributos permitidos. El backend vuelve a sanitizar. */
export function cleanHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');

  const walk = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.COMMENT_NODE) { child.remove(); continue; }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;

      let el = child as HTMLElement;
      if (['SCRIPT', 'STYLE'].includes(el.tagName)) { el.remove(); continue; }

      walk(el);

      // El navegador a veces crea <div> al dar Enter: se convierten en párrafos
      if (el.tagName === 'DIV') {
        const p = doc.createElement('p');
        p.append(...Array.from(el.childNodes));
        el.replaceWith(p);
        el = p;
      }

      if (!ALLOWED.has(el.tagName)) { el.replaceWith(...Array.from(el.childNodes)); continue; }

      const href = el.tagName === 'A' ? (el.getAttribute('href') ?? '') : '';
      for (const a of Array.from(el.attributes)) el.removeAttribute(a.name);

      if (el.tagName === 'A') {
        if (/^(https?:|mailto:)/i.test(href)) el.setAttribute('href', href);
        else el.replaceWith(...Array.from(el.childNodes)); // enlace no permitido: queda el texto
      }
    }
  };

  walk(doc.body);
  return doc.body.textContent?.trim() || doc.body.querySelector('li') ? doc.body.innerHTML.trim() : '';
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');



@Component({
  imports: [],
  selector: 'app-rich-text',
  styleUrl: './rich-text.css',
  templateUrl: './rich-text.html',
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => RichText), multi: true }],
  styles: `
    .rt-content h2 { font-size: 1.25rem; font-weight: 700; margin: .5rem 0 .25rem; }
    .rt-content h3 { font-size: 1.1rem; font-weight: 700; margin: .5rem 0 .25rem; }
    .rt-content h4 { font-size: 1rem; font-weight: 600; margin: .5rem 0 .25rem; }
    .rt-content ul { list-style: disc; padding-left: 1.25rem; }
    .rt-content ol { list-style: decimal; padding-left: 1.25rem; }
    .rt-content blockquote { border-left: 3px solid var(--color-border, #d4d4d8); padding-left: .75rem; opacity: .85; }
    .rt-content a { color: var(--color-primary, #2563eb); text-decoration: underline; }
    .rt-content p { margin: 0 0 .5rem; }
  `,
})
export class RichText {
  readonly placeholder = input('Describe el producto: características, compatibilidad, garantía...');
  private readonly editor = viewChild<ElementRef<HTMLElement>>('editor');

  private pending = '';
  private onChange: (v: string) => void = () => { };
  onTouched: () => void = () => { };

  readonly buttons: { title: string; label: string; cls?: string; sep?: boolean; run: (c: RichText) => void }[] = [
    { title: 'Negrita', label: 'B', cls: 'font-bold', run: c => c.cmd('bold') },
    { title: 'Cursiva', label: 'I', cls: 'italic', run: c => c.cmd('italic') },
    { title: 'Subrayado', label: 'U', cls: 'underline', run: c => c.cmd('underline') },
    { title: 'Título', label: 'Título', sep: true, run: c => c.cmd('formatBlock', 'h2') },
    { title: 'Subtítulo', label: 'Subtítulo', run: c => c.cmd('formatBlock', 'h3') },
    { title: 'Párrafo normal', label: 'Normal', run: c => c.cmd('formatBlock', 'p') },
    { title: 'Lista con viñetas', label: '• Lista', sep: true, run: c => c.cmd('insertUnorderedList') },
    { title: 'Lista numerada', label: '1. Lista', run: c => c.cmd('insertOrderedList') },
    { title: 'Cita', label: '“ Cita', run: c => c.cmd('formatBlock', 'blockquote') },
    { title: 'Enlace', label: 'Enlace', sep: true, run: c => c.link() },
    { title: 'Quitar formato', label: 'Limpiar', run: c => { c.cmd('removeFormat'); c.cmd('formatBlock', 'p'); } },
  ];

  // ----- ControlValueAccessor -----
  writeValue(v: string | null) {
    this.pending = cleanHtml(v ?? '');
    const el = this.editor()?.nativeElement;
    if (el) el.innerHTML = this.pending;
  }
  registerOnChange(fn: (v: string) => void) { this.onChange = fn; }
  registerOnTouched(fn: () => void) { this.onTouched = fn; }
  setDisabledState(disabled: boolean) {
    this.editor()?.nativeElement.setAttribute('contenteditable', String(!disabled));
  }

  ngAfterViewInit() {
    this.editor()!.nativeElement.innerHTML = this.pending;
  }

  // ----- Edición -----
  cmd(command: string, value?: string) {
    this.editor()!.nativeElement.focus();
    document.execCommand(command, false, value);
    this.onInput();
  }

  link() {
    const url = window.prompt('Dirección del enlace (https://...)');
    if (!url) return;
    const safe = /^(https?:|mailto:)/i.test(url.trim()) ? url.trim() : 'https://' + url.trim();
    this.cmd('createLink', safe);
  }

  onFocus() {
    document.execCommand('defaultParagraphSeparator', false, 'p');
    const el = this.editor()!.nativeElement;
    if (!el.textContent?.trim() && !el.innerHTML) document.execCommand('formatBlock', false, 'p');
  }

  onInput() {
    const el = this.editor()!.nativeElement;
    // Si queda vacío, se limpia para que vuelva a verse el placeholder
    if (!el.textContent?.trim() && !el.querySelector('ul,ol,h2,h3,h4,blockquote')) el.innerHTML = '';
    this.onChange(cleanHtml(el.innerHTML));
  }

  // Al pegar (Word, webs...) se conserva solo el formato permitido
  onPaste(e: ClipboardEvent) {
    e.preventDefault();
    const html = e.clipboardData?.getData('text/html');
    const text = e.clipboardData?.getData('text/plain') ?? '';
    const insert = html ? cleanHtml(html) : escapeHtml(text).replace(/\n/g, '<br>');
    document.execCommand('insertHTML', false, insert);
    this.onInput();
  }
}
