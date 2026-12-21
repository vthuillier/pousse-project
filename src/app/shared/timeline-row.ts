// Ligne de timeline : pastille d'icône colorée par domaine, titre, sous-titre, miniatures (photos).
// Usage : <app-timeline-row [entry]="e" /> ; le lien mène à /entree/:id.
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Entry } from '../core/model';
import { entrySubtitle, entryTitle, mediaIdsOf, TYPE_META } from './entry-meta';
import { IconComponent } from './icon';
import { MediaImgComponent } from './media-img';

@Component({
  selector: 'app-timeline-row',
  imports: [RouterLink, IconComponent, MediaImgComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="row-item" [routerLink]="['/entree', entry().id]">
      <span class="icon-badge" [class]="meta().domain"><app-icon [icon]="meta().icon" /></span>
      <span class="grow">
        <span class="title">{{ title() }}</span>
        <span class="sub">{{ subtitle() }}</span>
      </span>
      @if (thumbs().length) {
        <span class="thumbs" aria-hidden="true">
          @for (id of thumbs(); track id) {
            <span class="thumb"><app-media-img [mediaId]="id" /></span>
          }
        </span>
      }
    </a>
  `,
  styles: `
    :host { display: block; }
    .row-item { box-shadow: var(--shadow-card); }
    .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .thumbs { display: flex; gap: 4px; }
    .thumb { width: 28px; height: 28px; border-radius: 8px; overflow: hidden; }
  `,
})
export class TimelineRowComponent {
  readonly entry = input.required<Entry>();
  protected readonly meta = computed(() => TYPE_META[this.entry().type]);
  protected readonly title = computed(() => entryTitle(this.entry()));
  protected readonly subtitle = computed(() => entrySubtitle(this.entry()));
  protected readonly thumbs = computed(() => mediaIdsOf(this.entry()).slice(0, 3));
}
