// « Retrouver mon carnet » : après une réinstallation, on se reconnecte au serveur de la famille avec le mot de
// passe de récupération. Le coffre de ce téléphone n'est créé qu'une fois le mot de passe vérifié : un essai
// raté ne laisse rien derrière lui.
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { VaultService } from '../../core/services';
import { findRecoverable, FoundCarnet, NoRecoveryError, WrongPassphraseError } from '../../sync/recovery';
import { SyncService } from '../../sync/sync.service';
import { normalizeServerUrl, WebDavClient, WebDavError } from '../../sync/webdav';
import { CompagnonComponent } from '../../shared/compagnon';
import { OnboardingState } from '../../shared/onboarding-state';
import { PageHeaderComponent } from '../../shared/page-header';

const TEXTES = {
  titre: 'Retrouver mon carnet',
  intro: 'Réinstallé Pousse ? Reconnectez-vous au serveur de la famille : le carnet revient sur ce téléphone, déchiffré avec votre mot de passe de récupération.',
  url: 'Adresse du serveur',
  user: 'Identifiant du serveur',
  mdp: 'Mot de passe du serveur',
  phrase: 'Mot de passe de récupération',
  phraseAide: 'Celui que vous avez choisi dans Réglages › Synchronisation, pas celui du serveur.',
  go: 'Retrouver mon carnet',
  en_cours: 'Recherche du carnet…',
  mdpServeur: 'Le serveur refuse l’identifiant ou le mot de passe du serveur.',
  injoignable: 'Le serveur ne répond pas. Vérifiez l’adresse et la connexion.',
  erreur: 'Impossible de retrouver le carnet. Réessayez.',
};

@Component({
  selector: 'app-connexion-page',
  imports: [PageHeaderComponent, CompagnonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page no-nav rise">
      <app-page-header [title]="T.titre" backFallback="/bienvenue" />
      <app-compagnon pose="partage" [width]="130" />
      <p class="muted">{{ T.intro }}</p>
      @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }
      <form class="card form" (submit)="$event.preventDefault(); go()">
        <label for="c-url" class="label">{{ T.url }}</label>
        <input id="c-url" class="input" type="url" inputmode="url" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="https://pousse.exemple.fr" [value]="url()" (input)="url.set($any($event.target).value)" />
        <label for="c-user" class="label">{{ T.user }}</label>
        <input id="c-user" class="input" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" [value]="user()" (input)="user.set($any($event.target).value)" />
        <label for="c-mdp" class="label">{{ T.mdp }}</label>
        <input id="c-mdp" class="input" type="password" autocomplete="off" [value]="mdp()" (input)="mdp.set($any($event.target).value)" />
        <label for="c-phrase" class="label">{{ T.phrase }}</label>
        <input id="c-phrase" class="input" type="password" autocomplete="off" [value]="phrase()" (input)="phrase.set($any($event.target).value)" />
        <p class="small muted">{{ T.phraseAide }}</p>
        <button type="submit" class="btn block" [disabled]="busy() || !url() || !user() || !mdp() || !phrase()">{{ busy() ? T.en_cours : T.go }}</button>
      </form>
    </main>
  `,
  styles: `
    app-compagnon { align-self: center; }
    .form { display: flex; flex-direction: column; gap: var(--s-sm); }
    .form .btn { margin-top: var(--s-sm); }
  `,
})
export class ConnexionPage {
  protected readonly T = TEXTES;
  private readonly vault = inject(VaultService);
  private readonly sync = inject(SyncService);
  private readonly onboarding = inject(OnboardingState);
  private readonly router = inject(Router);
  protected readonly url = signal('');
  protected readonly user = signal('');
  protected readonly mdp = signal('');
  protected readonly phrase = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  protected async go(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    let found: FoundCarnet[] = [];
    try {
      const account = { url: normalizeServerUrl(this.url()), username: this.user().trim(), password: this.mdp() };
      found = await findRecoverable(new WebDavClient(account), this.phrase());
      // Mot de passe vérifié : on peut créer le coffre de ce téléphone (nouvelle clé de secours à noter).
      const words = await this.vault.create();
      await this.sync.restore(account, found);
      this.onboarding.words.set(words);
      this.mdp.set('');
      this.phrase.set('');
      await this.router.navigateByUrl('/creer/cle', { replaceUrl: true });
    } catch (e) {
      console.warn(e);
      found.forEach((f) => f.carnetKey.fill(0));
      this.error.set(this.message(e));
    } finally {
      this.busy.set(false);
    }
  }

  private message(e: unknown): string {
    if (e instanceof WrongPassphraseError || e instanceof NoRecoveryError) return e.message;
    if (e instanceof WebDavError && (e.status === 401 || e.status === 403)) return TEXTES.mdpServeur;
    if (e instanceof TypeError) return TEXTES.injoignable;
    return e instanceof Error && !/^Serveur \(/.test(e.message) ? e.message : TEXTES.erreur;
  }
}
