// Champ numérique décimal avec unité à droite (clavier décimal, virgule ou point acceptés).
// Usage : <app-unit-input label="Taille" unit="cm" [(value)]="height" [optional]="false" [error]="msg" />
// `value` est le texte saisi ; le convertir avec parseDecimal() de format.ts.
import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';

let nextId = 0;

@Component({
  selector: 'app-unit-input',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="field">
      <label [for]="id">{{ label() }}@if (hint()) { <span class="muted small"> ({{ hint() }})</span> }</label>
      <div class="unit-input">
        <input
          class="input"
          [id]="id"
          type="text"
          inputmode="decimal"
          autocomplete="off"
          enterkeyhint="next"
          [placeholder]="placeholder()"
          [value]="value()"
          [attr.aria-invalid]="error() ? 'true' : null"
          [attr.aria-describedby]="error() ? id + '-err' : null"
          (input)="value.set($any($event.target).value)"
        />
        <span aria-hidden="true">{{ unit() }}</span>
      </div>
      @if (error()) { <p class="err small" [id]="id + '-err'" role="alert">{{ error() }}</p> }
    </div>
  `,
  styles: `
    :host { display: block; }
    .err { color: var(--health-text); font-weight: 700; }
    input[aria-invalid='true'] { border-color: var(--health); }
  `,
})
export class UnitInputComponent {
  protected readonly id = `unit-${nextId++}`;
  readonly label = input.required<string>();
  readonly unit = input.required<string>();
  readonly hint = input('');
  readonly placeholder = input('');
  readonly error = input('');
  readonly value = model('');
}
