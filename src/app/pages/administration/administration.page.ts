// Administration du serveur de la famille : qui a un compte, invitations, nouveau mot de passe, retrait.
// Réservé au compte administrateur du serveur (créé avec le code d'installation). Les données des familles
// restent chiffrées : l'administrateur ne voit que des noms de comptes et la place occupée.
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { ConfirmSheetComponent } from '../../shared/confirm-sheet';
import { PageHeaderComponent } from '../../shared/page-header';
import { ToastService } from '../../shared/toast';
import { SyncService } from '../../sync/sync.service';
import { AdminClient, AdminError, type ServerFamily, type ServerInvitation } from '../../sync/admin';

const TEXTES = {
  titre: 'Mon serveur',
  intro: 'Vous gérez ce serveur. Vous ne voyez que les noms des comptes et la place occupée : les carnets restent chiffrés.',
  pasAdmin: 'Seul l’administrateur du serveur peut gérer les comptes.',
  pasServeur: 'Aucun carnet n’est relié à un serveur Pousse sur cet appareil.',
  familles: 'Familles',
  admin: 'Administrateur',
  nouveauMdp: 'Nouveau mot de passe',
  retirer: 'Retirer',
  invitations: 'Inviter une famille',
  invitationsAide: 'Un code à usage unique, valable 7 jours. La famille crée son propre compte : vous ne connaissez jamais son mot de passe.',
  creer: 'Créer une invitation',
  code: 'Code d’invitation',
  lien: 'Lien direct',
  copier: 'Copier',
  copie: 'Copié',
  enAttente: 'Invitations en attente',
  expire: 'expire le',
  annuler: 'Annuler',
  mdpTitre: 'Nouveau mot de passe de',
  mdpAide: 'Il n’est affiché qu’une fois. À donner à la famille : Réglages › Synchronisation › Se reconnecter.',
  fermer: 'Fermer',
  retraitTitre: (n: string) => `Retirer le compte « ${n} » ?`,
  retraitMsg: 'Le compte ne peut plus se connecter. Ses fichiers chiffrés restent sur le disque du serveur ; les téléphones gardent leur copie.',
  retraitOk: 'Retirer le compte',
  erreur: 'Action impossible. Vérifiez la connexion au serveur.',
};

function taille(octets: number): string {
  if (octets < 1024 * 1024) return `${Math.max(1, Math.round(octets / 1024))} Ko`;
  if (octets < 1024 ** 3) return `${(octets / 1024 ** 2).toFixed(1).replace('.', ',')} Mo`;
  return `${(octets / 1024 ** 3).toFixed(2).replace('.', ',')} Go`;
}

@Component({
  selector: 'app-administration-page',
  imports: [PageHeaderComponent, ConfirmSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page no-nav rise">
      <app-page-header [title]="T.titre" backFallback="/reglages" />
      <p class="muted">{{ T.intro }}</p>
      @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }
      @if (state() === 'none') { <p class="notice warn">{{ T.pasServeur }}</p> }
      @if (state() === 'member') { <p class="notice warn">{{ T.pasAdmin }}</p> }

      @if (state() === 'admin') {
        @if (reset(); as r) {
          <section class="card secret rise" role="status">
            <h2 class="sec">{{ T.mdpTitre }} {{ r.nom }}</h2>
            <p class="mono">{{ r.motDePasse }}</p>
            <p class="small muted">{{ T.mdpAide }}</p>
            <button type="button" class="btn outline block" (click)="reset.set(null)">{{ T.fermer }}</button>
          </section>
        }

        <section aria-labelledby="a-fam">
          <h2 id="a-fam" class="sec">{{ T.familles }}</h2>
          <div class="list">
            @for (f of families(); track f.nom) {
              <div class="row-item static">
                <span class="grow"><span class="title">{{ f.nom }}</span><span class="sub">{{ size(f.octets) }}@if (f.admin) { · {{ T.admin }} }</span></span>
                @if (!f.admin) {
                  <button type="button" class="btn small outline" (click)="newPassword(f)">{{ T.nouveauMdp }}</button>
                  <button type="button" class="btn small danger-outline" (click)="removing.set(f)">{{ T.retirer }}</button>
                }
              </div>
            }
          </div>
        </section>

        <section aria-labelledby="a-inv">
          <h2 id="a-inv" class="sec">{{ T.invitations }}</h2>
          <p class="small muted">{{ T.invitationsAide }}</p>
          <button type="button" class="btn block" [disabled]="busy()" (click)="invite()">{{ T.creer }}</button>
          @if (fresh(); as c) {
            <div class="card secret rise">
              <span class="label">{{ T.code }}</span>
              <p class="mono">{{ c.code }}</p>
              <button type="button" class="btn small outline" (click)="copy(c.code)">{{ T.copier }}</button>
              <span class="label">{{ T.lien }}</span>
              <p class="mono small">{{ c.link }}</p>
              <button type="button" class="btn small outline" (click)="copy(c.link)">{{ T.copier }}</button>
            </div>
          }
          @if (pending().length) {
            <h3 class="sec">{{ T.enAttente }}</h3>
            <div class="list">
              @for (i of pending(); track i.id) {
                <div class="row-item static">
                  <span class="grow"><span class="sub">{{ T.expire }} {{ date(i.expire) }}</span></span>
                  <button type="button" class="btn small outline" (click)="revoke(i)">{{ T.annuler }}</button>
                </div>
              }
            </div>
          }
        </section>
      }
    </main>
    <app-confirm-sheet [open]="!!removing()" [title]="T.retraitTitre(removing()?.nom ?? '')" [message]="T.retraitMsg" [confirmLabel]="T.retraitOk" [danger]="true" [busy]="busy()" (confirmed)="remove()" (cancelled)="removing.set(null)" />
  `,
  styles: `
    .row-item.static { cursor: default; gap: var(--s-sm); flex-wrap: wrap; }
    .grow { display: flex; flex-direction: column; flex: 1; min-width: 140px; }
    .title { font-weight: 800; }
    .sub { font-size: var(--fs-small); color: var(--ink-muted); }
    .secret { display: flex; flex-direction: column; gap: var(--s-sm); align-items: flex-start; }
    .mono { font-family: ui-monospace, monospace; font-weight: 800; letter-spacing: 0.06em; word-break: break-all; margin: 0; }
    .mono.small { font-size: var(--fs-small); font-weight: 600; letter-spacing: 0; }
    .btn.small { min-height: 44px; padding: 0 var(--s-md); }
  `,
})
export class AdministrationPage implements OnInit {
  protected readonly T = TEXTES;
  private readonly sync = inject(SyncService);
  private readonly toast = inject(ToastService);
  protected readonly state = signal<'loading' | 'none' | 'member' | 'admin'>('loading');
  protected readonly families = signal<ServerFamily[]>([]);
  protected readonly pending = signal<ServerInvitation[]>([]);
  protected readonly fresh = signal<{ code: string; link: string } | null>(null);
  protected readonly reset = signal<{ nom: string; motDePasse: string } | null>(null);
  protected readonly removing = signal<ServerFamily | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  private client: AdminClient | null = null;
  private base = '';

  async ngOnInit(): Promise<void> {
    const account = this.sync.serverAccount();
    if (!account) return void this.state.set('none');
    this.client = new AdminClient(account.url, account);
    this.base = account.url;
    try {
      this.state.set((await this.client.me()).admin ? 'admin' : 'member');
      if (this.state() === 'admin') await this.refresh();
    } catch (e) {
      this.state.set('member');
      this.fail(e);
    }
  }

  protected size = taille;
  protected date = (t: number) => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });

  private async refresh(): Promise<void> {
    const [f, i] = await Promise.all([this.client!.families(), this.client!.invitations()]);
    this.families.set(f);
    this.pending.set(i);
  }

  private fail(e: unknown): void {
    this.error.set(e instanceof AdminError ? e.message : TEXTES.erreur);
  }

  private async act(fn: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      await fn();
      await this.refresh();
    } catch (e) {
      this.fail(e);
    } finally {
      this.busy.set(false);
    }
  }

  protected invite(): Promise<void> {
    return this.act(async () => {
      const r = await this.client!.createInvitation();
      this.fresh.set({ code: r.code, link: new URL(`app/stockage?invitation=${encodeURIComponent(r.code)}`, this.base).href });
    });
  }

  protected revoke(i: ServerInvitation): Promise<void> {
    return this.act(() => this.client!.revokeInvitation(i.id));
  }

  protected newPassword(f: ServerFamily): Promise<void> {
    return this.act(async () => this.reset.set(await this.client!.resetPassword(f.nom)));
  }

  protected async remove(): Promise<void> {
    const f = this.removing();
    if (!f) return;
    await this.act(() => this.client!.removeFamily(f.nom));
    this.removing.set(null);
  }

  protected async copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.toast.show(TEXTES.copie);
    } catch {
      this.toast.show(text, 8000);
    }
  }
}
