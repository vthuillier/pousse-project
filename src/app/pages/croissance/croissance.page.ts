import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Info, Plus } from 'lucide';
import { CarnetService } from '../../core/services';
import { ReferentielsService } from '../../features/contracts';
import { INDICATORS, MeasurePoint, formatValue, measurePoints, percentileLabel, usesCorrectedAge } from '../../features/growth-data';
import { todayIso } from '../../features/health-logic';
import { correctedAgeDays, daysToMonths } from '../../referentiels/growth';
import { GrowthIndicator, GrowthTable } from '../../referentiels/types';
import { formatAge, formatDateFr, formatDecimal } from '../../shared/format';
import { IconComponent } from '../../shared/icon';
import { CompagnonComponent } from '../../shared/compagnon';
import { PageHeaderComponent } from '../../shared/page-header';
import { AgeWindow, ChartModel, WINDOWS, bandPath, buildChartModel, linear, toPath, windowForAge } from './chart-logic';

const TEXTES = {
  attenduTitre: 'Les courbes commenceront à la naissance',
  attenduTexte: 'Dès la première mesure, vous verrez ici sa taille et son poids sur les courbes de l’OMS.',
  titre: (prenom: string) => `Croissance de ${prenom}`,
  onglets: { height: 'Taille', weight: 'Poids', head: 'Crâne', bmi: 'IMC' } as Record<GrowthIndicator, string>,
  ongletsLabel: 'Mesure affichée',
  nomMesure: { height: 'taille', weight: 'poids', head: 'périmètre crânien', bmi: 'IMC' } as Record<GrowthIndicator, string>,
  derniere: (date: string) => `Dernière mesure · ${date}`,
  periode: 'Période affichée',
  agecorrige: (corrige: string, reel: string, sa: number) => `Né(e) à ${sa} semaines d'aménorrhée : les courbes utilisent l'âge corrigé (${corrige}) au lieu de l'âge réel (${reel}), jusqu'à 2 ans.`,
  legende: {
    zone: 'Zone de référence OMS (de -2 à +2 écarts types, environ du 2e au 98e percentile)',
    mediane: 'Médiane OMS',
    mesures: (prenom: string) => `Mesures de ${prenom}`,
    tendance: 'Tendance possible',
  },
  aujourdhui: "aujourd'hui",
  tendance: "La tendance prolonge le couloir actuel d'après les mesures saisies. Ce n'est pas un avis médical.",
  mention: "Ces informations ne remplacent pas l'avis d'un professionnel de santé.",
  tableau: 'Mesures enregistrées',
  colDate: 'Date',
  colAge: 'Âge',
  colValeur: 'Valeur',
  horsTable: "hors des tables OMS",
  agePremature: (reel: string, corrige: string) => `${reel} (corrigé : ${corrige})`,
  source: 'Source des courbes',
  nonRelu: "Tables transcrites depuis la source officielle, non relues par un professionnel de santé.",
  version: (v: string, date: string | null) => `version ${v}${date ? ` · ${date}` : ''}`,
  videTitre: 'Aucune mesure pour le moment',
  videTexte: 'Ajoutez une première taille, un poids ou un périmètre crânien : la courbe apparaît ici.',
  videOnglet: (nom: string) => `Aucun(e) ${nom} enregistré(e) pour le moment.`,
  ajouter: 'Ajouter une mesure',
  chargement: 'Chargement des courbes…',
  indisponible: "Les courbes de référence ne sont pas disponibles pour cette mesure.",
  resume: {
    intro: (mesure: string, prenom: string, de: string, a: string) => `Courbe de ${mesure} de ${prenom}, de ${de} à ${a}, avec la zone de référence OMS entre -2 et +2 écarts types.`,
    mesures: (n: number) => (n === 0 ? 'Aucune mesure dans cette période.' : n === 1 ? 'Une mesure dans cette période.' : `${n} mesures dans cette période.`),
    derniere: (v: string, age: string, perc: string) => `Dernière mesure : ${v} à ${age}${perc ? `, ${perc}` : ''}.`,
    ageCorrige: (age: string) => `${age} d'âge corrigé`,
    tendance: 'Une tendance possible est tracée en pointillés : elle prolonge le couloir actuel sur environ 6 mois. Ce n’est pas un avis médical.',
  },
};

const W = 340;
const H = 292;
const PLOT = { l: 46, r: 326, t: 26, b: 254 };

interface Drawn {
  bandPath: string;
  medianPath: string;
  linePath: string;
  projPath: string;
  dots: { x: number; y: number; last: boolean }[];
  xTicks: { x: number; label: string }[];
  yTicks: { y: number; label: string }[];
  todayX: number | null;
  todayAnchor: 'start' | 'end';
}

@Component({
  selector: 'app-croissance-page',
  imports: [RouterLink, IconComponent, CompagnonComponent, PageHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page">
      <app-page-header [title]="T.titre(child()?.firstName ?? '')" backFallback="/accueil" />

      @if (!child()?.expected) {
      <div class="segmented" role="tablist" [attr.aria-label]="T.ongletsLabel">
        @for (i of indicators; track i) {
          <button type="button" role="tab" [attr.aria-selected]="indicator() === i" (click)="indicator.set(i)">{{ T.onglets[i] }}</button>
        }
      </div>
      }

      @if (child()?.expected) {
        <div class="empty-state">
          <app-compagnon pose="croissance" [width]="180" />
          <h2>{{ T.attenduTitre }}</h2>
          <p>{{ T.attenduTexte }}</p>
        </div>
      } @else if (!hasAnyMeasure()) {
        <div class="empty-state">
          <app-compagnon pose="croissance" [width]="180" />
          <h2>{{ T.videTitre }}</h2>
          <p>{{ T.videTexte }}</p>
          <a class="btn" routerLink="/ajouter" [queryParams]="{ type: 'measure' }"><app-icon [icon]="Plus" />{{ T.ajouter }}</a>
        </div>
      } @else {
        @if (last(); as l) {
          <section class="last" aria-label="Dernière mesure">
            <div>
              <p class="last-date">{{ T.derniere(shortDate(l.date)) }}</p>
              <p class="last-value">{{ fmt(l.value) }}</p>
            </div>
            @if (l.percentile !== null) {
              <span class="pill">{{ percentile(l) }}</span>
            }
          </section>
        } @else {
          <section class="card">
            <p class="muted">{{ T.videOnglet(T.nomMesure[indicator()]) }}</p>
            <a class="btn small secondary" routerLink="/ajouter" [queryParams]="{ type: 'measure' }"><app-icon [icon]="Plus" />{{ T.ajouter }}</a>
          </section>
        }

        @if (corrected(); as c) {
          <div class="notice"><app-icon [icon]="Info" /><p>{{ c }}</p></div>
        }

        @if (points().length > 0) {
          <div class="chips" role="group" [attr.aria-label]="T.periode">
            @for (w of windows; track w.id) {
              <button type="button" class="chip growth" [attr.aria-pressed]="window().id === w.id" (click)="windowId.set(w.id)">{{ w.label }}</button>
            }
          </div>

          @if (loading()) {
            <p class="muted">{{ T.chargement }}</p>
          } @else if (!model()) {
            <p class="notice warn">{{ T.indisponible }}</p>
          } @else {
            <figure class="chart-card">
              <svg role="img" [attr.aria-label]="summary()" [attr.viewBox]="'0 0 ' + W + ' ' + H" width="100%" preserveAspectRatio="xMidYMid meet">
                <g stroke="#eef0f6" stroke-width="1">
                  @for (t of drawn().yTicks; track t.y) { <line [attr.x1]="P.l" [attr.x2]="P.r" [attr.y1]="t.y" [attr.y2]="t.y" /> }
                </g>
                <g font-family="Nunito, sans-serif" font-size="11" font-weight="700" fill="#5b6178">
                  @for (t of drawn().yTicks; track t.y) { <text [attr.x]="P.l - 6" [attr.y]="t.y + 4" text-anchor="end">{{ t.label }}</text> }
                  @for (t of drawn().xTicks; track t.x; let last = $last; let first = $first) { <text [attr.x]="t.x" [attr.y]="H - 14" [attr.text-anchor]="last ? 'end' : first ? 'start' : 'middle'">{{ t.label }}</text> }
                </g>
                <path [attr.d]="drawn().bandPath" fill="#ddf4f1" />
                <path [attr.d]="drawn().medianPath" stroke="#2e9c90" stroke-width="1.5" fill="none" />
                @if (drawn().todayX !== null) {
                  <line [attr.x1]="drawn().todayX" [attr.x2]="drawn().todayX" [attr.y1]="P.t - 4" [attr.y2]="P.b" stroke="#8b90a5" stroke-width="1" stroke-dasharray="3 4" />
                  <text [attr.x]="drawn().todayX! + (drawn().todayAnchor === 'start' ? 4 : -4)" [attr.y]="P.t + 4" [attr.text-anchor]="drawn().todayAnchor" font-family="Nunito, sans-serif" font-size="11" font-weight="800" fill="#5b6178">{{ T.aujourdhui }}</text>
                }
                @if (drawn().projPath) {
                  <path [attr.d]="drawn().projPath" stroke="#6c5ce7" stroke-width="2.5" stroke-dasharray="6 5" stroke-linecap="round" fill="none" />
                }
                <path [attr.d]="drawn().linePath" stroke="#0e6e65" stroke-width="2.5" stroke-linejoin="round" fill="none" />
                @for (d of drawn().dots; track $index) {
                  @if (d.last) {
                    <circle [attr.cx]="d.x" [attr.cy]="d.y" r="6.5" fill="#0e6e65" stroke="#fff" stroke-width="2.5" />
                  } @else {
                    <circle [attr.cx]="d.x" [attr.cy]="d.y" r="4.5" fill="#fff" stroke="#0e6e65" stroke-width="2.5" />
                  }
                }
              </svg>
              <figcaption class="visually-hidden">{{ summary() }}</figcaption>
            </figure>

            <ul class="legend">
              <li><span class="sw zone"></span>{{ T.legende.zone }}</li>
              <li><span class="sw med"></span>{{ T.legende.mediane }}</li>
              <li><span class="sw pt"></span>{{ T.legende.mesures(child()?.firstName ?? '') }}</li>
              <li><span class="sw proj"></span>{{ T.legende.tendance }}</li>
            </ul>
            <div class="notice"><app-icon [icon]="Info" /><p>{{ T.tendance }}</p></div>
          }
        }

        @if (points().length > 0) {
          <section aria-labelledby="titre-tableau">
            <h2 id="titre-tableau" class="visually-hidden">{{ T.tableau }}</h2>
            <table class="measures">
              <thead>
                <tr><th scope="col">{{ T.colDate }}</th><th scope="col">{{ T.colAge }}</th><th scope="col" class="num">{{ T.colValeur }}</th></tr>
              </thead>
              <tbody>
                @for (p of tableRows(); track p.entryId) {
                  <tr>
                    <td><a [routerLink]="['/entree', p.entryId]">{{ shortDate(p.date) }}</a></td>
                    <td class="muted">{{ ageText(p) }}</td>
                    <td class="num"><strong>{{ fmt(p.value) }}</strong>@if (p.percentile !== null) { <br /><span class="muted caption">{{ percentile(p) }}</span> }</td>
                  </tr>
                }
              </tbody>
            </table>
          </section>
        }

        <section class="source small muted" aria-label="Source des courbes">
          <p class="label">{{ T.source }}</p>
          @for (s of sources(); track s.key) {
            <p>{{ s.text }}</p>
          }
          @if (nonRelu()) { <p>{{ T.nonRelu }}</p> }
        </section>
      }

      <p class="small muted mention">{{ T.mention }}</p>
    </main>
  `,
  styles: `
    .last { background: #0e6e65; color: #fff; border-radius: var(--r-card); padding: 14px 16px; display: flex; align-items: center; justify-content: space-between; gap: var(--s-md); }
    .last-date { font-size: 13px; font-weight: 700; color: #d5f2ee; }
    .last-value { font-family: var(--font-heading); font-weight: 600; font-size: 30px; line-height: 1.1; }
    .pill { background: #fff; color: var(--growth-on-tint); border-radius: var(--r-chip); padding: 7px 12px; font-size: 13px; font-weight: 800; text-align: center; }
    .chart-card { margin: 0; background: var(--surface); border: 1.5px solid var(--border-soft); border-radius: var(--r-card); padding: 10px 6px 6px; }
    .chart-card svg { display: block; }
    .legend { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 12px; font-size: 12.5px; font-weight: 700; color: #3d4258; }
    .legend li { display: flex; align-items: flex-start; gap: 8px; }
    .sw { flex: none; margin-top: 3px; }
    .sw.zone { width: 18px; height: 12px; border-radius: 3px; background: #ddf4f1; border: 1px solid #b6e3dd; }
    .sw.med { width: 18px; height: 2px; background: #2e9c90; margin-top: 8px; }
    .sw.pt { width: 10px; height: 10px; border-radius: 50%; border: 2.5px solid #0e6e65; margin-top: 4px; }
    .sw.proj { width: 18px; height: 0; border-top: 2.5px dashed #6c5ce7; margin-top: 7px; }
    .measures { width: 100%; border-collapse: collapse; background: var(--surface); border-radius: 18px; overflow: hidden; font-size: 14px; }
    .measures th { text-align: left; font-size: 12px; color: var(--ink-muted); padding: 10px 14px 4px; font-weight: 800; }
    .measures td { padding: 8px 14px; border-top: 1px solid #eef0f6; vertical-align: middle; }
    .measures td a { display: inline-flex; align-items: center; min-height: var(--touch-min); font-weight: 700; color: var(--ink); text-decoration: none; }
    .measures .num { text-align: right; }
    .source p { margin: 0 0 2px; }
    .mention { text-align: center; }
  `,
})
export class CroissancePage {
  protected readonly T = TEXTES;
  protected readonly W = W;
  protected readonly H = H;
  protected readonly P = PLOT;
  protected readonly Info = Info;
  protected readonly Plus = Plus;
  protected readonly indicators = INDICATORS;
  protected readonly windows = WINDOWS;

  private readonly carnet = inject(CarnetService);
  private readonly referentiels = inject(ReferentielsService);

  protected readonly child = this.carnet.currentChild;
  protected readonly indicator = signal<GrowthIndicator>('height');
  protected readonly windowId = signal<AgeWindow['id'] | null>(null);

  private readonly tablesBy = signal<Partial<Record<GrowthIndicator, GrowthTable[] | 'error'>>>({});

  private readonly tables = computed<GrowthTable[]>(() => {
    const t = this.tablesBy()[this.indicator()];
    return Array.isArray(t) ? t : [];
  });
  protected readonly loading = computed(() => this.tablesBy()[this.indicator()] === undefined);

  protected readonly points = computed<MeasurePoint[]>(() => {
    const c = this.child();
    if (!c) return [];
    return measurePoints(this.indicator(), this.carnet.entries(), c, this.tables());
  });
  protected readonly last = computed(() => this.points().at(-1) ?? null);
  protected readonly hasAnyMeasure = computed(() => this.carnet.entries().some((e) => e.type === 'measure'));

  /** Âge d'aujourd'hui en mois OMS (corrigé si prématuré). */
  private readonly todayMonths = computed(() => {
    const c = this.child();
    if (!c) return 0;
    return daysToMonths(correctedAgeDays(c.birthDate, c.gestationalWeeks, todayIso()));
  });

  protected readonly window = computed<AgeWindow>(() => {
    const forced = this.windowId();
    if (forced) return WINDOWS.find((w) => w.id === forced)!;
    const l = this.last();
    return windowForAge(l ? l.chartMonths : Math.max(0, this.todayMonths()));
  });

  protected readonly model = computed<ChartModel | null>(() => {
    const tables = this.tables();
    if (tables.length === 0) return null;
    const m = buildChartModel(tables, this.points(), this.window(), this.todayMonths());
    return m.band.high.length === 0 ? null : m;
  });

  protected readonly drawn = computed<Drawn>(() => {
    const m = this.model();
    const empty: Drawn = { bandPath: '', medianPath: '', linePath: '', projPath: '', dots: [], xTicks: [], yTicks: [], todayX: null, todayAnchor: 'start' };
    if (!m) return empty;
    const x = linear(m.window.fromMonths, m.window.toMonths, PLOT.l, PLOT.r);
    const y = linear(m.yScale.min, m.yScale.max, PLOT.b, PLOT.t);
    const map = (pts: { m: number; v: number }[]) => pts.map((p) => ({ x: x(p.m), y: y(p.v) }));
    const dots = m.points.map((p, i) => ({ x: x(p.chartMonths), y: y(p.value), last: i === m.points.length - 1 && p === this.last() }));
    const todayX = m.todayMonths === null ? null : x(m.todayMonths);
    return {
      bandPath: bandPath(map(m.band.high), map(m.band.low)),
      medianPath: toPath(map(m.median)),
      linePath: toPath(dots),
      projPath: m.projection.length > 1 ? toPath(map(m.projection)) : '',
      dots,
      xTicks: m.xTicks.map((t) => ({ x: x(t.value), label: t.label })),
      yTicks: m.yScale.ticks.map((t) => ({ y: y(t), label: formatDecimal(t, 2) })),
      todayX,
      todayAnchor: todayX !== null && todayX > PLOT.r - 70 ? 'end' : 'start',
    };
  });

  protected readonly tableRows = computed(() => [...this.points()].reverse());

  protected readonly corrected = computed<string | null>(() => {
    const c = this.child();
    const l = this.last();
    if (!c || !l || !usesCorrectedAge(c, l.ageDays)) return null;
    return TEXTES.agecorrige(this.monthsLabel(l.chartDays), this.monthsLabel(l.ageDays), c.gestationalWeeks);
  });

  protected readonly sources = computed(() => {
    const seen = new Map<string, string>();
    for (const t of this.tables()) {
      const key = `${t.meta.source.title}|${t.meta.version}`;
      if (!seen.has(key)) {
        const date = t.meta.publishedAt ?? t.meta.transcribedAt;
        seen.set(key, `${t.meta.source.publisher} · ${t.meta.source.title} · ${TEXTES.version(t.meta.version, date ? formatDateFr(date, 'day', { withYear: true }) : null)}`);
      }
    }
    return [...seen].map(([key, text]) => ({ key, text }));
  });
  protected readonly nonRelu = computed(() => this.tables().some((t) => t.meta.status === 'transcrit-non-relu'));

  protected readonly summary = computed(() => {
    const m = this.model();
    const c = this.child();
    if (!m || !c) return '';
    const l = this.last();
    const mesure = TEXTES.nomMesure[this.indicator()];
    const parts = [
      TEXTES.resume.intro(mesure, c.firstName, this.axisLabel(m.window.fromMonths), this.axisLabel(m.window.toMonths)),
      TEXTES.resume.mesures(m.points.length),
    ];
    if (l) {
      // Même âge que celui de la courbe : corrigé pour un prématuré, réel sinon.
      const age = l.chartDays !== l.ageDays ? TEXTES.resume.ageCorrige(this.monthsLabel(l.chartDays)) : formatAge(c.birthDate, l.date);
      parts.push(TEXTES.resume.derniere(this.fmt(l.value), age, l.percentile !== null ? this.percentile(l) : ''));
    }
    if (m.projection.length > 1) parts.push(TEXTES.resume.tendance);
    return parts.join(' ');
  });

  constructor() {
    effect(() => {
      const c = this.child();
      const ind = this.indicator();
      if (!c || this.tablesBy()[ind] !== undefined) return;
      this.referentiels.growthTables(ind, c.sex).then(
        (t) => this.tablesBy.update((s) => ({ ...s, [ind]: t })),
        () => this.tablesBy.update((s) => ({ ...s, [ind]: 'error' })),
      );
    });
  }

  protected fmt(v: number): string {
    return formatValue(this.indicator(), v);
  }
  protected percentile(p: MeasurePoint): string {
    return percentileLabel(p.percentile);
  }
  protected shortDate(iso: string): string {
    return formatDateFr(iso, 'day', { withYear: true });
  }
  protected ageText(p: MeasurePoint): string {
    const c = this.child();
    if (!c) return '';
    const real = formatAge(c.birthDate, p.date);
    return usesCorrectedAge(c, p.ageDays) && p.chartDays !== p.ageDays ? TEXTES.agePremature(real, this.monthsLabel(p.chartDays)) : real;
  }

  private monthsLabel(days: number): string {
    if (days < 0) return 'avant le terme';
    if (days < 31) return `${days} jour${days > 1 ? 's' : ''}`;
    return `${Math.floor(daysToMonths(days))} mois`;
  }
  private axisLabel(months: number): string {
    return months < 24 || months === 24 ? `${months} mois` : `${months / 12} ans`;
  }
}
