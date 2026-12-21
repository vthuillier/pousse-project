// Premier lancement, après « Bienvenue » : où garder le carnet ? Ce téléphone seul, Google Drive, ou le serveur
// de la famille. Le choix n'est pas définitif : tout se change ensuite dans Réglages › Synchronisation.
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { Cloud, Server, Smartphone } from 'lucide';
import { VaultService } from '../../core/services';
import { CompagnonComponent } from '../../shared/compagnon';
import { IconComponent } from '../../shared/icon';
import { OnboardingState } from '../../shared/onboarding-state';
import { PageHeaderComponent } from '../../shared/page-header';
import { PendingStorage, StorageChoice } from '../../shared/pending-storage';
import { AdminClient, AdminError, sameOriginServer, type NewAccount } from '../../sync/admin';
import { normalizeServerUrl, WebDavClient, WebDavError, WebDavStorage, type WebDavAccount } from '../../sync/webdav';

const TEXTES = {
  titre: 'Où garder le carnet ?',
  intro: 'Dans tous les cas, le carnet est chiffré sur ce téléphone avant d’en sortir. Vous pourrez changer plus tard.',
  local: 'Seulement sur ce téléphone',
  localWeb: 'Seulement dans ce navigateur',
  localAide: 'Rien ne part, aucun compte. Pas de partage avec l’autre parent.',
  serveurWebAide: 'Le carnet est enregistré sur votre serveur dès que vous saisissez, chiffré. Partage avec l’autre parent, et carnet récupérable depuis n’importe quel navigateur.',
  drive: 'Mon Google Drive',
  driveAide: 'Partage avec l’autre parent par votre compte Google. Google ne voit que des fichiers illisibles.',
  serveur: 'Mon serveur Pousse',
  serveurAide: 'Un serveur que vous hébergez. Partage avec l’autre parent, et carnet récupérable après réinstallation.',
  url: 'Adresse du serveur',
  user: 'Identifiant',
  mdp: 'Mot de passe',
  guide: 'Pas encore de serveur ? Le guide d’installation est dans docs/auto-hebergement.md, dans le dépôt de Pousse.',
  deja: 'J’ai déjà un carnet sur ce serveur',
  continuer: 'Continuer',
  verifierServeur: 'Vérifier le serveur',
  changerAdresse: 'Changer d’adresse',
  neuf: 'Ce serveur est neuf. Créez le compte administrateur : c’est vous qui inviterez ensuite les autres familles.',
  codeInstall: 'Code d’installation',
  codeInstallAide: 'Affiché à la fin de l’installation du serveur (et dans le dossier « etat » du serveur). Il ne sert qu’une fois.',
  nomCompte: 'Nom du compte (minuscules, chiffres, tirets)',
  jaiInvitation: 'J’ai un code d’invitation',
  jaiCompte: 'J’ai déjà un compte',
  codeInvit: 'Code d’invitation',
  invitAide: 'Donné par la personne qui gère le serveur. Il ne sert qu’une fois et expire au bout de 7 jours.',
  creerCompte: 'Créer mon compte',
  compteCree: 'Compte créé. Il est gardé dans l’app : rien à retenir.',
  codeRefuse: 'Ce code est incorrect, déjà utilisé ou expiré.',
  trop: 'Trop d’essais. Réessayez dans quelques minutes.',
  existants: 'Ce serveur contient déjà un carnet. Voulez-vous le retrouver, ou en créer un nouveau ?',
  retrouver: 'Retrouver mon carnet',
  nouveau: 'Créer un nouveau carnet',
  verification: 'Vérification…',
  mdpRefuse: 'Le serveur refuse cet identifiant ou ce mot de passe.',
  injoignable: 'Le serveur ne répond pas. Vérifiez l’adresse et la connexion.',
  erreur: 'Impossible de continuer. Réessayez.',
};

@Component({
  selector: 'app-stockage-page',
  imports: [PageHeaderComponent, IconComponent, CompagnonComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page no-nav rise">
      <app-page-header [title]="T.titre" backFallback="/bienvenue" />
      <app-compagnon pose="nuage" [width]="120" />
      <p class="muted">{{ T.intro }}</p>
      @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }
      @if (existing()) {
        <section class="card existing rise" role="alert">
          <p><strong>{{ T.existants }}</strong></p>
          <a class="btn block" routerLink="/connexion">{{ T.retrouver }}</a>
          <button type="button" class="btn block outline" [disabled]="busy()" (click)="next(true)">{{ T.nouveau }}</button>
        </section>
      }

      <div class="choices" role="radiogroup" [attr.aria-label]="T.titre">
        <button type="button" class="choice" role="radio" [attr.aria-checked]="choice() === 'server'" [class.on]="choice() === 'server'" (click)="pick('server')">
          <span class="icon-badge growth"><app-icon [icon]="Server" /></span>
          <span class="grow"><span class="title">{{ T.serveur }}</span><span class="sub">{{ web ? T.serveurWebAide : T.serveurAide }}</span></span>
        </button>
        @if (choice() === 'server') {
          <form class="card form rise" (submit)="$event.preventDefault(); next()">
            <label for="s-url" class="label">{{ T.url }}</label>
            <input id="s-url" class="input" type="url" inputmode="url" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="https://pousse.exemple.fr" [value]="url()" [readOnly]="step() !== 'url'" (input)="url.set($any($event.target).value)" />
            @switch (step()) {
              @case ('url') {
                <p class="small muted">{{ T.guide }}</p>
              }
              @case ('amorcer') {
                <p class="notice">{{ T.neuf }}</p>
                <label for="s-code" class="label">{{ T.codeInstall }}</label>
                <input id="s-code" class="input code" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX" [value]="code()" (input)="code.set($any($event.target).value)" />
                <p class="small muted">{{ T.codeInstallAide }}</p>
                <label for="s-nom" class="label">{{ T.nomCompte }}</label>
                <input id="s-nom" class="input" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" [value]="nom()" (input)="nom.set($any($event.target).value)" />
              }
              @case ('invitation') {
                <label for="s-code" class="label">{{ T.codeInvit }}</label>
                <input id="s-code" class="input code" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX" [value]="code()" (input)="code.set($any($event.target).value)" />
                <p class="small muted">{{ T.invitAide }}</p>
                <label for="s-nom" class="label">{{ T.nomCompte }}</label>
                <input id="s-nom" class="input" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" [value]="nom()" (input)="nom.set($any($event.target).value)" />
                <button type="button" class="deja" (click)="step.set('connexion')">{{ T.jaiCompte }}</button>
              }
              @case ('connexion') {
                <label for="s-user" class="label">{{ T.user }}</label>
                <input id="s-user" class="input" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" [value]="user()" (input)="user.set($any($event.target).value)" />
                <label for="s-mdp" class="label">{{ T.mdp }}</label>
                <input id="s-mdp" class="input" type="password" autocomplete="off" [value]="mdp()" (input)="mdp.set($any($event.target).value)" />
                @if (canRegister()) { <button type="button" class="deja" (click)="step.set('invitation')">{{ T.jaiInvitation }}</button> }
                <a class="deja" routerLink="/connexion">{{ T.deja }}</a>
              }
            }
            @if (step() !== 'url') { <button type="button" class="deja" (click)="resetServer()">{{ T.changerAdresse }}</button> }
          </form>
        }
        @if (!web) {
          <button type="button" class="choice" role="radio" [attr.aria-checked]="choice() === 'drive'" [class.on]="choice() === 'drive'" (click)="pick('drive')">
            <span class="icon-badge action"><app-icon [icon]="Cloud" /></span>
            <span class="grow"><span class="title">{{ T.drive }}</span><span class="sub">{{ T.driveAide }}</span></span>
          </button>
        }
        <button type="button" class="choice" role="radio" [attr.aria-checked]="choice() === 'local'" [class.on]="choice() === 'local'" (click)="pick('local')">
          <span class="icon-badge memory"><app-icon [icon]="Smartphone" /></span>
          <span class="grow"><span class="title">{{ web ? T.localWeb : T.local }}</span><span class="sub">{{ T.localAide }}</span></span>
        </button>
      </div>

      <button type="button" class="btn block" [disabled]="busy() || !ready()" (click)="next()">{{ busy() ? T.verification : mainLabel() }}</button>
    </main>
  `,
  styles: `
    app-compagnon { align-self: center; }
    .choices { display: flex; flex-direction: column; gap: var(--s-md); }
    .choice {
      display: flex; align-items: center; gap: var(--s-md); text-align: left; width: 100%; min-height: 64px;
      padding: var(--s-md); border-radius: var(--r-card); background: var(--surface); border: 2px solid var(--border-soft);
      box-shadow: var(--shadow-card); cursor: pointer; font: inherit; color: inherit; transition: border-color 200ms var(--ease-out), transform 200ms var(--ease-spring);
    }
    .choice:active { transform: scale(0.985); }
    .choice.on { border-color: var(--action); }
    .grow { display: flex; flex-direction: column; flex: 1; min-width: 0; }
    .title { font-weight: 800; }
    .sub { font-size: var(--fs-small); color: var(--ink-muted); }
    .existing { display: flex; flex-direction: column; gap: var(--s-md); }
    .form { display: flex; flex-direction: column; gap: var(--s-sm); }
    .deja { min-height: 44px; display: inline-flex; align-items: center; font-weight: 700; background: none; border: 0; padding: 0; color: var(--action-on-tint); font: inherit; font-weight: 700; cursor: pointer; text-align: left; }
    .code { font-family: ui-monospace, monospace; letter-spacing: 0.08em; text-transform: uppercase; }
  `,
})
export class StockagePage {
  protected readonly T = TEXTES;
  protected readonly Server = Server;
  protected readonly Cloud = Cloud;
  protected readonly Smartphone = Smartphone;
  /** Navigateur (version web servie par le serveur) : pas de Drive, le serveur est le choix naturel. */
  protected readonly web = !Capacitor.isNativePlatform();
  private readonly route = inject(ActivatedRoute);
  private readonly vault = inject(VaultService);
  private readonly router = inject(Router);
  private readonly onboarding = inject(OnboardingState);
  private readonly pending = inject(PendingStorage);
  protected readonly choice = signal<StorageChoice | null>(null);
  protected readonly url = signal('');
  protected readonly user = signal('');
  protected readonly mdp = signal('');
  protected readonly code = signal('');
  protected readonly nom = signal('');
  /** Étape du formulaire serveur : adresse, puis selon l'état du serveur (neuf, invitation ou connexion). */
  protected readonly step = signal<'url' | 'amorcer' | 'invitation' | 'connexion'>('url');
  /** Le serveur propose l'inscription par invitation (il a un service d'administration). */
  protected readonly canRegister = signal(false);
  /** Compte créé par ce formulaire : gardé pour ne pas perdre un code à usage unique si la suite échoue. */
  private created: WebDavAccount | null = null;
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  /** Le serveur saisi contient déjà un carnet : on propose de le retrouver avant d'en créer un second. */
  protected readonly existing = signal(false);

  constructor() {
    const server = sameOriginServer();
    if (server) this.url.set(server);
    // Lien d'invitation : /app/stockage?invitation=CODE → on arrive directement sur l'inscription.
    const invitation = this.route.snapshot.queryParamMap.get('invitation');
    if (invitation && server) {
      this.code.set(invitation);
      this.choice.set('server');
      this.canRegister.set(true);
      this.step.set('invitation');
    } else if (this.web) {
      // Sur le web, le serveur qui sert l'app est le stockage naturel : on le vérifie tout de suite.
      this.choice.set('server');
      if (server) void this.checkServer();
    }
  }

  protected pick(c: StorageChoice): void {
    this.choice.set(c);
    this.error.set('');
    this.existing.set(false);
  }

  protected mainLabel(): string {
    const c = this.choice();
    if (c !== 'server') return TEXTES.continuer;
    return { url: TEXTES.verifierServeur, amorcer: TEXTES.creerCompte, invitation: TEXTES.creerCompte, connexion: TEXTES.continuer }[this.step()];
  }

  protected resetServer(): void {
    this.step.set('url');
    this.error.set('');
    this.existing.set(false);
    this.created = null;
  }

  protected ready(): boolean {
    const c = this.choice();
    if (c === 'local' || c === 'drive') return true;
    if (c !== 'server' || !this.url()) return false;
    switch (this.step()) {
      case 'url': return true;
      case 'amorcer':
      case 'invitation': return !!this.code() && !!this.nom();
      case 'connexion': return !!this.user() && !!this.mdp();
    }
  }

  /** Demande au serveur s'il est neuf (création du premier administrateur) ou déjà en service. */
  private async checkServer(): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      const state = await new AdminClient(this.url()).state();
      this.canRegister.set(true);
      this.step.set(state.initialise ? 'connexion' : 'amorcer');
    } catch (e) {
      if (e instanceof AdminError || e instanceof SyntaxError) {
        // Serveur plus ancien, sans service d'administration : connexion par identifiant seulement.
        this.canRegister.set(false);
        this.step.set('connexion');
      } else {
        this.error.set(this.message(e));
      }
    } finally {
      this.busy.set(false);
    }
  }

  /** Crée le compte (premier administrateur ou invitation) ou reprend celui déjà créé. */
  private async createAccount(): Promise<WebDavAccount> {
    if (this.created) return this.created;
    const admin = new AdminClient(this.url());
    const made: NewAccount = this.step() === 'amorcer' ? await admin.bootstrap(this.code(), this.nom().trim()) : await admin.register(this.code(), this.nom().trim());
    this.created = { url: normalizeServerUrl(this.url()), username: made.nom, password: made.motDePasse };
    return this.created;
  }

  protected async next(force = false): Promise<void> {
    const c = this.choice();
    if (!c || !this.ready() || this.busy()) return;
    if (c === 'server' && this.step() === 'url') return this.checkServer();
    this.busy.set(true);
    this.error.set('');
    try {
      this.pending.clear();
      if (c === 'server') {
        // Vérifié avant de créer le coffre : une faute de frappe ne laisse rien derrière elle.
        const account: WebDavAccount =
          this.step() === 'connexion'
            ? { url: normalizeServerUrl(this.url()), username: this.user().trim(), password: this.mdp() }
            : await this.createAccount();
        const client = new WebDavClient(account);
        await client.check();
        if (!force && this.step() === 'connexion' && (await this.hasCarnet(client))) {
          this.existing.set(true);
          return;
        }
        this.pending.server.set(account);
        this.mdp.set('');
      }
      this.pending.choice.set(c);
      this.onboarding.words.set(await this.vault.create());
      await this.router.navigateByUrl('/creer/cle', { replaceUrl: true });
    } catch (e) {
      this.pending.clear();
      this.error.set(this.message(e));
    } finally {
      this.busy.set(false);
    }
  }

  /** Un dossier Pousse-Carnet-… avec son manifeste : un dossier vide (reste d'un essai) ne compte pas. */
  private async hasCarnet(client: WebDavClient): Promise<boolean> {
    const folders = ((await client.propfind([])) ?? []).filter((e) => e.collection && e.name.startsWith('Pousse-Carnet-'));
    for (const f of folders) {
      if ((await new WebDavStorage(client, f.name).list('')).some((x) => x.name === 'manifest.enc')) return true;
    }
    return false;
  }

  private message(e: unknown): string {
    if (e instanceof AdminError) return e.status === 429 ? TEXTES.trop : e.status === 403 ? TEXTES.codeRefuse : e.message;
    if (e instanceof WebDavError && (e.status === 401 || e.status === 403)) return TEXTES.mdpRefuse;
    if (e instanceof TypeError) return TEXTES.injoignable;
    return e instanceof Error && !/^Serveur \(/.test(e.message) && this.choice() === 'server' ? e.message : TEXTES.erreur;
  }
}
