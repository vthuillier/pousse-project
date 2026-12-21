// Feuille de confirmation du bas (actions définitives). Le focus initial est sur « Annuler ».
// Usage : <app-confirm-sheet [open]="show()" title="Supprimer ?" message="…" confirmLabel="Supprimer" [danger]="true"
//           (confirmed)="…" (cancelled)="show.set(false)" />
import { ChangeDetectionStrategy, Component, ElementRef, effect, input, output, viewChild } from '@angular/core';

@Component({
  selector: 'app-confirm-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'open() && cancelled.emit()' },
  template: `
    @if (open()) {
      <div class="sheet-backdrop" (click)="cancelled.emit()">
        <div class="sheet" role="alertdialog" aria-modal="true" aria-labelledby="cs-t" aria-describedby="cs-m" (click)="$event.stopPropagation()">
          <div class="sheet-handle" aria-hidden="true"></div>
          <h2 id="cs-t">{{ title() }}</h2>
          <p id="cs-m" class="msg">{{ message() }}</p>
          <div class="btns">
            <button #cancelBtn type="button" class="btn outline" (click)="cancelled.emit()">{{ cancelLabel() }}</button>
            <button type="button" class="btn" [class.danger]="danger()" [disabled]="busy()" (click)="confirmed.emit()">{{ confirmLabel() }}</button>
          </div>
        </div>
      </div>
    }
  `,
  styles: `
    .msg { margin: var(--s-md) 0 var(--s-xl); color: var(--ink-muted); }
    .btns { display: grid; gap: var(--s-sm); }
  `,
})
export class ConfirmSheetComponent {
  readonly open = input(false);
  readonly title = input.required<string>();
  readonly message = input.required<string>();
  readonly confirmLabel = input.required<string>();
  readonly cancelLabel = input('Annuler');
  readonly danger = input(false);
  readonly busy = input(false);
  readonly confirmed = output<void>();
  readonly cancelled = output<void>();
  private readonly cancelBtn = viewChild<ElementRef<HTMLButtonElement>>('cancelBtn');

  constructor() {
    effect(() => {
      const b = this.cancelBtn();
      if (b) queueMicrotask(() => b.nativeElement.focus());
    });
  }
}
