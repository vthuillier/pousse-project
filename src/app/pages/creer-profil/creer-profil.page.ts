// Écran 2 : Profil de l'enfant (Profil.dc.html). Sert aussi à ajouter un autre enfant.
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import type { ChildProfile } from '../../core/model';
import { Router, RouterLink } from '@angular/router';
import { CarnetService } from '../../core/services';
import { ChildAvatarComponent } from '../../shared/child-avatar';
import { ChildFormComponent, ChildFormResult } from '../../shared/child-form';
import { CompagnonComponent } from '../../shared/compagnon';
import { PageHeaderComponent } from '../../shared/page-header';
import { PendingStorage } from '../../shared/pending-storage';
import { ToastService } from '../../shared/toast';
import { SyncService } from '../../sync/sync.service';

const TEXTES = {
  etape: 'Étape 2 sur 2',
  titre: 'Qui allons-nous suivre ?',
  titreAutre: 'Ajouter un enfant',
  aide: 'Ces informations restent sur votre téléphone.',
  creer: (prenom: string) => (prenom ? `Créer le carnet de ${prenom}` : 'Créer le carnet'),
  ajouter: 'Ajouter cet enfant',
  erreur: 'Impossible d’enregistrer le profil. Réessayez.',
  bienvenue: (prenom: string) => `Bienvenue, ${prenom} !`,
  pret: 'Son carnet est prêt. Il grandira avec lui.',
  attendu: (prenom: string) => `On t’attend, ${prenom} !`,
  pretAttendu: 'Son carnet commence dès maintenant : rendez-vous du suivi, échographies, premiers souvenirs.',
  ouvrir: 'Ouvrir le carnet',
  dejaPartage: 'L’autre parent utilise déjà Pousse ?',
  rejoindre: 'Rejoindre son carnet',
};

/** Durée de l'écran de bienvenue avant l'ouverture automatique du carnet. */
const CELEBRATION_MS = 2600;

@Component({
  selector: 'app-creer-profil-page',
  imports: [ChildFormComponent, PageHeaderComponent, ChildAvatarComponent, CompagnonComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page no-nav rise">
      @if (another()) {
        <app-page-header [title]="T.titreAutre" backFallback="/reglages" />
      } @else {
        <div>
          <p class="small muted label">{{ T.etape }}</p>
          <div class="bar"><span class="on"></span><span class="on"></span></div>
        </div>
        <h1>{{ T.titre }}</h1>
      }
      <p class="muted">{{ T.aide }}</p>
      @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }
      <app-child-form [allowExpected]="true" [submitLabel]="another() ? T.ajouter : T.creer('')" [busy]="busy()" (submitted)="save($event)" />
      <p class="join small muted">{{ T.dejaPartage }} <a routerLink="/rejoindre">{{ T.rejoindre }}</a></p>
    </main>

    @if (welcomed(); as c) {
      <div class="celebrate" role="status" aria-live="polite">
        <span class="spark s1"></span><span class="spark s2"></span><span class="spark s3"></span>
        <span class="spark s4"></span><span class="spark s5"></span><span class="spark s6"></span>
        <div class="art"><app-compagnon [pose]="c.expected ? 'attente' : 'fete'" [width]="200" [enter]="false" /></div>
        <app-child-avatar class="cel-avatar" [child]="c" [size]="96" />
        <h1>{{ c.expected ? T.attendu(c.firstName) : T.bienvenue(c.firstName) }}</h1>
        <p class="muted">{{ c.expected ? T.pretAttendu : T.pret }}</p>
        <button type="button" class="btn" (click)="open()">{{ T.ouvrir }}</button>
      </div>
    }
  `,
  styles: `
    .bar { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-top: 6px; }
    .bar span { height: 6px; border-radius: 3px; background: var(--border-soft); }
    .bar span.on { background: var(--action); }
    .join { text-align: center; }
    .join a { display: inline-block; min-height: var(--touch-min); line-height: var(--touch-min); font-weight: 800; }

    /* Écran de bienvenue de l'enfant */
    .celebrate {
      position: fixed; inset: 0; z-index: 60;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--s-md);
      padding: calc(var(--safe-top) + var(--s-xl)) var(--s-xl) calc(var(--safe-bottom) + var(--s-xl));
      text-align: center;
      background: radial-gradient(110% 65% at 50% 38%, #eaf6f3 0%, var(--bg) 70%);
      animation: fade-in 360ms var(--ease-out) both;
    }
    .celebrate .art {
      display: block; margin-bottom: -18px;
      animation: grow 900ms var(--ease-spring) 80ms backwards, float 4.5s ease-in-out 1.1s infinite alternate;
    }
    .celebrate .art app-compagnon { display: block; }
    .cel-avatar { position: relative; border: 4px solid var(--surface); box-shadow: 0 10px 30px rgb(19 135 124 / 22%); animation: pop 640ms var(--ease-spring) 420ms backwards; }
    .celebrate h1 { font-size: var(--fs-display); margin-top: var(--s-sm); animation: rise 640ms var(--ease-out) 560ms backwards; }
    .celebrate p { max-width: 280px; font-size: 16px; animation: rise 640ms var(--ease-out) 660ms backwards; }
    .celebrate .btn { margin-top: var(--s-lg); min-width: 220px; animation: rise 640ms var(--ease-out) 780ms backwards; }
    .spark { position: absolute; border-radius: 50%; opacity: 0; animation: drift 2.8s var(--ease-out) infinite; }
    .s1 { width: 10px; height: 10px; background: var(--reminder); left: 18%; top: 46%; animation-delay: 600ms; }
    .s2 { width: 8px; height: 8px; background: var(--memory); left: 78%; top: 40%; animation-delay: 850ms; }
    .s3 { width: 6px; height: 6px; background: var(--action); left: 30%; top: 30%; animation-delay: 1.2s; }
    .s4 { width: 9px; height: 9px; background: #2bb3a3; left: 70%; top: 56%; animation-delay: 1s; }
    .s5 { width: 7px; height: 7px; background: var(--health); left: 12%; top: 62%; animation-delay: 1.5s; }
    .s6 { width: 6px; height: 6px; background: var(--reminder); left: 86%; top: 24%; animation-delay: 1.7s; }
    /* La pastille rejoint l'en-tête de l'accueil pendant l'ouverture du carnet. */
    :host-context(html[data-vt='reveal']) .cel-avatar { view-transition-name: child-avatar; }
    @keyframes grow { from { opacity: 0; transform: scale(0.7) translateY(24px); } }
    @keyframes float { to { transform: translateY(-8px); } }
    @keyframes drift {
      0% { opacity: 0; transform: translateY(16px) scale(0.4); }
      25% { opacity: 0.85; }
      100% { opacity: 0; transform: translateY(-60px) scale(1); }
    }
  `,
})
export class CreerProfilPage {
  protected readonly T = TEXTES;
  private readonly carnet = inject(CarnetService);
  private readonly router = inject(Router);
  private readonly pending = inject(PendingStorage);
  private readonly sync = inject(SyncService);
  private readonly toast = inject(ToastService);
  protected readonly another = computed(() => this.carnet.children().length > 0);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  /** Enfant qu'on vient d'accueillir : affiche l'écran de bienvenue. */
  protected readonly welcomed = signal<ChildProfile | null>(null);
  private release: (() => void) | null = null;

  protected async save(r: ChildFormResult): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    let next = '/accueil';
    try {
      const child = await this.carnet.createChild({
        firstName: r.firstName,
        birthDate: r.birthDate,
        sex: r.sex,
        gestationalWeeks: r.gestationalWeeks,
        emergencyContacts: [],
        ...(r.expected ? { expected: r.expected } : {}),
      });
      if (r.photo) {
        const media = await this.carnet.addMedia(child.id, 'memories', r.photo);
        await this.carnet.updateChild({ ...child, photoMediaId: media.id });
      }
      this.carnet.selectChild(child.id);
      // Stockage choisi au premier lancement : on branche le premier carnet dessus.
      const choice = this.pending.choice();
      if (choice === 'server' && this.pending.server()) {
        try {
          await this.sync.connectServer(child.id, this.pending.server()!);
        } catch (e) {
          this.toast.show(e instanceof Error ? e.message : TEXTES.erreur);
          next = '/synchro';
        }
        if (next === '/accueil') next = '/synchro';
      } else if (choice === 'drive') next = '/synchro';
      this.pending.clear();
      this.welcomed.set(this.carnet.children().find((c) => c.id === child.id) ?? child);
      // Le carnet s'ouvre tout seul après un instant, ou tout de suite sur « Ouvrir le carnet ».
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, CELEBRATION_MS);
        this.release = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      await this.router.navigateByUrl(next, { replaceUrl: true });
    } catch {
      this.error.set(TEXTES.erreur);
    } finally {
      this.busy.set(false);
    }
  }

  protected open(): void {
    this.release?.();
    this.release = null;
  }
}
