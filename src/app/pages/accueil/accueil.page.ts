// Écran 4 : Accueil (version corrigée : sans pastille « Synchronisé » en v1).
import { ApplicationRef, ChangeDetectionStrategy, Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CalendarDays, ChevronDown, Pencil, Settings, Stethoscope, Syringe } from 'lucide';
import type { Entry, Upcoming } from '../../core/model';
import { CarnetService } from '../../core/services';
import { UpcomingService } from '../../features/contracts';
import { ChildAvatarComponent } from '../../shared/child-avatar';
import { formatAge, formatDateTimeFr, formatDecimal, relativeFromToday } from '../../shared/format';
import { IconComponent } from '../../shared/icon';
import { IllustrationComponent } from '../../shared/illustration';
import { Motion } from '../../shared/motion';
import { SyncPhase, SyncService } from '../../sync/sync.service';
import { SparklineComponent } from '../../shared/sparkline';
import { TimelineRowComponent } from '../../shared/timeline-row';

const TEXTES = {
  reglages: 'Réglages',
  aujourdhui: 'aujourd’hui',
  surTelephone: 'Sur ce téléphone',
  synchro: {
    syncing: 'Synchronisation…',
    ok: 'Synchronisé',
    offline: 'Hors ligne, envoi plus tard',
    'needs-auth': 'Synchro : reconnexion à Google',
    error: 'Synchro en échec',
    stopped: 'Synchro arrêtée',
  } as Record<SyncPhase, string>,
  presquePlein: 'Stockage presque plein',
  pleinTexte: 'Le stockage de synchronisation est presque plein. Libérez de la place pour que la synchronisation continue.',
  voir: 'Voir',
  changerEnfant: 'Changer d’enfant',
  aVenir: 'À venir',
  taille: 'Taille',
  poids: 'Poids',
  pasDeMesure: 'Pas encore de mesure',
  filDe: (prenom: string) => `Le fil de ${prenom}`,
  toutAfficher: 'Tout afficher',
  videTitre: (prenom: string) => `Le carnet de ${prenom} est prêt`,
  videTexte: 'Ajoutez une première mesure, une photo ou un souvenir : cela prend quelques secondes.',
  ajouter: 'Ajouter une entrée',
  evolution: 'évolution',
};

@Component({
  selector: 'app-accueil-page',
  imports: [RouterLink, IconComponent, ChildAvatarComponent, SparklineComponent, TimelineRowComponent, IllustrationComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page rise">
      @if (child(); as c) {
        <header class="head">
          <app-child-avatar #headAvatar class="head-avatar" [child]="c" [size]="56" />
          <div class="who">
            @if (children().length > 1) {
              <button type="button" class="name-btn" [attr.aria-expanded]="menuOpen()" aria-haspopup="true" [attr.aria-label]="T.changerEnfant + ' : ' + c.firstName" (click)="menuOpen.set(!menuOpen())">
                <h1>{{ c.firstName }}</h1><app-icon [icon]="ChevronDown" />
              </button>
            } @else {
              <h1>{{ c.firstName }}</h1>
            }
            <p class="muted small">{{ age() }} {{ T.aujourdhui }} ·
              @if (sync(); as s) {
                <span class="sync" [class.warn]="problem()">{{ s.nearlyFull && s.phase === 'ok' ? T.presquePlein : T.synchro[s.phase] }}</span>
              } @else {
                {{ T.surTelephone }}
              }
            </p>
          </div>
          <a class="icon-btn" routerLink="/reglages" [attr.aria-label]="T.reglages"><app-icon [icon]="Settings" /></a>
        </header>

        @if (problem() && sync(); as s) {
          <div class="notice warn sync-alert" role="alert">
            <span class="grow">{{ s.error ?? T.pleinTexte }}</span>
            <a class="btn small outline" routerLink="/synchro">{{ T.voir }}</a>
          </div>
        }

        @if (menuOpen()) {
          <ul class="menu card" role="menu">
            @for (k of children(); track k.id) {
              <li role="none"><button type="button" role="menuitem" class="menu-item" [class.on]="k.id === c.id" (click)="choose(k.id, $event)"><app-child-avatar [child]="k" [size]="36" /> {{ k.firstName }}</button></li>
            }
          </ul>
        }

        @if (soon().length) {
          <section class="card tint-reminder" aria-labelledby="av-t">
            <h2 id="av-t" class="eyebrow">{{ T.aVenir }}</h2>
            <ul class="soon">
              @for (u of soon(); track u.id) {
                <li>
                  <a [routerLink]="link(u)" [queryParams]="params(u)" class="soon-item">
                    <span class="tile"><app-icon [icon]="iconOf(u)" /></span>
                    <span class="grow"><span class="title">{{ u.title }}</span><span class="sub">{{ when(u) }}</span></span>
                  </a>
                </li>
              }
            </ul>
          </section>
        }

        <div class="measures">
          <a class="card stat" routerLink="/croissance" [attr.aria-label]="T.taille + ' ' + (heightText() || T.pasDeMesure)">
            <span class="small muted label">{{ T.taille }}</span>
            <span class="val">{{ heightText() || '—' }}</span>
            <span class="spark"><app-sparkline [values]="heights()" /></span>
          </a>
          <a class="card stat" routerLink="/croissance" [attr.aria-label]="T.poids + ' ' + (weightText() || T.pasDeMesure)">
            <span class="small muted label">{{ T.poids }}</span>
            <span class="val">{{ weightText() || '—' }}</span>
            <span class="spark"><app-sparkline [values]="weights()" /></span>
          </a>
        </div>

        @if (recent().length) {
          <div class="fil-head">
            <h2>{{ T.filDe(c.firstName) }}</h2>
            <a class="btn outline small" routerLink="/fil">{{ T.toutAfficher }}</a>
          </div>
          <div class="list">
            @for (e of recent(); track e.id) { <app-timeline-row [entry]="e" /> }
          </div>
        } @else {
          <section class="empty-state">
            <app-illustration name="fil-vide" [width]="200" />
            <h2>{{ T.videTitre(c.firstName) }}</h2>
            <p>{{ T.videTexte }}</p>
            <a class="btn" routerLink="/ajouter">{{ T.ajouter }}</a>
          </section>
        }
      }
    </main>
  `,
  styles: `
    .head { display: flex; align-items: center; gap: var(--s-md); }
    .who { flex: 1; min-width: 0; }
    .who h1 { font-size: 28px; }
    .name-btn { display: inline-flex; align-items: center; gap: 6px; min-height: var(--touch-min); background: none; border: 0; padding: 0; cursor: pointer; font-size: 20px; }
    .name-btn app-icon { transition: transform 320ms var(--ease-out); }
    .name-btn[aria-expanded='true'] app-icon { transform: rotate(180deg); }
    .menu { list-style: none; margin: 0; padding: var(--s-sm); display: flex; flex-direction: column; transform-origin: 20% top; animation: menu-in 320ms var(--ease-out) both; }
    .menu li { animation: menu-item 420ms var(--ease-out) backwards; }
    .menu li:nth-child(2) { animation-delay: 50ms; }
    .menu li:nth-child(3) { animation-delay: 100ms; }
    .menu li:nth-child(n + 4) { animation-delay: 150ms; }
    @keyframes menu-in { from { opacity: 0; transform: translateY(-8px) scale(0.96); } }
    @keyframes menu-item { from { opacity: 0; transform: translateX(-10px); } }
    /* La pastille ne voyage que lors d'un changement d'enfant ou de l'ouverture du carnet. */
    :host-context(html[data-vt='child']) .head-avatar,
    :host-context(html[data-vt='reveal']) .head-avatar { view-transition-name: child-avatar; }
    .stat { transition: transform 200ms var(--ease-out); }
    .stat:active { transform: scale(0.97); }
    .menu-item { display: flex; align-items: center; gap: var(--s-md); width: 100%; min-height: var(--touch-min); padding: 0 var(--s-sm); background: none; border: 0; border-radius: 12px; font-weight: 700; cursor: pointer; text-align: left; }
    .menu-item.on { background: var(--action-tint); color: var(--action-on-tint); }
    .sync { color: var(--growth-on-tint); font-weight: 700; text-decoration: none; }
    .sync.warn { color: var(--health-text); font-weight: 800; }
    .sync-alert { align-items: center; }
    .sync-alert .grow { flex: 1; }
    .sync-alert .btn { flex: none; }
    .eyebrow { font-family: var(--font-body); font-size: var(--fs-caption); font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: var(--s-md); }
    .soon { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s-md); }
    .soon-item { display: flex; align-items: center; gap: var(--s-md); min-height: var(--touch-min); text-decoration: none; color: inherit; }
    .tile { width: 44px; height: 44px; border-radius: 14px; background: #fff; color: var(--reminder-icon); display: inline-flex; align-items: center; justify-content: center; font-size: 22px; flex: none; }
    .grow { display: flex; flex-direction: column; min-width: 0; }
    .title { font-weight: 800; color: var(--ink); }
    .sub { font-size: var(--fs-small); }
    .measures { display: grid; grid-template-columns: 1fr 1fr; gap: var(--s-md); }
    .stat { display: flex; flex-direction: column; gap: 4px; text-decoration: none; color: inherit; min-height: 44px; }
    .stat .val { font-family: var(--font-heading); font-weight: 600; font-size: 28px; color: var(--growth-on-tint); }
    .spark { color: var(--growth); }
    .fil-head { display: flex; align-items: center; justify-content: space-between; margin-top: var(--s-sm); }
    .list { display: flex; flex-direction: column; gap: var(--s-md); }
    .empty-state .btn { margin-top: var(--s-sm); }
  `,
})
export class AccueilPage {
  protected readonly T = TEXTES;
  protected readonly Settings = Settings;
  protected readonly ChevronDown = ChevronDown;
  private readonly carnet = inject(CarnetService);
  private readonly upcomingSvc = inject(UpcomingService, { optional: true });

  protected readonly child = this.carnet.currentChild;
  protected readonly children = this.carnet.children;
  protected readonly menuOpen = signal(false);
  protected readonly sync = inject(SyncService).current;
  /** Problème de synchro à montrer : une synchro qui échoue ne doit jamais passer inaperçue. */
  protected readonly problem = computed(() => {
    const s = this.sync();
    return !!s && (s.nearlyFull || s.phase === 'error' || s.phase === 'needs-auth' || s.phase === 'stopped');
  });
  private readonly motion = inject(Motion);
  private readonly appRef = inject(ApplicationRef);
  private readonly headAvatar = viewChild('headAvatar', { read: ElementRef<HTMLElement> });

  protected readonly age = computed(() => {
    const c = this.child();
    return c ? formatAge(c.birthDate) : '';
  });
  protected readonly soon = computed(() => (this.upcomingSvc?.upcoming() ?? []).slice(0, 3));
  protected readonly recent = computed(() => this.carnet.entries().slice(0, 4));

  /** Mesures (taille / poids) dans l'ordre chronologique. */
  private series(key: 'heightCm' | 'weightKg'): number[] {
    return this.carnet
      .entries()
      .filter((e): e is Entry<'measure'> => e.type === 'measure' && (e.payload as Entry<'measure'>['payload'])[key] != null)
      .map((e) => (e.payload as Entry<'measure'>['payload'])[key] as number)
      .reverse()
      .slice(-8);
  }
  protected readonly heights = computed(() => this.series('heightCm'));
  protected readonly weights = computed(() => this.series('weightKg'));
  protected readonly heightText = computed(() => {
    const h = this.heights();
    return h.length ? `${formatDecimal(h[h.length - 1], 1)} cm` : '';
  });
  protected readonly weightText = computed(() => {
    const w = this.weights();
    return w.length ? `${formatDecimal(w[w.length - 1], 2)} kg` : '';
  });

  /** Change d'enfant : la pastille choisie dans le menu rejoint l'en-tête, le carnet se renouvelle. */
  protected choose(id: string, ev: Event): void {
    if (id === this.child()?.id) return void this.menuOpen.set(false);
    const from = (ev.currentTarget as HTMLElement).querySelector<HTMLElement>('app-child-avatar');
    const head = this.headAvatar()?.nativeElement;
    // Avant : seule la pastille du menu porte le nom partagé. Après : celle de l'en-tête (règle CSS).
    if (from) from.style.viewTransitionName = 'child-avatar';
    if (head) head.style.viewTransitionName = 'none';
    void this.motion.swap('child', () => {
      if (from) from.style.viewTransitionName = '';
      if (head) head.style.viewTransitionName = '';
      this.carnet.selectChild(id);
      this.menuOpen.set(false);
      this.appRef.tick();
    });
  }

  protected iconOf(u: Upcoming) {
    return u.kind === 'appointment' ? CalendarDays : u.kind === 'vaccine-step' ? Syringe : u.kind === 'exam' ? Stethoscope : Pencil;
  }

  protected link(u: Upcoming): string {
    return u.kind === 'appointment' ? `/entree/${u.refId}` : u.kind === 'vaccine-step' ? '/ajouter' : '/sante';
  }
  protected params(u: Upcoming): Record<string, string> | null {
    return u.kind === 'vaccine-step' ? { type: 'vaccine', stepId: u.refId } : null;
  }

  protected when(u: Upcoming): string {
    return u.date.includes('T') ? formatDateTimeFr(u.date) : relativeFromToday(u.date);
  }
}
