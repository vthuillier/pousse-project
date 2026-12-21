// Rejoindre un carnet partagé : scan du QR code montré par l'autre parent, connexion Google,
// désignation du dossier dans le sélecteur Google, puis reconstruction du carnet sur ce téléphone.
import { CompagnonComponent } from '../../shared/compagnon';
import { ChangeDetectionStrategy, Component, ElementRef, inject, OnDestroy, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { Camera, FolderOpen, Keyboard } from 'lucide';
import { CarnetService } from '../../core/services';
import { SyncService } from '../../sync/sync.service';
import { IconComponent } from '../../shared/icon';
import { PageHeaderComponent } from '../../shared/page-header';
import { scanQr } from '../../shared/qr-scanner';
import { ToastService } from '../../shared/toast';

const TEXTES = {
  titre: 'Rejoindre un carnet',
  intro: 'Sur le téléphone de l’autre parent : Réglages, « Synchroniser et inviter l’autre parent », puis « Afficher le QR code ».',
  indisponible: 'Rejoindre un carnet sur Google Drive est possible dans l’app Android.',
  scanner: 'Scanner le QR code',
  arreterScan: 'Arrêter la caméra',
  cadrer: 'Cadrez le QR code affiché sur l’autre téléphone.',
  saisir: 'Saisir le code à la place',
  code: 'Code d’invitation',
  valider: 'Valider le code',
  etape2: 'Choisir le dossier du carnet',
  etape2Serveur: 'Télécharger le carnet',
  etape2ServeurTexte: (hote: string) => `Le carnet est sur le serveur de la famille (${hote}). Rien à choisir : il suffit de continuer.`,
  continuerServeur: 'Continuer',
  etape2Texte: (nom: string) =>
    `Google va vous demander de choisir un dossier. Choisissez « ${nom} » : c’est le seul que Pousse pourra lire.`,
  continuer: 'Continuer avec Google',
  telechargement: 'Téléchargement du carnet…',
  bienvenue: (prenom: string) => `Carnet de ${prenom} ajouté`,
  cameraRefusee: 'La caméra est indisponible. Saisissez le code à la place.',
  annule: 'Connexion Google annulée.',
  erreur: 'Impossible de rejoindre ce carnet. Réessayez.',
};

@Component({
  selector: 'app-rejoindre-page',
  imports: [PageHeaderComponent, IconComponent, CompagnonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page no-nav rise">
      <app-page-header [title]="T.titre" backFallback="/reglages" />
      @if (!sync.available && !server()) { <p class="notice">{{ T.indisponible }}</p> }
      @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }

      @if (!code()) {
        @if (!scanning()) { <app-compagnon pose="partage" [width]="160" /> }
        <p class="muted">{{ T.intro }}</p>
        @if (scanning()) {
          <div class="viewfinder">
            <video #video playsinline muted></video>
            <span class="frame" aria-hidden="true"></span>
          </div>
          <p class="small muted center">{{ T.cadrer }}</p>
          <button type="button" class="btn block outline" (click)="stopScan()">{{ T.arreterScan }}</button>
        } @else {
          <button type="button" class="btn block" (click)="scan()"><app-icon [icon]="Camera" /> {{ T.scanner }}</button>
        }
        <details class="manual">
          <summary><app-icon [icon]="Keyboard" /> {{ T.saisir }}</summary>
          <form (submit)="$event.preventDefault(); accept(manual())">
            <label for="code" class="visually-hidden">{{ T.code }}</label>
            <textarea id="code" class="input" rows="3" autocomplete="off" autocapitalize="none" spellcheck="false" [placeholder]="T.code" [value]="manual()" (input)="manual.set($any($event.target).value)"></textarea>
            <button type="submit" class="btn block secondary" [disabled]="!manual().trim()">{{ T.valider }}</button>
          </form>
        </details>
      } @else {
        <section class="card step" aria-labelledby="e2">
          <span class="icon-badge growth"><app-icon [icon]="FolderOpen" /></span>
          @if (server(); as hote) {
            <h2 id="e2">{{ T.etape2Serveur }}</h2>
            <p class="muted">{{ T.etape2ServeurTexte(hote) }}</p>
            <button type="button" class="btn block" [disabled]="busy()" (click)="join()">{{ busy() ? T.telechargement : T.continuerServeur }}</button>
          } @else {
            <h2 id="e2">{{ T.etape2 }}</h2>
            <p class="muted">{{ T.etape2Texte(folder()) }}</p>
            <button type="button" class="btn block" [disabled]="busy() || !sync.available" (click)="join()">{{ busy() ? T.telechargement : T.continuer }}</button>
          }
        </section>
      }
    </main>
  `,
  styles: `
    .viewfinder { position: relative; border-radius: var(--r-card); overflow: hidden; background: #000; aspect-ratio: 1; }
    .viewfinder video { width: 100%; height: 100%; object-fit: cover; display: block; }
    .frame { position: absolute; inset: 18%; border: 3px solid rgb(255 255 255 / 85%); border-radius: 24px; animation: breathe 1.8s ease-in-out infinite alternate; }
    @keyframes breathe { to { inset: 16%; border-color: #fff; } }
    .center { text-align: center; }
    .manual summary { display: flex; align-items: center; gap: var(--s-sm); min-height: var(--touch-min); font-weight: 800; cursor: pointer; color: var(--action-on-tint); }
    .manual form { display: flex; flex-direction: column; gap: var(--s-md); margin-top: var(--s-sm); }
    .step { display: flex; flex-direction: column; gap: var(--s-md); align-items: flex-start; }
  `,
})
export class RejoindrePage implements OnDestroy {
  protected readonly T = TEXTES;
  protected readonly Camera = Camera;
  protected readonly Keyboard = Keyboard;
  protected readonly FolderOpen = FolderOpen;
  protected readonly sync = inject(SyncService);
  private readonly carnet = inject(CarnetService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly video = viewChild<ElementRef<HTMLVideoElement>>('video');

  protected readonly code = signal<string | null>(null);
  protected readonly folder = signal('');
  protected readonly server = signal<string | null>(null);
  protected readonly manual = signal('');
  protected readonly scanning = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  private abort: AbortController | null = null;

  protected async scan(): Promise<void> {
    this.error.set('');
    this.scanning.set(true);
    this.abort = new AbortController();
    await new Promise((r) => setTimeout(r)); // laisse la balise <video> apparaître
    const video = this.video()?.nativeElement;
    if (!video) return this.stopScan();
    try {
      const text = await scanQr(video, this.abort.signal);
      this.scanning.set(false);
      await this.accept(text);
    } catch (e) {
      if (this.abort?.signal.aborted) return;
      console.warn(e);
      this.error.set(TEXTES.cameraRefusee);
      this.scanning.set(false);
    }
  }

  protected stopScan(): void {
    this.abort?.abort();
    this.scanning.set(false);
  }

  protected async accept(text: string): Promise<void> {
    this.error.set('');
    try {
      const info = await this.sync.folderNameOf(text);
      this.folder.set(info.folder);
      this.server.set(info.server);
      this.code.set(text.trim());
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : TEXTES.erreur);
    }
  }

  protected async join(): Promise<void> {
    const code = this.code();
    if (!code || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const childId = await this.sync.join(code);
      const name = this.carnet.children().find((c) => c.id === childId)?.firstName ?? '';
      this.toast.show(TEXTES.bienvenue(name));
      await this.router.navigateByUrl('/accueil', { replaceUrl: true });
    } catch (e) {
      console.warn(e);
      const msg = e instanceof Error ? e.message : '';
      this.error.set(/code 16|annul/i.test(msg) ? TEXTES.annule : msg && !/^(Google Drive|Serveur) \(/.test(msg) ? msg : TEXTES.erreur);
    } finally {
      this.busy.set(false);
    }
  }

  ngOnDestroy(): void {
    this.abort?.abort();
  }
}
