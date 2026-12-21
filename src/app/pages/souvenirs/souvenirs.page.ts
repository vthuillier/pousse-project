// Souvenirs : grille de photos, souvenirs et premières fois, visionneuse plein écran.
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Entry } from '../../core/model';
import { CarnetService } from '../../core/services';
import { entryDate } from '../../shared/entry-meta';
import { IllustrationComponent } from '../../shared/illustration';
import { MediaImgComponent } from '../../shared/media-img';
import { PageHeaderComponent } from '../../shared/page-header';
import { PhotoViewerComponent } from '../../shared/photo-viewer';
import { TimelineRowComponent } from '../../shared/timeline-row';

const TEXTES = {
  titre: (prenom: string) => `Souvenirs de ${prenom}`,
  photos: 'Photos',
  souvenirs: 'Souvenirs et premières fois',
  voirPhoto: (date: string) => `Voir la photo du ${date}`,
  videTitre: 'Les souvenirs commencent ici',
  videTexte: 'Une première dent, un éclat de rire, une photo : gardez ce qui compte, chiffré sur ce téléphone.',
  ajouterPhoto: 'Ajouter une photo',
  ajouterSouvenir: 'Écrire un souvenir',
};

interface Thumb {
  mediaId: string;
  entryId: string;
  label: string;
}

@Component({
  selector: 'app-souvenirs-page',
  imports: [RouterLink, PageHeaderComponent, MediaImgComponent, TimelineRowComponent, IllustrationComponent, PhotoViewerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page">
      <app-page-header [title]="T.titre(prenom())" [back]="false" />
      @if (thumbs().length || memories().length) {
        @if (thumbs().length) {
          <section aria-labelledby="ph-t">
            <h2 id="ph-t" class="sec">{{ T.photos }}</h2>
            <div class="grid">
              @for (t of thumbs(); track t.mediaId; let i = $index) {
                <button type="button" class="cell" [attr.aria-label]="T.voirPhoto(t.label)" (click)="viewing.set(i)">
                  <app-media-img [mediaId]="t.mediaId" />
                </button>
              }
            </div>
          </section>
        }
        @if (memories().length) {
          <section aria-labelledby="so-t">
            <h2 id="so-t" class="sec">{{ T.souvenirs }}</h2>
            <div class="list">
              @for (e of memories(); track e.id) { <app-timeline-row [entry]="e" /> }
            </div>
          </section>
        }
      } @else {
        <section class="empty-state">
          <app-illustration name="souvenirs-vide" [width]="200" />
          <h2>{{ T.videTitre }}</h2>
          <p>{{ T.videTexte }}</p>
          <a class="btn" routerLink="/ajouter" [queryParams]="{ type: 'photo' }">{{ T.ajouterPhoto }}</a>
          <a class="btn secondary" routerLink="/ajouter" [queryParams]="{ type: 'memory' }">{{ T.ajouterSouvenir }}</a>
        </section>
      }
      <app-photo-viewer [ids]="mediaIds()" [(index)]="viewing" />
    </main>
  `,
  styles: `
    .sec { margin-bottom: var(--s-md); }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
    .cell { aspect-ratio: 1; padding: 0; border: 0; border-radius: 14px; overflow: hidden; cursor: pointer; background: var(--border-soft); }
    .list { display: flex; flex-direction: column; gap: var(--s-md); }
    .empty-state .btn { width: 100%; }
  `,
})
export class SouvenirsPage {
  protected readonly T = TEXTES;
  private readonly carnet = inject(CarnetService);
  protected readonly viewing = signal<number | null>(null);
  protected readonly prenom = computed(() => this.carnet.currentChild()?.firstName ?? '');

  /** Photos des entrées « photo » et « souvenir », de la plus récente à la plus ancienne. */
  protected readonly thumbs = computed<Thumb[]>(() => {
    const out: Thumb[] = [];
    for (const e of this.carnet.entries()) {
      if (e.type !== 'photo' && e.type !== 'memory') continue;
      const ids = (e.payload as { mediaIds?: string[] }).mediaIds ?? [];
      for (const id of ids) out.push({ mediaId: id, entryId: e.id, label: entryDate(e) });
    }
    return out;
  });
  protected readonly mediaIds = computed(() => this.thumbs().map((t) => t.mediaId));
  protected readonly memories = computed<Entry[]>(() => this.carnet.entries().filter((e) => e.type === 'memory'));
}
