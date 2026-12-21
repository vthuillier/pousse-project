// Visionneuse plein écran des originaux déchiffrés, avec précédent / suivant.
// Usage : <app-photo-viewer [ids]="mediaIds" [(index)]="viewing" />  (index null = fermée)
import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, input, model, viewChild } from '@angular/core';
import { ChevronLeft, ChevronRight, X } from 'lucide';
import { IconComponent } from './icon';
import { MediaImgComponent } from './media-img';

@Component({
  selector: 'app-photo-viewer',
  imports: [IconComponent, MediaImgComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'close()',
    '(document:keydown.arrowleft)': 'step(-1)',
    '(document:keydown.arrowright)': 'step(1)',
  },
  template: `
    @if (current(); as id) {
      <div class="viewer" role="dialog" aria-modal="true" aria-label="Photo en plein écran">
        <div class="img"><app-media-img [mediaId]="id" variant="original" fit="contain" alt="Photo" /></div>
        <button #closeBtn type="button" class="ctl close" aria-label="Fermer" (click)="close()"><app-icon [icon]="X" /></button>
        @if (ids().length > 1) {
          <button type="button" class="ctl prev" aria-label="Photo précédente" (click)="step(-1)"><app-icon [icon]="ChevronLeft" /></button>
          <button type="button" class="ctl next" aria-label="Photo suivante" (click)="step(1)"><app-icon [icon]="ChevronRight" /></button>
          <p class="count" aria-live="polite">{{ (index() ?? 0) + 1 }} / {{ ids().length }}</p>
        }
      </div>
    }
  `,
  styles: `
    .viewer { position: fixed; inset: 0; z-index: 80; background: #0d0f1a; }
    .img { position: absolute; inset: 0; padding: calc(var(--safe-top) + 64px) 0 calc(var(--safe-bottom) + 48px); }
    .ctl { position: absolute; width: 48px; height: 48px; border: 0; border-radius: 50%; background: rgb(255 255 255 / 16%); color: #fff; font-size: 24px; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }
    .close { top: calc(var(--safe-top) + 12px); right: 12px; }
    .prev { left: 8px; top: 50%; }
    .next { right: 8px; top: 50%; }
    .count { position: absolute; bottom: calc(var(--safe-bottom) + 14px); left: 0; right: 0; text-align: center; color: #fff; }
  `,
})
export class PhotoViewerComponent {
  protected readonly X = X;
  protected readonly ChevronLeft = ChevronLeft;
  protected readonly ChevronRight = ChevronRight;
  readonly ids = input.required<string[]>();
  readonly index = model<number | null>(null);
  protected readonly current = computed(() => {
    const i = this.index();
    return i === null ? null : (this.ids()[i] ?? null);
  });
  private readonly closeBtn = viewChild<ElementRef<HTMLButtonElement>>('closeBtn');

  constructor() {
    effect(() => {
      const b = this.closeBtn();
      if (b) queueMicrotask(() => b.nativeElement.focus());
    });
  }

  protected close(): void {
    if (this.index() !== null) this.index.set(null);
  }

  protected step(d: number): void {
    const i = this.index();
    const n = this.ids().length;
    if (i === null || n < 2) return;
    this.index.set((i + d + n) % n);
  }
}
