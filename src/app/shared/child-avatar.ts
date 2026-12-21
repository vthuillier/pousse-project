// Pastille de l'enfant : photo déchiffrée ou initiale. Usage : <app-child-avatar [child]="c" [size]="56" />
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { ChildProfile } from '../core/model';
import { MediaImgComponent } from './media-img';

@Component({
  selector: 'app-child-avatar',
  imports: [MediaImgComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (child().photoMediaId; as id) {
      <app-media-img [mediaId]="id" />
    } @else {
      <span class="initial" aria-hidden="true">{{ initial() }}</span>
    }
  `,
  styles: `
    :host { display: inline-flex; border-radius: 50%; overflow: hidden; background: var(--memory-tint); color: var(--memory-on-tint); flex: none; align-items: center; justify-content: center; }
    .initial { font-family: var(--font-heading); font-weight: 600; font-size: 1.5em; }
  `,
  host: { '[style.width.px]': 'size()', '[style.height.px]': 'size()', '[style.font-size.px]': 'size() * 0.45' },
})
export class ChildAvatarComponent {
  readonly child = input.required<ChildProfile>();
  readonly size = input(56);
  protected readonly initial = computed(() => this.child().firstName.trim().charAt(0).toUpperCase());
}
