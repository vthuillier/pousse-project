// Écran de déverrouillage : biométrie si activée, sinon les 6 mots de la clé de secours.
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Fingerprint } from 'lucide';
import { CarnetService, VaultService } from '../../core/services';
import { IconComponent } from '../../shared/icon';
import { Motion } from '../../shared/motion';
import { CompagnonComponent } from '../../shared/compagnon';

const TEXTES = {
  titre: 'Carnet verrouillé',
  intro: 'Le carnet dort au chaud. Déverrouillez-le pour continuer.',
  bio: 'Déverrouiller avec la biométrie',
  bioEchec: 'La biométrie n’a pas fonctionné. Réessayez, ou saisissez votre clé de secours.',
  ou: 'ou avec votre clé de secours',
  champ: 'Clé de secours (6 mots)',
  aide: 'Saisissez les 6 mots séparés par des espaces. Majuscules et accents sont sans importance.',
  compteur: (n: number) => `${n} mot${n > 1 ? 's' : ''} sur 6`,
  valider: 'Déverrouiller',
  encours: 'Vérification…',
  trop: 'Il y a plus de 6 mots. Vérifiez la saisie.',
  pasAssez: 'Il faut saisir les 6 mots de la clé de secours.',
  faux: 'Cette clé de secours ne correspond pas. Vérifiez chaque mot et leur ordre.',
};

/** Normalise une saisie : espaces, virgules, tirets ou retours à la ligne comme séparateurs ; minuscules. */
export function parseRecoveryWords(input: string): string[] {
  return input
    .normalize('NFC')
    .toLowerCase()
    .split(/[\s,;.\-–—]+/)
    .map((w) => w.trim())
    .filter(Boolean);
}

@Component({
  selector: 'app-deverrouiller-page',
  imports: [IconComponent, CompagnonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page no-nav rise">
      <div class="hero"><app-compagnon pose="endormi" [width]="200" /></div>
      <h1>{{ T.titre }}</h1>
      <p class="muted">{{ T.intro }}</p>

      @if (bioEnabled()) {
        <button type="button" class="btn block" [disabled]="busy()" (click)="bio()"><app-icon [icon]="Fingerprint" /> {{ T.bio }}</button>
        @if (bioFailed()) { <p class="notice warn" role="alert">{{ T.bioEchec }}</p> }
        <p class="muted small center">{{ T.ou }}</p>
      }

      <form class="form" (submit)="$event.preventDefault(); words()">
        <div class="field">
          <label for="mots">{{ T.champ }}</label>
          <textarea id="mots" class="input" rows="3" autocomplete="off" autocapitalize="none" spellcheck="false" [attr.aria-invalid]="error() ? 'true' : null" aria-describedby="mots-aide" [value]="text()" (input)="text.set($any($event.target).value); error.set('')"></textarea>
          <p id="mots-aide" class="small muted">{{ T.aide }} {{ T.compteur(count()) }}</p>
        </div>
        @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }
        <button type="submit" class="btn block" [class.secondary]="bioEnabled()" [disabled]="busy()">{{ busy() ? T.encours : T.valider }}</button>
      </form>
    </main>
  `,
  styles: `
    .hero { display: flex; justify-content: center; min-height: 24px; }
    .form { display: flex; flex-direction: column; gap: var(--s-lg); }
    .center { text-align: center; }
    .input[aria-invalid='true'] { border-color: var(--health); }
    textarea.input { line-height: 1.5; }
  `,
})
export class DeverrouillerPage {
  protected readonly T = TEXTES;
  protected readonly Fingerprint = Fingerprint;
  private readonly vault = inject(VaultService);
  private readonly carnet = inject(CarnetService);
  private readonly router = inject(Router);
  private readonly motion = inject(Motion);

  protected readonly bioEnabled = this.vault.biometricEnabled;
  protected readonly text = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly bioFailed = signal(false);
  protected readonly count = computed(() => parseRecoveryWords(this.text()).length);

  constructor() {
    // Tentative automatique à l'ouverture si la biométrie est activée, une fois l'écran d'ouverture effacé.
    if (this.vault.biometricEnabled()) void this.motion.afterSplash.then(() => this.bio());
  }

  protected async bio(): Promise<void> {
    this.busy.set(true);
    this.bioFailed.set(false);
    try {
      await this.vault.unlockWithBiometric();
      await this.done();
    } catch {
      this.bioFailed.set(true);
    } finally {
      this.busy.set(false);
    }
  }

  protected async words(): Promise<void> {
    if (this.busy()) return;
    const list = parseRecoveryWords(this.text());
    if (list.length < 6) return void this.error.set(TEXTES.pasAssez);
    if (list.length > 6) return void this.error.set(TEXTES.trop);
    this.busy.set(true);
    try {
      await this.vault.unlockWithRecoveryWords(list);
      await this.done();
    } catch {
      this.error.set(TEXTES.faux);
    } finally {
      this.busy.set(false);
    }
  }

  private done(): Promise<boolean> {
    // Retour à l'écran demandé avant le verrouillage (chemin interne uniquement).
    const retour = this.router.parseUrl(this.router.url).queryParams['retour'];
    let cible = typeof retour === 'string' && retour.startsWith('/') && !retour.startsWith('//') ? retour : '/accueil';
    // Plusieurs enfants : on demande d'abord lequel regarder.
    if (cible === '/accueil' && this.carnet.children().length > 1) cible = '/choisir';
    return this.router.navigateByUrl(cible, { replaceUrl: true });
  }
}
