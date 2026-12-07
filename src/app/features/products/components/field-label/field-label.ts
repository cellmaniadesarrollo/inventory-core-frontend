import { Component, input, signal } from '@angular/core';

@Component({
  imports: [],
  selector: 'app-field-label',
  styleUrl: './field-label.css',
  templateUrl: './field-label.html',
})
export class FieldLabel {
  readonly label = input.required<string>();
  readonly help = input.required<string>();
  readonly forId = input<string>('', { alias: 'for' });
  readonly open = signal(false);
}
