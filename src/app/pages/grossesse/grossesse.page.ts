// Suivi de grossesse : où on en est et les rendez-vous officiels, mois par mois.
// Les étapes viennent du référentiel `suivi-grossesse` (Service-Public F963), source affichée en bas.
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Baby, Check, Undo2 } from 'lucide';
import { CarnetService } from '../../core/services';
import { ReferentielsService } from '../../features/contracts';
import { PregnancyStepView, pregnancyProgress, pregnancyViews } from '../../features/health-logic';
import { PregnancySchedule } from '../../referentiels/types';
import { CompagnonComponent } from '../../shared/compagnon';
import { childSubtitle, formatDateFr, formatDateLongFr, relativeFromToday, todayIso } from '../../shared/format';
import { IconComponent } from '../../shared/icon';
import { PageHeaderComponent } from '../../shared/page-header';
import { ToastService } from '../../shared/toast';

const TEXTES = {
  titre: 'Suivi de grossesse',
  prevue: (date: string) => `Naissance prévue le ${date}`,
  etapes: 'Les rendez-vous du suivi',
  etapesAide: 'Le calendrier officiel, placé sur vos dates. Votre sage-femme ou votre médecin fixe les vrais rendez-vous.',
  periode: (a: string, b: string) => `Du ${a} au ${b}`,
  statut: { done: 'Fait', now: 'En ce moment', upcoming: 'À venir', past: 'Période passée' },
  faitLe: (d: string) => `Fait le ${d}`,
  marquer: 'C’est fait',
  annuler: 'Annuler',
  marque: 'Étape notée dans le carnet',
  retire: 'Étape retirée',
  erreur: 'Impossible d’enregistrer. Réessayez.',
  obligatoire: 'Obligatoire',
  indispo: 'Le calendrier du suivi de grossesse n’a pas pu être chargé.',
  source: (titre: string, editeur: string, version: string) => `Source : ${titre}, ${editeur} (${version}).`,
  nonRelu: 'Transcrit à la main, pas encore relu par un professionnel de santé.',
  estNe: 'Bébé est né !',
  titreEntree: (label: string) => `Grossesse · ${label}`,
};

@Component({
  selector: 'app-grossesse-page',
  imports: [PageHeaderComponent, CompagnonComponent, IconComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page no-nav rise">
      <app-page-header [title]="T.titre" />
      @if (child(); as c) {
        @if (c.expected; as x) {
          <section class="card hero">
            <app-compagnon pose="calendrier" [width]="120" />
            <div>
              <h2>{{ subtitle() }}</h2>
              <p class="small">{{ T.prevue(longDate(x.dueDate)) }}</p>
              <p class="small strong">{{ rel(x.dueDate) }}</p>
            </div>
            <div class="track" role="progressbar" aria-valuemin="0" aria-valuemax="100" [attr.aria-valuenow]="progress()" [attr.aria-label]="subtitle()">
              <span class="fill" [style.width.%]="progress()"></span>
            </div>
          </section>

          <div>
            <h2>{{ T.etapes }}</h2>
            <p class="small muted">{{ T.etapesAide }}</p>
          </div>

          @if (failed()) {
            <p class="notice warn" role="alert">{{ T.indispo }}</p>
          }

          <ol class="steps">
            @for (v of views(); track v.step.id) {
              <li class="step" [class]="v.status">
                <span class="dot" aria-hidden="true">@if (v.status === 'done') { <app-icon [icon]="Check" /> }</span>
                <div class="body">
                  <p class="when small">{{ v.step.whenLabel }} · <span class="badge">{{ T.statut[v.status] }}</span></p>
                  <h3>{{ v.step.label }}</h3>
                  <p class="small muted">{{ v.status === 'done' && v.doneOn ? T.faitLe(shortDate(v.doneOn)) : T.periode(shortDate(v.from), shortDate(v.to)) }}</p>
                  @if (v.step.details.length) {
                    <ul class="details small">
                      @for (d of v.step.details; track $index) { <li>{{ d }}</li> }
                    </ul>
                  }
                  @if (v.status === 'done') {
                    <button type="button" class="btn small outline" [disabled]="busy()" (click)="undo(v)"><app-icon [icon]="Undo2" /> {{ T.annuler }}</button>
                  } @else {
                    <button type="button" class="btn small" [class.outline]="v.status === 'upcoming'" [disabled]="busy()" (click)="mark(v)"><app-icon [icon]="Check" /> {{ T.marquer }}</button>
                  }
                </div>
              </li>
            }
          </ol>

          <a class="btn block" routerLink="/naissance"><app-icon [icon]="Baby" /> {{ T.estNe }}</a>

          @if (schedule(); as s) {
            <p class="caption muted source">{{ T.source(s.meta.source.title, s.meta.source.publisher, s.meta.version) }} {{ s.meta.status === 'relu' ? '' : T.nonRelu }}</p>
          }
        }
      }
    </main>
  `,
  styles: `
    .hero { display: grid; grid-template-columns: auto 1fr; gap: var(--s-md); align-items: center; background: linear-gradient(160deg, var(--memory-tint), var(--surface) 75%); border-color: transparent; }
    .hero h2 { font-size: 22px; color: var(--memory-on-tint); }
    .hero p { margin: 2px 0 0; }
    .strong { font-weight: 800; }
    .track { grid-column: 1 / -1; position: relative; height: 10px; border-radius: 5px; background: rgb(255 255 255 / 85%); }
    .fill { position: absolute; inset: 0 auto 0 0; border-radius: 5px; background: linear-gradient(90deg, #f7a8c8, var(--memory)); animation: fill-in 1.4s var(--ease-out) 300ms backwards; }
    @keyframes fill-in { from { width: 0; } }
    .steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
    .step { position: relative; display: grid; grid-template-columns: 28px 1fr; gap: var(--s-md); padding-bottom: var(--s-lg); }
    .step::before { content: ''; position: absolute; left: 13px; top: 30px; bottom: 0; width: 2px; background: var(--border-soft); }
    .step:last-child::before { display: none; }
    .dot { width: 28px; height: 28px; border-radius: 50%; border: 2px solid var(--border); background: var(--surface); display: inline-flex; align-items: center; justify-content: center; color: #fff; font-size: 16px; }
    .step.now .dot { border-color: var(--memory); box-shadow: 0 0 0 6px rgb(232 74 138 / 14%); animation: pulse 2.4s ease-in-out infinite; }
    .step.done .dot { background: var(--growth); border-color: var(--growth); }
    .body { display: flex; flex-direction: column; gap: 4px; align-items: flex-start; background: var(--surface); border: 1px solid var(--border-soft); border-radius: var(--r-card); padding: var(--s-md) var(--s-lg); }
    .step.now .body { border-color: var(--memory); }
    .when { margin: 0; color: var(--muted); font-weight: 700; }
    .badge { font-weight: 800; color: var(--ink); }
    .step.now .badge { color: var(--memory-on-tint); }
    .step.done .badge { color: var(--growth-on-tint); }
    h3 { margin: 0; font-size: 17px; }
    .details { margin: 4px 0 6px; padding-left: 18px; display: flex; flex-direction: column; gap: 2px; }
    .source { text-align: center; }
    @keyframes pulse { 50% { box-shadow: 0 0 0 10px rgb(232 74 138 / 6%); } }
    @media (prefers-reduced-motion: reduce) { .fill, .step.now .dot { animation: none; } }
  `,
})
export class GrossessePage {
  protected readonly T = TEXTES;
  protected readonly Check = Check;
  protected readonly Undo2 = Undo2;
  protected readonly Baby = Baby;
  private readonly carnet = inject(CarnetService);
  private readonly toast = inject(ToastService);
  protected readonly child = this.carnet.currentChild;
  protected readonly schedule = signal<PregnancySchedule | null>(null);
  protected readonly failed = signal(false);
  protected readonly busy = signal(false);

  protected readonly subtitle = computed(() => {
    const c = this.child();
    return c ? childSubtitle(c) : '';
  });
  protected readonly progress = computed(() => {
    const x = this.child()?.expected;
    return x ? Math.round(pregnancyProgress(x.pregnancyStart, x.dueDate, todayIso()) * 100) : 0;
  });
  protected readonly views = computed<PregnancyStepView[]>(() => {
    const x = this.child()?.expected;
    const s = this.schedule();
    return x && s ? pregnancyViews(s, x.pregnancyStart, this.carnet.entries(), todayIso()) : [];
  });

  constructor() {
    inject(ReferentielsService)
      .pregnancySchedule()
      .then((s) => this.schedule.set(s), () => this.failed.set(true));
  }

  protected longDate(iso: string): string {
    return formatDateLongFr(iso);
  }
  protected shortDate(iso: string): string {
    return formatDateFr(iso);
  }
  protected rel(iso: string): string {
    return relativeFromToday(iso);
  }

  protected async mark(v: PregnancyStepView): Promise<void> {
    const c = this.child();
    if (!c || this.busy()) return;
    this.busy.set(true);
    try {
      await this.carnet.add({ childId: c.id, type: 'exam', occurredAt: todayIso(), payload: { examId: v.step.id, title: TEXTES.titreEntree(v.step.label) } });
      this.toast.show(TEXTES.marque);
    } catch {
      this.toast.show(TEXTES.erreur);
    } finally {
      this.busy.set(false);
    }
  }

  protected async undo(v: PregnancyStepView): Promise<void> {
    if (!v.entryId || this.busy()) return;
    this.busy.set(true);
    try {
      await this.carnet.remove(v.entryId);
      this.toast.show(TEXTES.retire);
    } catch {
      this.toast.show(TEXTES.erreur);
    } finally {
      this.busy.set(false);
    }
  }
}
