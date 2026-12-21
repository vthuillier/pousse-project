// Écran 1 : Bienvenue (Main.dc.html). Crée le coffre puis affiche la clé de secours.
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Lock, Smartphone, Users } from 'lucide';
import { VaultService } from '../../core/services';
import { IconComponent } from '../../shared/icon';
import { IllustrationComponent } from '../../shared/illustration';
import { OnboardingState } from '../../shared/onboarding-state';

const TEXTES = {
  logo: 'Pousse',
  titre: 'Le carnet de votre enfant, pour toute la vie',
  promesse: 'Croissance, vaccins, rendez-vous et souvenirs au même endroit. Vos données restent chez vous, chiffrées.',
  garanties: [
    { icone: 'lock', texte: 'Chiffré de bout en bout' },
    { icone: 'phone', texte: 'Fonctionne sans connexion' },
    { icone: 'users', texte: 'Partageable avec la famille plus tard' },
  ],
  commencer: 'Commencer',
  creation: 'Création du carnet…',
  erreur: 'Impossible de créer le carnet sur ce téléphone. Réessayez.',
};

@Component({
  selector: 'app-bienvenue-page',
  imports: [IconComponent, IllustrationComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="wrap rise">
      <div class="hero"><app-illustration name="bienvenue" [width]="320" /></div>
      <div class="logo" aria-label="Pousse">
        <svg viewBox="0 0 32 32" width="34" height="34" aria-hidden="true">
          <path d="M16 29V15" stroke="#13877c" stroke-width="3" stroke-linecap="round" fill="none" />
          <path d="M16 17C16 10 11 6 4 6c0 7 4 11 12 11Z" fill="#13877c" />
          <path d="M16 14c0-6 4-10 12-10 0 6-4 10-12 10Z" fill="#13877c" opacity=".7" />
        </svg>
        <span>{{ T.logo }}</span>
      </div>
      <h1>{{ T.titre }}</h1>
      <p class="muted promise">{{ T.promesse }}</p>
      <ul class="guar">
        <li>
          <span class="icon-badge action"><app-icon [icon]="Lock" /></span>{{ T.garanties[0].texte }}
        </li>
        <li>
          <span class="icon-badge growth"><app-icon [icon]="Smartphone" /></span>{{ T.garanties[1].texte }}
        </li>
        <li>
          <span class="icon-badge memory"><app-icon [icon]="Users" /></span>{{ T.garanties[2].texte }}
        </li>
      </ul>
      @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }
      <button type="button" class="btn block" [disabled]="busy()" (click)="start()">{{ busy() ? T.creation : T.commencer }}</button>
    </main>
  `,
  styles: `
    .wrap { max-width: 560px; margin: 0 auto; min-height: 100dvh; padding: calc(var(--safe-top) + var(--s-lg)) var(--s-xl) calc(var(--safe-bottom) + var(--s-xxl)); display: flex; flex-direction: column; gap: var(--s-md); }
    .hero { display: flex; justify-content: center; min-height: 40px; padding-top: var(--s-md); }
    /* Le fond de l'image n'est pas celui de la page : on le fond dans le décor plutôt que de laisser un rectangle. */
    .hero app-illustration { display: block; animation: float 5s ease-in-out 1.2s infinite alternate; }
    .hero ::ng-deep img { -webkit-mask-image: radial-gradient(ellipse 50% 50% at 50% 50%, #000 62%, transparent 100%); mask-image: radial-gradient(ellipse 50% 50% at 50% 50%, #000 62%, transparent 100%); }
    @keyframes float { to { transform: translateY(-8px); } }
    .logo { display: flex; align-items: center; gap: 8px; font-family: var(--font-heading); font-weight: 600; font-size: 28px; color: var(--ink); }
    h1 { font-size: var(--fs-display); line-height: 1.15; }
    .promise { font-size: 16px; }
    .guar { list-style: none; margin: var(--s-sm) 0 auto; padding: 0; display: flex; flex-direction: column; gap: var(--s-md); font-weight: 800; }
    .guar li { display: flex; align-items: center; gap: var(--s-md); min-height: 44px; }
    .btn { margin-top: var(--s-lg); }
  `,
})
export class BienvenuePage {
  protected readonly T = TEXTES;
  protected readonly Lock = Lock;
  protected readonly Smartphone = Smartphone;
  protected readonly Users = Users;
  private readonly vault = inject(VaultService);
  private readonly router = inject(Router);
  private readonly onboarding = inject(OnboardingState);
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  protected async start(): Promise<void> {
    await this.router.navigateByUrl('/stockage');
  }
}
