import { CompagnonComponent } from '../../shared/compagnon';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { HeartPulse, Printer, Share2, TriangleAlert } from 'lucide';
import { CarnetService } from '../../core/services';
import { EmergencySection, PdfService, ReferentielsService } from '../../features/contracts';
import { birthLabel, EMERGENCY_LABELS, EMERGENCY_ORDER, emergencyRows } from '../../features/emergency-data';
import { formatDateLong, todayIso } from '../../features/health-logic';
import { isNative, printBlob, shareFile } from '../../features/share-file';
import { VaccineCalendar } from '../../referentiels/types';
import { IconComponent } from '../../shared/icon';
import { PageHeaderComponent } from '../../shared/page-header';

const TEXTES = {
  titre: "Fiche d'urgence",
  kicker: "Fiche d'urgence",
  nee: (prenom: string, date: string) => `${prenom} · né(e) le ${date}`,
  aJourAu: (date: string) => `À jour au ${date}`,
  surLaFiche: 'Sur la fiche',
  avertissement: "Une fois partagée, cette fiche n'est plus chiffrée. Donnez-la seulement à des personnes de confiance.",
  generee: "Le PDF est généré sur cet appareil, rien n'est envoyé à un serveur.",
  partager: 'Partager le PDF',
  imprimer: 'Imprimer',
  generation: 'Génération…',
  erreur: "Le PDF n'a pas pu être généré. Réessayez.",
  aRenseigner: "Ajoutez ces informations dans la fiche de l'enfant ou dans Santé.",
  mention: "Ces informations ne remplacent pas l'avis d'un professionnel de santé.",
  aucuneRubrique: 'Choisissez au moins une rubrique.',
  fichier: (prenom: string, date: string) => `fiche-urgence-${prenom.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase()}-${date}.pdf`,
};

@Component({
  selector: 'app-urgence-page',
  imports: [CompagnonComponent, IconComponent, PageHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page no-nav">
      <app-page-header [title]="T.titre" backFallback="/sante" />

      @if (child()?.expected) {
        <div class="empty-state">
          <app-compagnon pose="endormi" [width]="170" />
          <p>La fiche d’urgence de l’enfant sera disponible après sa naissance.</p>
        </div>
      } @else if (child(); as c) {
        <section class="sheet-preview" aria-label="Aperçu de la fiche">
          <div class="band">
            <div>
              <span class="kicker">{{ T.kicker }}</span>
              <span class="who">{{ T.nee(c.firstName, birth()) }}</span>
            </div>
            <app-icon [icon]="HeartPulse" />
          </div>
          <dl class="rows">
            @for (r of rows(); track r.section) {
              <div class="r">
                <dt>{{ r.label }}</dt>
                <dd [class.missing]="r.missing">{{ r.value }}</dd>
              </div>
            } @empty {
              <p class="muted small">{{ T.aucuneRubrique }}</p>
            }
          </dl>
          <span class="pill">{{ T.aJourAu(today()) }}</span>
        </section>

        <section aria-labelledby="sur-la-fiche">
          <h2 id="sur-la-fiche" class="h-small">{{ T.surLaFiche }}</h2>
          <ul class="switches">
            @for (s of order; track s) {
              <li>
                <button type="button" class="switch" role="switch" [attr.aria-checked]="isOn(s)" (click)="toggle(s)">
                  <span class="lbl">{{ labels[s] }}</span>
                  <span class="track" aria-hidden="true"><span class="knob"></span></span>
                </button>
              </li>
            }
          </ul>
        </section>

        <div class="notice danger" role="note">
          <app-icon [icon]="TriangleAlert" />
          <p>{{ T.avertissement }}</p>
        </div>
        <p class="small muted">{{ T.generee }} {{ T.mention }}</p>

        @if (error()) { <p class="notice danger" role="alert">{{ T.erreur }}</p> }

        <div class="buttons">
          @if (!native) {
            <button type="button" class="btn outline" [disabled]="busy() || sections().length === 0" (click)="print()"><app-icon [icon]="Printer" />{{ T.imprimer }}</button>
          }
          <button type="button" class="btn grow" [disabled]="busy() || sections().length === 0" (click)="share()">
            <app-icon [icon]="Share2" />{{ busy() ? T.generation : T.partager }}
          </button>
        </div>
      }
    </main>
  `,
  styles: `
    .sheet-preview { background: var(--surface); border: 1.5px solid var(--border-soft); border-radius: var(--r-card); overflow: hidden; padding-bottom: var(--s-md); }
    .band { background: var(--health-text); color: #fff; padding: var(--s-md) var(--s-lg); display: flex; align-items: center; justify-content: space-between; font-size: 28px; }
    .band > div { display: flex; flex-direction: column; font-size: 15px; }
    .kicker { font-size: 12px; font-weight: 800; letter-spacing: 1px; text-transform: uppercase; }
    .who { font-family: var(--font-heading); font-weight: 600; font-size: 20px; }
    .rows { margin: 0; padding: 4px var(--s-lg) 0; }
    .r { display: flex; justify-content: space-between; gap: var(--s-md); padding: 10px 0; border-bottom: 1px solid #eef0f6; font-size: 14px; }
    dt { font-weight: 700; color: var(--ink-muted); flex: none; max-width: 45%; }
    dd { margin: 0; font-weight: 800; text-align: right; white-space: pre-line; overflow-wrap: anywhere; }
    dd.missing { color: var(--reminder-on-tint); }
    .pill { display: inline-block; margin: var(--s-sm) var(--s-lg) 0; background: var(--reminder-tint); color: var(--reminder-on-tint); border-radius: var(--r-chip); padding: 5px 10px; font-size: 12px; font-weight: 800; }
    .h-small { font-size: 15px; font-family: var(--font-body); font-weight: 800; margin-bottom: var(--s-sm); }
    .switches { list-style: none; margin: 0; padding: 0; }
    .switch { width: 100%; min-height: var(--touch-min); display: flex; align-items: center; justify-content: space-between; background: none; border: 0; padding: 0; cursor: pointer; font-weight: 700; font-size: 15px; text-align: left; }
    .track { width: 46px; height: 28px; border-radius: 14px; background: #8b90a5; position: relative; flex: none; transition: background 0.15s; }
    .knob { position: absolute; left: 3px; top: 3px; width: 22px; height: 22px; border-radius: 50%; background: #fff; transition: transform 0.15s; }
    .switch[aria-checked='true'] .track { background: var(--growth); }
    .switch[aria-checked='true'] .knob { transform: translateX(18px); }
    .buttons { display: flex; gap: 10px; margin-top: var(--s-sm); }
    .buttons .grow { flex: 2; }
    .buttons .outline { flex: 1; }
  `,
})
export class UrgencePage {
  protected readonly T = TEXTES;
  protected readonly HeartPulse = HeartPulse;
  protected readonly Printer = Printer;
  protected readonly Share2 = Share2;
  protected readonly TriangleAlert = TriangleAlert;
  protected readonly order = EMERGENCY_ORDER;
  protected readonly labels = EMERGENCY_LABELS;
  protected readonly native = isNative();

  private readonly carnet = inject(CarnetService);
  private readonly referentiels = inject(ReferentielsService);
  private readonly pdf = inject(PdfService);

  protected readonly child = this.carnet.currentChild;
  private readonly calendar = signal<VaccineCalendar | null>(null);
  // Rubriques cochées : toutes, sauf les notes quand il n'y en a pas.
  private readonly off = signal<Set<EmergencySection>>(new Set());
  protected readonly busy = signal(false);
  protected readonly error = signal(false);

  protected readonly sections = computed(() => EMERGENCY_ORDER.filter((s) => !this.off().has(s)));
  protected readonly birth = computed(() => birthLabel(this.child()?.birthDate ?? '0000-00-00'));
  protected readonly today = computed(() => formatDateLong(todayIso()));
  protected readonly rows = computed(() => {
    const c = this.child();
    if (!c) return [];
    return emergencyRows(c, this.carnet.entries(), this.calendar(), this.sections(), todayIso());
  });

  constructor() {
    this.referentiels.vaccineCalendar().then((c) => this.calendar.set(c), () => this.calendar.set(null));
    if (!this.carnet.currentChild()?.emergencyNotes?.trim()) this.off.set(new Set<EmergencySection>(['notes']));
  }

  protected isOn(s: EmergencySection): boolean {
    return !this.off().has(s);
  }

  protected toggle(s: EmergencySection): void {
    const next = new Set(this.off());
    if (next.has(s)) next.delete(s);
    else next.add(s);
    this.off.set(next);
  }

  private async build(): Promise<{ blob: Blob; name: string } | null> {
    const c = this.child();
    if (!c) return null;
    this.busy.set(true);
    this.error.set(false);
    try {
      const blob = await this.pdf.emergencySheet(c, this.sections());
      return { blob, name: TEXTES.fichier(c.firstName, todayIso()) };
    } catch {
      this.error.set(true);
      return null;
    } finally {
      this.busy.set(false);
    }
  }

  protected async share(): Promise<void> {
    const out = await this.build();
    if (!out) return;
    try {
      await shareFile(out.blob, out.name, TEXTES.titre);
    } catch {
      this.error.set(true);
    }
  }

  protected async print(): Promise<void> {
    const out = await this.build();
    if (out) printBlob(out.blob);
  }
}
