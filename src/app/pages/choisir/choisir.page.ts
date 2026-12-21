// À l'ouverture, quand le carnet suit plusieurs enfants : « Qui on regarde ? ».
// La pastille touchée devient celle de l'en-tête de l'accueil (transition « reveal »).
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import type { ChildProfile } from '../../core/model';
import { CarnetService } from '../../core/services';
import { ChildAvatarComponent } from '../../shared/child-avatar';
import { CompagnonComponent } from '../../shared/compagnon';
import { childSubtitle } from '../../shared/format';

const TEXTES = {
  bonjour: () => (new Date().getHours() >= 18 ? 'Bonsoir !' : 'Bonjour !'),
  titre: 'Qui on regarde ?',
  attendu: 'Attendu',
};

@Component({
  selector: 'app-choisir-page',
  imports: [ChildAvatarComponent, CompagnonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page no-nav wrap">
      <app-compagnon class="hello" pose="coucou" [width]="150" />
      <p class="eyebrow">{{ T.bonjour() }}</p>
      <h1>{{ T.titre }}</h1>
      <ul class="kids">
        @for (c of children(); track c.id; let i = $index) {
          <li [style.--i]="i">
            <button type="button" class="kid" (click)="open(c, $event)">
              <app-child-avatar class="kid-avatar" [child]="c" [size]="64" />
              <span class="txt">
                <span class="name">{{ c.firstName }}</span>
                <span class="sub">{{ sub(c) }}</span>
              </span>
              @if (c.expected) { <span class="tag">{{ T.attendu }}</span> }
            </button>
          </li>
        }
      </ul>
    </main>
  `,
  styles: `
    .wrap { align-items: center; justify-content: center; min-height: 100dvh; text-align: center; gap: var(--s-md); background: radial-gradient(120% 60% at 50% 18%, #eaf6f3 0%, var(--bg) 62%); }
    .hello { margin-bottom: -6px; }
    .eyebrow { margin: 0; font-weight: 800; color: var(--growth-on-tint); animation: rise 600ms var(--ease-out) 380ms backwards; }
    h1 { font-size: var(--fs-display); animation: rise 600ms var(--ease-out) 460ms backwards; }
    .kids { list-style: none; margin: var(--s-md) 0 0; padding: 0; width: 100%; max-width: 420px; display: flex; flex-direction: column; gap: var(--s-md); }
    .kids li { animation: kid-in 640ms var(--ease-spring) calc(560ms + var(--i) * 90ms) backwards; }
    .kid { display: flex; align-items: center; gap: var(--s-md); width: 100%; min-height: 84px; padding: var(--s-md) var(--s-lg); border-radius: var(--r-card); background: var(--surface); border: 1px solid var(--border-soft); box-shadow: 0 8px 24px rgb(30 30 60 / 6%); text-align: left; cursor: pointer; color: inherit; font: inherit; transition: transform 180ms var(--ease-out); }
    .kid:active { transform: scale(0.97); }
    .txt { flex: 1; display: flex; flex-direction: column; min-width: 0; }
    .name { font-family: var(--font-heading); font-size: 22px; font-weight: 600; color: var(--ink); }
    .sub { font-size: var(--fs-small); color: var(--muted); }
    .tag { flex: none; font-size: var(--fs-caption); font-weight: 800; padding: 4px 10px; border-radius: 999px; background: var(--memory-tint); color: var(--memory-on-tint); }
    @keyframes kid-in { from { opacity: 0; transform: translateY(24px) scale(0.94); } }
    @media (prefers-reduced-motion: reduce) { .kids li, .eyebrow, h1 { animation: none; } }
  `,
})
export class ChoisirPage {
  protected readonly T = TEXTES;
  private readonly carnet = inject(CarnetService);
  private readonly router = inject(Router);
  protected readonly children = this.carnet.children;

  protected sub(c: ChildProfile): string {
    return childSubtitle(c);
  }

  protected open(c: ChildProfile, ev: Event): void {
    // Seule la pastille touchée porte le nom partagé : elle rejoint l'en-tête de l'accueil.
    const avatar = (ev.currentTarget as HTMLElement).querySelector<HTMLElement>('.kid-avatar');
    if (avatar) avatar.style.viewTransitionName = 'child-avatar';
    this.carnet.selectChild(c.id);
    void this.router.navigateByUrl('/accueil', { replaceUrl: true });
  }
}
