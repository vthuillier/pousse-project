// Réglages : enfants, sécurité, export, fiche d'urgence, données de référence, licence, effacement.
import type { ChildProfile } from '../../core/model';
import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Bell, BookOpen, ChevronRight, Cloud, Database, FileDown, FileJson, Fingerprint, Lock, Plus, QrCode, Server, ShieldAlert, Siren, Trash2 } from 'lucide';
import type { IconNode } from 'lucide';
import { CarnetService, VaultService } from '../../core/services';
import { ExportService, PdfService, ReferentielsService } from '../../features/contracts';
import type { ReferentialMeta } from '../../referentiels/types';
import { ChildAvatarComponent } from '../../shared/child-avatar';
import { ConfirmSheetComponent } from '../../shared/confirm-sheet';
import { saveFile } from '../../shared/download';
import { childSubtitle, formatDateFr } from '../../shared/format';
import { IconComponent } from '../../shared/icon';
import { PageHeaderComponent } from '../../shared/page-header';
import { ToastService } from '../../shared/toast';
import { AdminClient } from '../../sync/admin';
import { SyncService } from '../../sync/sync.service';

const TEXTES = {
  titre: 'Réglages',
  enfants: 'Enfants',
  ajouterEnfant: 'Ajouter un enfant',
  modifierProfil: (prenom: string) => `Modifier le profil de ${prenom}`,
  securite: 'Sécurité',
  bio: 'Déverrouillage biométrique',
  bioAide: 'Ouvrir le carnet avec votre empreinte ou votre visage.',
  bioOn: 'Activée',
  bioOff: 'Désactivée',
  bioActiver: 'Activer',
  bioDesactiver: 'Désactiver',
  bioIndispo: 'Impossible de modifier la biométrie sur ce téléphone.',
  bioAbsente: 'Non disponible sur cet appareil',
  verrouiller: 'Verrouiller maintenant',
  donnees: 'Vos données',
  exportJson: 'Exporter le carnet (JSON)',
  exportJsonAide: 'Archive complète, lisible et réutilisable, photos comprises.',
  exportPdf: 'Exporter le carnet en PDF',
  exportPdfAide: 'Carnet complet à lire ou à imprimer, généré sur ce téléphone.',
  urgence: 'Fiche d’urgence',
  urgenceAide: 'PDF à emporter ou à montrer en cas de besoin.',
  indisponible: 'Bientôt disponible',
  exportEnCours: 'Préparation…',
  exportFait: 'Fichier prêt',
  exportErreur: 'L’export a échoué. Réessayez.',
  exportWarn: 'Le fichier exporté n’est plus chiffré : conservez-le avec soin.',
  aPropos: 'À propos des données',
  aProposAide: 'Les références médicales affichées par l’app viennent de sources officielles. Chacune indique sa version, sa date et sa source.',
  aProposVide: 'Informations sur les références indisponibles pour le moment.',
  version: 'Version',
  publie: 'Publié le',
  source: 'Source',
  statutRelu: (par: string) => `Relu${par ? ' par ' + par : ''}`,
  statutNonRelu: 'Non relu par un professionnel',
  statutManquant: 'Référentiel manquant',
  partage: 'Partage et synchronisation',
  rappels: 'Rappels',
  rappelsTitre: 'Notifications de rappel',
  rappelsAide: 'Rendez-vous, vaccins, examens, grossesse : quand et quoi.',
  synchro: 'Synchroniser et inviter l’autre parent',
  admin: 'Mon serveur',
  adminAide: 'Inviter une famille, gérer les comptes',
  synchroAide: 'Avec votre Google Drive, chiffré de bout en bout.',
  rejoindre: 'Rejoindre un carnet partagé',
  rejoindreAide: 'Scanner le QR code affiché sur le téléphone de l’autre parent.',
  confidentialite: 'Confidentialité et licence',
  aucuneDonnee: 'Pousse n’a ni compte, ni serveur, ni publicité, ni outil de mesure d’audience. Rien ne part vers le projet. Avec la synchronisation, seuls des fichiers chiffrés vont vers votre propre stockage.',
  licence: 'Pousse est un logiciel libre, sous licence AGPL v3.',
  effacer: 'Effacer les données de cet appareil',
  effacerAide: 'Supprime le carnet de ce téléphone uniquement. Les autres appareils ne sont pas touchés.',
  effacer1Titre: 'Effacer les données de ce téléphone ?',
  effacer1Texte: 'Le carnet, les photos et les réglages seront supprimés de ce téléphone. Sans export ni clé de secours, ils seront perdus.',
  effacer1Oui: 'Continuer',
  effacer2Titre: 'Dernière confirmation',
  effacer2Texte: 'Cette action est irréversible. Toutes les données de ce téléphone vont être effacées maintenant.',
  effacer2Oui: 'Effacer définitivement',
  effacerErreur: 'L’effacement a échoué. Réessayez.',
  inconnu: 'inconnue',
};

@Component({
  selector: 'app-reglages-page',
  imports: [RouterLink, PageHeaderComponent, IconComponent, ChildAvatarComponent, ConfirmSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page no-nav">
      <app-page-header [title]="T.titre" backFallback="/accueil" />

      <section aria-labelledby="s-enf">
        <h2 id="s-enf" class="sec">{{ T.enfants }}</h2>
        <div class="list">
          @for (c of children(); track c.id) {
            <a class="row-item" routerLink="/enfant" (click)="carnet.selectChild(c.id)" [attr.aria-label]="T.modifierProfil(c.firstName)">
              <app-child-avatar [child]="c" [size]="44" />
              <span class="grow"><span class="title">{{ c.firstName }}</span><span class="sub">{{ age(c) }}</span></span>
              <app-icon [icon]="ChevronRight" />
            </a>
          }
          <a class="row-item" routerLink="/creer/profil"><span class="icon-badge action"><app-icon [icon]="Plus" /></span><span class="grow title">{{ T.ajouterEnfant }}</span></a>
        </div>
      </section>

      <section aria-labelledby="s-par">
        <h2 id="s-par" class="sec">{{ T.partage }}</h2>
        <div class="list">
          <a class="row-item" routerLink="/synchro">
            <span class="icon-badge growth"><app-icon [icon]="Cloud" /></span>
            <span class="grow"><span class="title">{{ T.synchro }}</span><span class="sub">{{ T.synchroAide }}</span></span>
            <app-icon [icon]="ChevronRight" />
          </a>
          @if (isAdmin()) {
            <a class="row-item" routerLink="/administration">
              <span class="icon-badge health"><app-icon [icon]="Server" /></span>
              <span class="grow"><span class="title">{{ T.admin }}</span><span class="sub">{{ T.adminAide }}</span></span>
              <app-icon [icon]="ChevronRight" />
            </a>
          }
          <a class="row-item" routerLink="/rejoindre">
            <span class="icon-badge action"><app-icon [icon]="QrCode" /></span>
            <span class="grow"><span class="title">{{ T.rejoindre }}</span><span class="sub">{{ T.rejoindreAide }}</span></span>
            <app-icon [icon]="ChevronRight" />
          </a>
        </div>
      </section>

      <section aria-labelledby="s-rap">
        <h2 id="s-rap" class="sec">{{ T.rappels }}</h2>
        <div class="list">
          <a class="row-item" routerLink="/rappels">
            <span class="icon-badge reminder"><app-icon [icon]="Bell" /></span>
            <span class="grow"><span class="title">{{ T.rappelsTitre }}</span><span class="sub">{{ T.rappelsAide }}</span></span>
            <app-icon [icon]="ChevronRight" />
          </a>
        </div>
      </section>

      <section aria-labelledby="s-sec">
        <h2 id="s-sec" class="sec">{{ T.securite }}</h2>
        <div class="list">
          <div class="row-item">
            <span class="icon-badge action"><app-icon [icon]="Fingerprint" /></span>
            <span class="grow"><span class="title">{{ T.bio }}</span><span class="sub">@if (bioAvailable() || bioEnabled()) { {{ bioEnabled() ? T.bioOn : T.bioOff }} · {{ T.bioAide }} } @else { {{ T.bioAbsente }} }</span></span>
            @if (bioAvailable() || bioEnabled()) {
              <button type="button" class="btn small" [class.outline]="bioEnabled()" [disabled]="busy()" (click)="toggleBio()">{{ bioEnabled() ? T.bioDesactiver : T.bioActiver }}</button>
            }
          </div>
          @if (bioError()) { <p class="notice danger" role="alert">{{ T.bioIndispo }}</p> }
          <button type="button" class="row-item as-btn" (click)="lock()"><span class="icon-badge action"><app-icon [icon]="Lock" /></span><span class="grow title">{{ T.verrouiller }}</span></button>
        </div>
      </section>

      <section aria-labelledby="s-don">
        <h2 id="s-don" class="sec">{{ T.donnees }}</h2>
        <div class="list">
          <button type="button" class="row-item as-btn" [disabled]="!exporter || exporting() !== ''" (click)="exportJson()">
            <span class="icon-badge action"><app-icon [icon]="FileJson" /></span>
            <span class="grow"><span class="title">{{ T.exportJson }}</span><span class="sub">{{ exporter ? T.exportJsonAide : T.indisponible }}</span></span>
          </button>
          <button type="button" class="row-item as-btn" [disabled]="!pdf || exporting() !== ''" (click)="exportPdf()">
            <span class="icon-badge health"><app-icon [icon]="FileDown" /></span>
            <span class="grow"><span class="title">{{ T.exportPdf }}</span><span class="sub">{{ pdf ? T.exportPdfAide : T.indisponible }}</span></span>
          </button>
          @if (exporting()) { <p class="notice" role="status">{{ T.exportEnCours }}</p> }
          @if (exportMsg()) { <p class="notice" [class.danger]="exportFailed()" role="status">{{ exportMsg() }}</p> }
          <p class="small muted">{{ T.exportWarn }}</p>
          <a class="row-item" routerLink="/urgence">
            <span class="icon-badge health"><app-icon [icon]="Siren" /></span>
            <span class="grow"><span class="title">{{ T.urgence }}</span><span class="sub">{{ T.urgenceAide }}</span></span>
            <app-icon [icon]="ChevronRight" />
          </a>
        </div>
      </section>

      <section aria-labelledby="s-ref">
        <h2 id="s-ref" class="sec">{{ T.aPropos }}</h2>
        <details class="card" (toggle)="loadMeta()">
          <summary class="sum"><app-icon [icon]="Database" /> <span class="label">{{ T.aPropos }}</span></summary>
          <p class="small muted">{{ T.aProposAide }}</p>
          @for (m of metas(); track m.id) {
            <article class="meta">
              <h3>{{ m.id }}</h3>
              <p class="small">{{ T.version }} {{ m.version }}@if (m.publishedAt) { · {{ T.publie }} {{ date(m.publishedAt) }} }</p>
              <p class="small">{{ T.source }} : {{ m.source.title }} ({{ m.source.publisher }})</p>
              <p class="small label" [class.warn-text]="m.status !== 'relu'">{{ statut(m) }}</p>
            </article>
          } @empty {
            <p class="small muted">{{ T.aProposVide }}</p>
          }
        </details>
      </section>

      <section class="card" aria-labelledby="s-lic">
        <h2 id="s-lic" class="sec"><app-icon [icon]="BookOpen" /> {{ T.confidentialite }}</h2>
        <p>{{ T.aucuneDonnee }}</p>
        <p class="muted small lic">{{ T.licence }}</p>
      </section>

      <section aria-labelledby="s-eff">
        <h2 id="s-eff" class="sec">{{ T.effacer }}</h2>
        <p class="small muted">{{ T.effacerAide }}</p>
        <button type="button" class="btn danger block wipe" (click)="step.set(1)"><app-icon [icon]="Trash2" /> {{ T.effacer }}</button>
        @if (wipeError()) { <p class="notice danger" role="alert">{{ T.effacerErreur }}</p> }
      </section>

      <app-confirm-sheet [open]="step() === 1" [title]="T.effacer1Titre" [message]="T.effacer1Texte" [confirmLabel]="T.effacer1Oui" [danger]="true" (confirmed)="step.set(2)" (cancelled)="step.set(0)" />
      <app-confirm-sheet [open]="step() === 2" [title]="T.effacer2Titre" [message]="T.effacer2Texte" [confirmLabel]="T.effacer2Oui" [danger]="true" [busy]="busy()" (confirmed)="wipe()" (cancelled)="step.set(0)" />
    </main>
  `,
  styles: `
    .sec { margin-bottom: var(--s-md); display: flex; align-items: center; gap: var(--s-sm); }
    .list { display: flex; flex-direction: column; gap: var(--s-sm); }
    .row-item { box-shadow: var(--shadow-card); }
    .as-btn { width: 100%; border: 0; text-align: left; font: inherit; cursor: pointer; }
    .as-btn:disabled { opacity: 0.55; cursor: default; }
    .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .sum { display: flex; align-items: center; gap: var(--s-sm); min-height: var(--touch-min); cursor: pointer; }
    .meta { border-top: 1px solid var(--border-soft); padding: var(--s-md) 0; }
    .meta h3 { font-size: 16px; }
    .warn-text { color: var(--reminder-on-tint); }
    .lic { margin-top: var(--s-sm); }
    .wipe { margin-top: var(--s-sm); }
  `,
})
export class ReglagesPage {
  protected readonly Bell = Bell;
  protected readonly T = TEXTES;
  protected readonly ChevronRight = ChevronRight;
  protected readonly Plus = Plus;
  protected readonly Fingerprint = Fingerprint;
  protected readonly Lock = Lock;
  protected readonly FileJson = FileJson;
  protected readonly FileDown = FileDown;
  protected readonly Siren = Siren;
  protected readonly Database = Database;
  protected readonly Cloud: IconNode = Cloud;
  protected readonly Server: IconNode = Server;
  protected readonly QrCode: IconNode = QrCode;
  protected readonly BookOpen = BookOpen;
  protected readonly Trash2 = Trash2;
  protected readonly ShieldAlert = ShieldAlert;

  protected readonly carnet = inject(CarnetService);
  private readonly vault = inject(VaultService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly sync = inject(SyncService);
  /** Ce compte est l'administrateur du serveur auquel le carnet est relié (le lien « Mon serveur » n'apparaît que pour lui). */
  protected readonly isAdmin = signal(false);
  private adminChecked = false;

  constructor() {
    effect(() => {
      const account = this.sync.serverAccount();
      if (!account || this.adminChecked) return;
      this.adminChecked = true;
      // Serveur plus ancien (sans service d'administration) ou injoignable : simplement pas de lien.
      new AdminClient(account.url, account).me().then((m) => this.isAdmin.set(m.admin), () => undefined);
    });
  }
  protected readonly exporter = inject(ExportService, { optional: true });
  protected readonly pdf = inject(PdfService, { optional: true });
  private readonly refs = inject(ReferentielsService, { optional: true });

  protected readonly children = this.carnet.children;
  protected readonly bioEnabled = this.vault.biometricEnabled;
  protected readonly bioAvailable = this.vault.biometricAvailable;
  protected readonly bioError = signal(false);
  protected readonly busy = signal(false);
  protected readonly exporting = signal('');
  protected readonly exportMsg = signal('');
  protected readonly exportFailed = signal(false);
  protected readonly metas = signal<ReferentialMeta[]>([]);
  protected readonly step = signal<0 | 1 | 2>(0);
  protected readonly wipeError = signal(false);
  private metaLoaded = false;

  protected age(c: ChildProfile): string {
    return childSubtitle(c);
  }
  protected date(iso: string): string {
    return formatDateFr(iso, 'day', { withYear: true });
  }
  protected statut(m: ReferentialMeta): string {
    return m.status === 'relu' ? TEXTES.statutRelu(m.reviewedBy ?? '') : m.status === 'manquant' ? TEXTES.statutManquant : TEXTES.statutNonRelu;
  }

  protected async toggleBio(): Promise<void> {
    this.busy.set(true);
    this.bioError.set(false);
    try {
      if (this.bioEnabled()) await this.vault.disableBiometric();
      else await this.vault.enableBiometric();
    } catch {
      this.bioError.set(true);
    } finally {
      this.busy.set(false);
    }
  }

  protected async lock(): Promise<void> {
    this.vault.lock();
    await this.router.navigateByUrl('/deverrouiller', { replaceUrl: true });
  }

  protected async loadMeta(): Promise<void> {
    if (this.metaLoaded || !this.refs) return;
    this.metaLoaded = true;
    try {
      this.metas.set(await this.refs.allMeta());
    } catch {
      this.metaLoaded = false;
    }
  }

  private fileStem(): string {
    const c = this.carnet.currentChild();
    const name = (c?.firstName ?? 'carnet').normalize('NFD').replace(/[^\w-]+/g, '').toLowerCase() || 'carnet';
    return `pousse-${name}`;
  }

  protected async exportJson(): Promise<void> {
    const c = this.carnet.currentChild();
    if (!c || !this.exporter) return;
    await this.runExport('json', async () => saveFile(await this.exporter!.exportJson(c.id), `${this.fileStem()}.json`, 'Carnet Pousse (JSON)', this.exporter));
  }

  protected async exportPdf(): Promise<void> {
    const c = this.carnet.currentChild();
    if (!c || !this.pdf) return;
    await this.runExport('pdf', async () => saveFile(await this.pdf!.fullBook(c), `${this.fileStem()}.pdf`, 'Carnet Pousse (PDF)', this.exporter));
  }

  private async runExport(kind: string, job: () => Promise<void>): Promise<void> {
    this.exporting.set(kind);
    this.exportMsg.set('');
    this.exportFailed.set(false);
    try {
      await job();
      this.exportMsg.set(TEXTES.exportFait);
    } catch {
      this.exportFailed.set(true);
      this.exportMsg.set(TEXTES.exportErreur);
    } finally {
      this.exporting.set('');
    }
  }

  protected async wipe(): Promise<void> {
    this.busy.set(true);
    this.wipeError.set(false);
    try {
      await this.vault.wipeThisDevice();
      this.step.set(0);
      await this.router.navigateByUrl('/bienvenue', { replaceUrl: true });
    } catch {
      this.step.set(0);
      this.wipeError.set(true);
    } finally {
      this.busy.set(false);
    }
  }
}
