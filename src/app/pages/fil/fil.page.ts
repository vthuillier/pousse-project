// Fil : timeline complète de l'enfant, filtres par type, regroupement par mois.
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { ContentType, Entry } from '../../core/model';
import { CarnetService } from '../../core/services';
import { CONTENT_TYPES, TYPE_META } from '../../shared/entry-meta';
import { monthKey, monthTitle } from '../../shared/format';
import { IllustrationComponent } from '../../shared/illustration';
import { PageHeaderComponent } from '../../shared/page-header';
import { TimelineRowComponent } from '../../shared/timeline-row';

const TEXTES = {
  titre: (prenom: string) => `Le fil de ${prenom}`,
  filtres: 'Filtrer par type',
  tout: 'Tout',
  vide: 'Rien à afficher pour ce filtre.',
  videFil: 'Le fil est encore vide.',
  ajouter: 'Ajouter une entrée',
};

interface Group {
  key: string;
  label: string;
  entries: Entry[];
}

@Component({
  selector: 'app-fil-page',
  imports: [PageHeaderComponent, TimelineRowComponent, RouterLink, IllustrationComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page">
      <app-page-header [title]="T.titre(prenom())" backFallback="/accueil" />
      @if (presentTypes().length > 1) {
        <div class="chips scroll" role="group" [attr.aria-label]="T.filtres">
          <button type="button" class="chip" [attr.aria-pressed]="filter() === null" (click)="filter.set(null)">{{ T.tout }}</button>
          @for (t of presentTypes(); track t) {
            <button type="button" class="chip" [attr.aria-pressed]="filter() === t" (click)="filter.set(t)">{{ meta[t].label }}</button>
          }
        </div>
      }
      @for (g of groups(); track g.key) {
        <section [attr.aria-labelledby]="'m-' + g.key">
          <h2 class="month" [id]="'m-' + g.key">{{ g.label }}</h2>
          <div class="list">
            @for (e of g.entries; track e.id) { <app-timeline-row [entry]="e" /> }
          </div>
        </section>
      } @empty {
        <div class="empty-state">
          <app-illustration name="fil-vide" [width]="180" />
          <p>{{ all().length ? T.vide : T.videFil }}</p>
          @if (!all().length) { <a class="btn" routerLink="/ajouter">{{ T.ajouter }}</a> }
        </div>
      }
    </main>
  `,
  styles: `
    .scroll { flex-wrap: nowrap; overflow-x: auto; padding-bottom: 4px; margin: 0 calc(-1 * var(--s-xl)); padding-inline: var(--s-xl); scrollbar-width: none; }
    .scroll .chip { flex: none; }
    .month { font-size: 17px; color: var(--ink-muted); margin: var(--s-sm) 0 var(--s-sm); }
    .list { display: flex; flex-direction: column; gap: var(--s-md); }
  `,
})
export class FilPage {
  protected readonly T = TEXTES;
  protected readonly meta = TYPE_META;
  private readonly carnet = inject(CarnetService);
  protected readonly filter = signal<ContentType | null>(null);
  protected readonly prenom = computed(() => this.carnet.currentChild()?.firstName ?? '');
  protected readonly all = this.carnet.entries;
  protected readonly presentTypes = computed(() => {
    const present = new Set(this.all().map((e) => e.type));
    return CONTENT_TYPES.filter((t) => present.has(t));
  });
  protected readonly groups = computed<Group[]>(() => {
    const f = this.filter();
    const out: Group[] = [];
    for (const e of this.all()) {
      if (f && e.type !== f) continue;
      const key = e.occurredPrecision === 'year' ? e.occurredAt.slice(0, 4) : monthKey(e.occurredAt);
      const last = out[out.length - 1];
      if (last && last.key === key) last.entries.push(e);
      else out.push({ key, label: key.length === 4 ? key : monthTitle(key), entries: [e] });
    }
    return out;
  });
}
