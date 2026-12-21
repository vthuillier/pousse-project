import { purgeClearFiles } from './features/share-file';
// Coquille de l'app : contenu routé + barre de navigation (Accueil, Croissance, +, Santé, Souvenirs).
import { NavBack } from './shared/nav-back';
import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationCancel, NavigationEnd, NavigationError, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter, map, take } from 'rxjs';
import { Motion } from './shared/motion';
import { HeartPulse, House, Images, Plus, TrendingUp } from 'lucide';
import { IconComponent } from './shared/icon';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, IconComponent],
  template: `
    <router-outlet />
    @if (nav(); as current) {
      <nav class="tabbar" aria-label="Navigation principale">
        <a routerLink="/accueil" [attr.aria-current]="current === 'accueil' ? 'page' : null">
          <app-icon [icon]="House" /><span>Accueil</span>
        </a>
        <a routerLink="/croissance" [attr.aria-current]="current === 'croissance' ? 'page' : null">
          <app-icon [icon]="TrendingUp" /><span>Croissance</span>
        </a>
        <a class="fab" routerLink="/ajouter" aria-label="Ajouter une entrée">
          <app-icon [icon]="Plus" [strokeWidth]="2.5" />
        </a>
        <a routerLink="/sante" [attr.aria-current]="current === 'sante' ? 'page' : null">
          <app-icon [icon]="HeartPulse" /><span>Santé</span>
        </a>
        <a routerLink="/souvenirs" [attr.aria-current]="current === 'souvenirs' ? 'page' : null">
          <app-icon [icon]="Images" /><span>Souvenirs</span>
        </a>
      </nav>
    }
  `,
  styles: `
    .tabbar {
      position: fixed;
      inset: auto 0 0 0;
      z-index: 40;
      height: calc(var(--nav-h) + var(--safe-bottom));
      /* Grand écran : les onglets restent groupés sous la colonne de contenu (560 px), pas étirés sur toute la largeur. */
      padding: 8px max(8px, calc((100% - 560px) / 2)) var(--safe-bottom);
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      align-items: center;
      background: var(--surface);
      border-top: 1px solid var(--border-soft);
    }
    .tabbar a {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      min-height: 56px;
      justify-content: center;
      color: var(--ink-muted);
      text-decoration: none;
      font-size: var(--fs-caption);
      font-weight: 700;
    }
    .tabbar a app-icon { font-size: 24px; }
    .tabbar a[aria-current='page'] { color: var(--action); font-weight: 800; }
    .tabbar a.fab {
      justify-self: center;
      width: var(--fab);
      height: var(--fab);
      min-height: 0;
      margin-top: -28px;
      border-radius: 20px;
      background: var(--action);
      color: #fff;
      box-shadow: var(--shadow-fab);
    }
    .tabbar a.fab app-icon { font-size: 30px; }
  `,
})
export class App {
  protected readonly House = House;
  protected readonly TrendingUp = TrendingUp;
  protected readonly Plus = Plus;
  protected readonly HeartPulse = HeartPulse;
  protected readonly Images = Images;

  private readonly router = inject(Router);
  // Démarre le suivi de l'historique interne dès la première navigation.
  protected readonly navBack = inject(NavBack);
  // Au démarrage : aucun fichier en clair ne doit traîner dans le cache (export ou photo interrompus).
  private readonly purge = void purgeClearFiles();
  private readonly route = inject(ActivatedRoute);
  private readonly motion = inject(Motion);

  constructor() {
    // L'écran d'ouverture (index.html) s'efface dès que le premier écran est prêt.
    this.router.events
      .pipe(
        filter((e) => e instanceof NavigationEnd || e instanceof NavigationCancel || e instanceof NavigationError),
        take(1),
      )
      .subscribe(() => requestAnimationFrame(() => this.motion.dismissSplash()));
  }

  /** Onglet actif, lu dans `data.nav` de la route feuille ; null = pas de barre. */
  protected readonly nav = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => {
        let r = this.route.snapshot;
        while (r.firstChild) r = r.firstChild;
        return (r.data['nav'] as string | undefined) ?? null;
      }),
    ),
    { initialValue: null },
  );
  protected readonly hasNav = computed(() => this.nav() !== null);
}
