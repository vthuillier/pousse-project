// Synchronisation du carnet de l'enfant affiché : connexion à Google Drive, état, espace de stockage,
// invitation de l'autre parent (partage du dossier + QR code de la clé), arrêt sur ce téléphone.
import { CompagnonComponent } from '../../shared/compagnon';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AlertTriangle, Check, Cloud, CloudOff, QrCode, RefreshCw, Server, Share2 } from 'lucide';
import QRCode from 'qrcode';
import { CarnetService } from '../../core/services';
import { passphraseProblem } from '../../sync/recovery';
import { ChildSync, SyncService } from '../../sync/sync.service';
import { ConfirmSheetComponent } from '../../shared/confirm-sheet';
import { IconComponent } from '../../shared/icon';
import { PageHeaderComponent } from '../../shared/page-header';
import { ToastService } from '../../shared/toast';

const TEXTES = {
  titre: 'Synchronisation',
  pour: (prenom: string) => `Carnet de ${prenom}`,
  indisponible: 'Google Drive est disponible dans l’app Android.',
  introTitre: 'Partager le carnet entre vos téléphones',
  intro: [
    'Le carnet est chiffré sur ce téléphone avant de partir dans votre Google Drive ou sur le serveur de la famille.',
    'Le stockage ne voit que des fichiers illisibles, et Pousse n’y a jamais accès.',
    'L’app continue de fonctionner sans connexion : les saisies partent dès que le réseau revient.',
  ],
  connecter: 'Connecter Google Drive',
  ou: 'ou',
  serveurBouton: 'Utiliser le serveur de la famille',
  serveurTitre: 'Serveur de la famille',
  serveurAide: 'Un serveur Pousse que vous hébergez vous-même. Les identifiants sont donnés à l’installation.',
  serveurGuide: 'Installer un serveur : voir docs/auto-hebergement.md dans le dépôt de Pousse.',
  serveurUrl: 'Adresse du serveur',
  serveurUser: 'Identifiant',
  serveurMdp: 'Mot de passe',
  serveurConnecter: 'Connecter le serveur',
  serveurCompte: (a: string) => `Serveur : ${a}`,
  recupTitre: 'Mot de passe de récupération',
  recupAide: 'Sans lui, un téléphone perdu et des mots de secours perdus veulent dire un carnet perdu. Avec lui, réinstaller Pousse puis « J’ai déjà un carnet sur mon serveur » suffit.',
  recupFait: (quand: string) => `Défini ${quand}. Vous pouvez le changer ci-dessous.`,
  recupAucun: 'Pas encore défini.',
  recupChamp: 'Choisir un mot de passe',
  recupConfirm: 'Le ressaisir',
  recupBouton: 'Enregistrer sur le serveur',
  recupDiff: 'Les deux saisies ne sont pas identiques.',
  recupAvert: 'Il n’est pas récupérable : si vous l’oubliez et perdez vos 6 mots, personne ne pourra rouvrir le carnet, pas même le serveur.',
  recupOk: 'Mot de passe de récupération enregistré',
  serveurNouveauMdp: 'Nouveau mot de passe du serveur',
  serveurEnregistrer: 'Enregistrer',
  espaceServeur: 'Espace sur le serveur',
  etape2Serveur: 'Lui montrer ce QR code, en face à face',
  qrAvertissementServeur:
    'Ce code contient la clé du carnet et le mot de passe du serveur. Montrez-le seulement en face à face : ne le photographiez pas, ne l’envoyez pas par message.',
  connexion: 'Connexion…',
  invitationRecue: 'Vous avez reçu une invitation ?',
  rejoindre: 'Rejoindre un carnet partagé',
  etat: 'État',
  aJour: 'À jour',
  enCours: 'Synchronisation…',
  jamais: 'Pas encore synchronisé',
  derniere: (quand: string) => `Dernière synchronisation ${quand}`,
  compte: (email: string) => `Compte Google : ${email}`,
  maintenant: 'Synchroniser maintenant',
  reconnecter: 'Se reconnecter à Google',
  espace: 'Espace Google Drive',
  espaceUtilise: (used: string, total: string) => `${used} utilisés sur ${total}`,
  presquePlein: (pct: number) =>
    `Le stockage Google Drive est presque plein (${pct} %). Libérez de la place pour que la synchronisation continue.`,
  inviter: 'Inviter l’autre parent',
  etape1: '1. Partager le dossier avec son compte Google',
  email: 'Adresse Gmail de l’autre parent',
  partager: 'Partager le dossier',
  partage: 'Dossier partagé',
  emailInvalide: 'Saisissez une adresse e-mail valide.',
  etape2: '2. Lui montrer ce QR code, en face à face',
  etape2Aide: 'Sur son téléphone : Réglages, puis « Rejoindre un carnet partagé ».',
  afficherQr: 'Afficher le QR code',
  masquerQr: 'Masquer le QR code',
  qrAlt: 'QR code d’invitation au carnet',
  qrAvertissement:
    'Ce code contient la clé du carnet. Montrez-le seulement en face à face : ne le photographiez pas, ne l’envoyez pas par message.',
  arreter: 'Arrêter la synchronisation sur ce téléphone',
  arreterTitre: 'Arrêter la synchronisation ?',
  arreterTexte:
    'Rien n’est effacé : les données restent sur ce téléphone et dans le dossier Google Drive. L’autre parent garde aussi sa copie.',
  arreterOui: 'Arrêter',
  arrete: 'Synchronisation arrêtée sur ce téléphone',
  erreur: 'L’opération a échoué. Réessayez.',
  annule: 'Connexion Google annulée.',
};

@Component({
  selector: 'app-synchro-page',
  imports: [PageHeaderComponent, IconComponent, RouterLink, ConfirmSheetComponent, CompagnonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page no-nav rise">
      <app-page-header [title]="T.titre" backFallback="/reglages" />
      @if (child(); as c) {
        <p class="muted">{{ T.pour(c.firstName) }}</p>
      }
      @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }

      @if (state(); as s) {
        <section class="card status" aria-labelledby="st-t">
          <h2 id="st-t" class="visually-hidden">{{ T.etat }}</h2>
          <div class="status-row">
            <span class="icon-badge" [class.growth]="s.phase === 'ok' || s.phase === 'syncing'" [class.reminder]="s.phase === 'offline'" [class.health]="isProblem(s)">
              <app-icon [icon]="statusIcon(s)" [class.spin]="s.phase === 'syncing'" />
            </span>
            <span class="grow">
              <span class="title">{{ statusTitle(s) }}</span>
              @if (s.error) { <span class="sub">{{ s.error }}</span> }
              @else { <span class="sub">{{ s.config.lastSyncAt ? T.derniere(ago(s.config.lastSyncAt)) : T.jamais }}</span> }
            </span>
          </div>
          @if (s.config.account) { <p class="small muted">{{ s.config.provider === 'webdav' ? T.serveurCompte(s.config.account) : T.compte(s.config.account) }}</p> }
          @if (s.config.provider === 'webdav' && s.phase === 'needs-auth') {
            <form class="step" (submit)="$event.preventDefault(); savePassword()">
              <label for="srv-new" class="label">{{ T.serveurNouveauMdp }}</label>
              <input id="srv-new" class="input" type="password" autocomplete="off" [value]="srvPass()" (input)="srvPass.set($any($event.target).value)" />
              <button type="submit" class="btn block" [disabled]="busy() || !srvPass()">{{ T.serveurEnregistrer }}</button>
            </form>
          } @else {
            <button type="button" class="btn block secondary" [disabled]="busy() || s.phase === 'syncing'" (click)="syncNow()">
              <app-icon [icon]="RefreshCw" /> {{ s.phase === 'needs-auth' ? T.reconnecter : T.maintenant }}
            </button>
          }
        </section>

        @if (s.config.quota; as q) {
          <section class="card" aria-labelledby="q-t">
            <h2 id="q-t" class="sec">{{ s.config.provider === 'webdav' ? T.espaceServeur : T.espace }}</h2>
            @if (q.total) {
              <div class="meter" role="meter" [attr.aria-valuenow]="pct(q.used, q.total)" aria-valuemin="0" aria-valuemax="100" [attr.aria-label]="T.espace">
                <span [style.width.%]="pct(q.used, q.total)" [class.full]="s.nearlyFull"></span>
              </div>
              <p class="small muted">{{ T.espaceUtilise(size(q.used), size(q.total)) }}</p>
            } @else {
              <p class="small muted">{{ size(q.used) }}</p>
            }
            @if (s.nearlyFull) { <p class="notice warn" role="alert"><app-icon [icon]="AlertTriangle" /> {{ T.presquePlein(pct(q.used, q.total ?? q.used)) }}</p> }
          </section>
        }

        @if (s.config.provider === 'webdav') {
          <section class="card recup" aria-labelledby="rc-t">
            <h2 id="rc-t" class="sec">{{ T.recupTitre }}</h2>
            <p class="small muted">{{ T.recupAide }}</p>
            <p class="small"><strong>{{ s.config.recoveryAt ? T.recupFait(ago(s.config.recoveryAt)) : T.recupAucun }}</strong></p>
            <form class="step" (submit)="$event.preventDefault(); saveRecovery()">
              <label for="rc-1" class="label">{{ T.recupChamp }}</label>
              <input id="rc-1" class="input" type="password" autocomplete="new-password" [value]="rc1()" (input)="rc1.set($any($event.target).value)" />
              <label for="rc-2" class="label">{{ T.recupConfirm }}</label>
              <input id="rc-2" class="input" type="password" autocomplete="new-password" [value]="rc2()" (input)="rc2.set($any($event.target).value)" />
              <p class="notice warn small">{{ T.recupAvert }}</p>
              <button type="submit" class="btn block" [disabled]="busy() || !rc1() || !rc2()">{{ T.recupBouton }}</button>
            </form>
          </section>
        }

        <section class="card invite" aria-labelledby="inv-t">
          <h2 id="inv-t" class="sec">{{ T.inviter }}</h2>
          @if (s.config.provider === 'gdrive') {
          <form class="step" (submit)="$event.preventDefault(); share()">
            <label for="inv-email" class="label">{{ T.etape1 }}</label>
            <input id="inv-email" class="input" type="email" inputmode="email" autocomplete="off" autocapitalize="none" [placeholder]="T.email" [attr.aria-label]="T.email" [value]="email()" (input)="email.set($any($event.target).value)" />
            <button type="submit" class="btn small outline" [disabled]="busy() || !email()">
              <app-icon [icon]="shared() ? Check : Share2" /> {{ shared() ? T.partage : T.partager }}
            </button>
          </form>
          }
          <div class="step">
            <p class="label">{{ s.config.provider === 'webdav' ? T.etape2Serveur : T.etape2 }}</p>
            <p class="small muted">{{ T.etape2Aide }}</p>
            @if (qr(); as url) {
              <p class="notice warn">{{ s.config.provider === 'webdav' ? T.qrAvertissementServeur : T.qrAvertissement }}</p>
              <img class="qr" [src]="url" [alt]="T.qrAlt" width="260" height="260" />
              <button type="button" class="btn small outline" (click)="qr.set(null)">{{ T.masquerQr }}</button>
            } @else {
              <button type="button" class="btn small" [disabled]="busy()" (click)="showQr()"><app-icon [icon]="QrCode" /> {{ T.afficherQr }}</button>
            }
          </div>
        </section>

        <button type="button" class="btn block outline danger-text" (click)="confirmStop.set(true)">{{ T.arreter }}</button>
      } @else {
        <section class="card intro" aria-labelledby="in-t">
          <app-compagnon class="intro-art" pose="nuage" [width]="150" />
          <h2 id="in-t">{{ T.introTitre }}</h2>
          <ul>
            @for (l of T.intro; track l) { <li>{{ l }}</li> }
          </ul>
          @if (sync.available) {
            <button type="button" class="btn block" [disabled]="busy() || !child()" (click)="connect()">{{ busy() ? T.connexion : T.connecter }}</button>
          } @else {
            <p class="small muted">{{ T.indisponible }}</p>
          }
          @if (!serverForm()) {
            <button type="button" class="btn block outline" [disabled]="busy()" (click)="serverForm.set(true)"><app-icon [icon]="Server" /> {{ T.serveurBouton }}</button>
          }
        </section>
        @if (serverForm()) {
          <form class="card server rise" aria-labelledby="srv-t" (submit)="$event.preventDefault(); connectServer()">
            <h2 id="srv-t" class="sec">{{ T.serveurTitre }}</h2>
            <p class="small muted">{{ T.serveurAide }}</p>
            <label for="srv-url" class="label">{{ T.serveurUrl }}</label>
            <input id="srv-url" class="input" type="url" inputmode="url" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="https://pousse.exemple.fr" [value]="srvUrl()" (input)="srvUrl.set($any($event.target).value)" />
            <label for="srv-user" class="label">{{ T.serveurUser }}</label>
            <input id="srv-user" class="input" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" [value]="srvUser()" (input)="srvUser.set($any($event.target).value)" />
            <label for="srv-pass" class="label">{{ T.serveurMdp }}</label>
            <input id="srv-pass" class="input" type="password" autocomplete="off" [value]="srvPass()" (input)="srvPass.set($any($event.target).value)" />
            <button type="submit" class="btn block" [disabled]="busy() || !child() || !srvUrl() || !srvUser() || !srvPass()">{{ busy() ? T.connexion : T.serveurConnecter }}</button>
            <p class="small muted">{{ T.serveurGuide }}</p>
          </form>
        }
        <p class="center small muted">{{ T.invitationRecue }} <a routerLink="/rejoindre">{{ T.rejoindre }}</a></p>
      }

      <app-confirm-sheet [open]="confirmStop()" [title]="T.arreterTitre" [message]="T.arreterTexte" [confirmLabel]="T.arreterOui" [danger]="true" (confirmed)="stop()" (cancelled)="confirmStop.set(false)" />
    </main>
  `,
  styles: `
    .status { display: flex; flex-direction: column; gap: var(--s-md); }
    .status-row { display: flex; align-items: center; gap: var(--s-md); }
    .grow { display: flex; flex-direction: column; min-width: 0; flex: 1; }
    .title { font-weight: 800; }
    .sub { font-size: var(--fs-small); color: var(--ink-muted); }
    .sec { font-family: var(--font-body); font-size: var(--fs-body); font-weight: 800; margin-bottom: var(--s-sm); }
    .spin { display: inline-flex; animation: spin 1.2s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    .meter { height: 10px; border-radius: 5px; background: var(--border-soft); overflow: hidden; margin-bottom: 6px; }
    .meter span { display: block; height: 100%; border-radius: 5px; background: var(--growth); transition: width 600ms var(--ease-out); }
    .meter span.full { background: var(--health); }
    .notice app-icon { flex: none; font-size: 18px; }
    .invite { display: flex; flex-direction: column; gap: var(--s-lg); }
    .step { display: flex; flex-direction: column; gap: var(--s-sm); align-items: flex-start; }
    .step .input { width: 100%; }
    .qr { align-self: center; width: 260px; height: 260px; border-radius: 16px; background: #fff; padding: 8px; border: 1px solid var(--border-soft); animation: pop 520ms var(--ease-spring) backwards; }
    .step .btn.small:last-child { align-self: stretch; }
    .intro-art { align-self: center; }
    .recup { display: flex; flex-direction: column; gap: var(--s-sm); }
    .server { display: flex; flex-direction: column; gap: var(--s-sm); }
    .server .btn { margin-top: var(--s-sm); }
    .intro { display: flex; flex-direction: column; align-items: flex-start; gap: var(--s-md); }
    .intro ul { margin: 0; padding-left: 1.1em; display: flex; flex-direction: column; gap: 6px; color: var(--ink-muted); }
    .icon-badge.big { width: 56px; height: 56px; font-size: 28px; border-radius: 18px; }
    .center { text-align: center; }
    .danger-text { color: var(--health-text); }
  `,
})
export class SynchroPage {
  protected readonly T = TEXTES;
  protected readonly Cloud = Cloud;
  protected readonly Server = Server;
  protected readonly serverForm = signal(false);
  protected readonly srvUrl = signal('');
  protected readonly srvUser = signal('');
  protected readonly srvPass = signal('');
  protected readonly rc1 = signal('');
  protected readonly rc2 = signal('');
  protected readonly RefreshCw = RefreshCw;
  protected readonly QrCode = QrCode;
  protected readonly Share2 = Share2;
  protected readonly Check = Check;
  protected readonly AlertTriangle = AlertTriangle;
  protected readonly sync = inject(SyncService);
  private readonly carnet = inject(CarnetService);
  private readonly toast = inject(ToastService);

  protected readonly child = this.carnet.currentChild;
  protected readonly state = this.sync.current;
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly email = signal('');
  protected readonly shared = signal(false);
  protected readonly qr = signal<string | null>(null);
  protected readonly confirmStop = signal(false);
  private readonly childId = computed(() => this.child()?.id ?? null);

  protected statusIcon(s: ChildSync) {
    if (s.phase === 'syncing') return RefreshCw;
    if (s.phase === 'ok') return Check;
    if (s.phase === 'offline' || s.phase === 'stopped') return CloudOff;
    return AlertTriangle;
  }
  protected statusTitle(s: ChildSync): string {
    if (s.phase === 'syncing') return TEXTES.enCours;
    if (s.phase === 'ok') return TEXTES.aJour;
    return s.error ?? TEXTES.erreur;
  }
  protected isProblem(s: ChildSync): boolean {
    return s.phase === 'error' || s.phase === 'needs-auth' || s.phase === 'stopped';
  }

  protected pct(used: number, total: number): number {
    return total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
  }
  protected size(bytes: number): string {
    const units = ['octets', 'Ko', 'Mo', 'Go', 'To'];
    let v = bytes;
    let i = 0;
    while (v >= 1024 && i < units.length - 1) {
      v /= 1024;
      i++;
    }
    return `${v.toLocaleString('fr-FR', { maximumFractionDigits: v < 10 && i > 0 ? 1 : 0 })} ${units[i]}`;
  }
  protected ago(iso: string): string {
    const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (min < 1) return 'à l’instant';
    if (min < 60) return `il y a ${min} min`;
    const h = Math.round(min / 60);
    if (h < 24) return `il y a ${h} h`;
    return `le ${new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`;
  }

  protected connect(): Promise<void> {
    return this.act(async (id) => this.sync.connect(id));
  }
  protected connectServer(): Promise<void> {
    return this.act(async (id) => {
      await this.sync.connectServer(id, { url: this.srvUrl(), username: this.srvUser(), password: this.srvPass() });
      this.srvPass.set('');
      this.serverForm.set(false);
    });
  }
  protected saveRecovery(): Promise<void> {
    const p = this.rc1();
    if (p !== this.rc2()) return Promise.resolve(void this.error.set(TEXTES.recupDiff));
    const problem = passphraseProblem(p);
    if (problem) return Promise.resolve(void this.error.set(problem));
    return this.act(async (id) => {
      await this.sync.setRecovery(id, p);
      this.rc1.set('');
      this.rc2.set('');
      this.toast.show(TEXTES.recupOk);
    });
  }
  protected savePassword(): Promise<void> {
    return this.act(async (id) => {
      await this.sync.updateServerPassword(id, this.srvPass());
      this.srvPass.set('');
    });
  }
  protected syncNow(): Promise<void> {
    return this.act(async (id) => this.sync.syncNow(id));
  }
  protected share(): Promise<void> {
    const email = this.email().trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return Promise.resolve(void this.error.set(TEXTES.emailInvalide));
    return this.act(async (id) => {
      await this.sync.share(id, email);
      this.shared.set(true);
    });
  }
  protected showQr(): Promise<void> {
    return this.act(async (id) => {
      const code = await this.sync.invitation(id);
      this.qr.set(await QRCode.toDataURL(code, { errorCorrectionLevel: 'M', width: 520, margin: 1 }));
    });
  }
  protected async stop(): Promise<void> {
    this.confirmStop.set(false);
    await this.act(async (id) => {
      await this.sync.stop(id);
      this.qr.set(null);
      this.toast.show(TEXTES.arrete);
    });
  }

  private async act(fn: (childId: string) => Promise<void>): Promise<void> {
    const id = this.childId();
    if (!id || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await fn(id);
    } catch (e) {
      console.warn(e);
      const msg = e instanceof Error ? e.message : '';
      this.error.set(/code 16|annul/i.test(msg) ? TEXTES.annule : msg && !/^(Google Drive|Serveur) \(/.test(msg) ? msg : TEXTES.erreur);
    } finally {
      this.busy.set(false);
    }
  }
}
