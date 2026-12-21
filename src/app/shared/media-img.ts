// Image chiffrée affichée via CarnetService.mediaUrl (URL objet révoquée automatiquement).
// Usage : <app-media-img [mediaId]="id" variant="thumb" alt="Photo du 9 déc." />
// L'élément remplit son conteneur (object-fit: cover) ; fournir une taille au conteneur.
import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { CarnetService } from '../core/services';

@Component({
  selector: 'app-media-img',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (url(); as u) {
      <img [src]="u" [alt]="alt()" [style.object-fit]="fit()" />
    } @else {
      <span class="ph" role="img" [attr.aria-label]="failed() ? 'Image indisponible' : 'Chargement'"></span>
    }
  `,
  styles: `
    :host { display: block; width: 100%; height: 100%; overflow: hidden; }
    img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .ph { display: block; width: 100%; height: 100%; background: var(--border-soft); }
  `,
})
export class MediaImgComponent {
  private readonly carnet = inject(CarnetService);
  readonly mediaId = input.required<string>();
  readonly variant = input<'thumb' | 'original'>('thumb');
  readonly alt = input('');
  readonly fit = input<'cover' | 'contain'>('cover');
  protected readonly url = signal<string | null>(null);
  protected readonly failed = signal(false);

  constructor() {
    effect((onCleanup) => {
      const id = this.mediaId();
      const variant = this.variant();
      let cancelled = false;
      let created: string | null = null;
      this.url.set(null);
      this.failed.set(false);
      this.carnet
        .mediaUrl(id, variant)
        .then((u) => {
          if (cancelled) {
            URL.revokeObjectURL(u);
            return;
          }
          created = u;
          this.url.set(u);
        })
        .catch(() => {
          if (!cancelled) this.failed.set(true);
        });
      onCleanup(() => {
        cancelled = true;
        if (created) URL.revokeObjectURL(created);
      });
    });
  }
}
