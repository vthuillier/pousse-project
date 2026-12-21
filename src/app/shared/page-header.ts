// En-tête de page avec bouton retour. Contenu projeté = actions à droite.
// Usage : <app-page-header title="Réglages" [back]="true" backFallback="/accueil"><button class="icon-btn">…</button></app-page-header>
import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { ChevronLeft } from 'lucide';
import { IconComponent } from './icon';
import { NavBack } from './nav-back';

@Component({
  selector: 'app-page-header',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="page-header">
      @if (back()) {
        <button type="button" class="icon-btn" aria-label="Retour" (click)="nav.back(backFallback())">
          <app-icon [icon]="ChevronLeft" />
        </button>
      }
      <h1>{{ title() }}</h1>
      <ng-content />
    </header>
  `,
})
export class PageHeaderComponent {
  protected readonly ChevronLeft = ChevronLeft;
  protected readonly nav = inject(NavBack);
  readonly title = input.required<string>();
  readonly back = input(true);
  readonly backFallback = input('/accueil');
}
