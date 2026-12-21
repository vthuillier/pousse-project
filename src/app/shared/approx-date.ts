// Sélecteur de date approximative : jour / mois / année.
// Usage : <app-approx-date label="Quand ?" [(date)]="d" [(precision)]="p" />
//  - `date` : 'AAAA-MM-JJ' | 'AAAA-MM' | 'AAAA' selon `precision` ; `precision` : 'day' | 'month' | 'year'
//  - `allowApprox` = false : jour seulement (affiche juste le champ date).
import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import type { Precision } from '../core/model';
import { isoForPrecision, todayIso } from './format';

let nextId = 0;

@Component({
  selector: 'app-approx-date',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="field">
      <span class="field-label" [id]="id + '-l'">{{ label() }}</span>
      @if (allowApprox()) {
        <div class="chips" role="group" [attr.aria-labelledby]="id + '-l'">
          @for (p of precisions; track p.value) {
            <button type="button" class="chip" [attr.aria-pressed]="precision() === p.value" (click)="setPrecision(p.value)">{{ p.label }}</button>
          }
        </div>
      }
      @switch (precision()) {
        @case ('day') {
          <input class="input" type="date" [attr.aria-labelledby]="id + '-l'" [max]="today" [value]="date()" (input)="date.set($any($event.target).value)" />
        }
        @case ('month') {
          <input class="input" type="month" [attr.aria-labelledby]="id + '-l'" [max]="today.slice(0, 7)" [value]="date()" (input)="date.set($any($event.target).value)" />
        }
        @default {
          <input class="input" type="number" inputmode="numeric" min="1900" [max]="today.slice(0, 4)" placeholder="2026" [attr.aria-labelledby]="id + '-l'" [value]="date()" (input)="date.set($any($event.target).value)" />
        }
      }
    </div>
  `,
  styles: ':host { display: block; }',
})
export class ApproxDateComponent {
  protected readonly id = `ad-${nextId++}`;
  protected readonly today = todayIso();
  protected readonly precisions: { value: Precision; label: string }[] = [
    { value: 'day', label: 'Un jour précis' },
    { value: 'month', label: 'Un mois' },
    { value: 'year', label: 'Une année' },
  ];
  readonly label = input('Date');
  readonly allowApprox = input(true);
  readonly date = model(todayIso());
  readonly precision = model<Precision>('day');

  protected setPrecision(p: Precision): void {
    const cur = this.date() || todayIso();
    const full = cur.length < 10 ? (cur.length === 7 ? cur + '-01' : cur.length === 4 ? cur + '-01-01' : todayIso()) : cur;
    this.precision.set(p);
    this.date.set(isoForPrecision(full, p));
  }
}
