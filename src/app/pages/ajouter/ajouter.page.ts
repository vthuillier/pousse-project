// Écran 5 : Ajout rapide (Ajout.dc.html), présenté comme une feuille du bas plein écran.
// Paramètres de requête : ?type=measure|vaccine|appointment|memory|photo|document|exam|treatment|allergy
// et ?stepId=<id d'étape du calendrier vaccinal> (pré-remplit le vaccin).
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { X } from 'lucide';
import type { ContentType } from '../../core/model';
import { CarnetService, NewEntry } from '../../core/services';
import { ReferentielsService, RemindersService } from '../../features/contracts';
import { EntryFormComponent, EntryFormResult, VaccinePrefill } from '../../shared/entry-form';
import { CONTENT_TYPES, TYPE_META } from '../../shared/entry-meta';
import { IconComponent } from '../../shared/icon';
import { NavBack } from '../../shared/nav-back';
import { ToastService } from '../../shared/toast';

const TEXTES = {
  titre: (prenom: string) => `Ajouter pour ${prenom}`,
  fermer: 'Fermer',
  types: 'Type d’entrée',
  autres: 'Autres',
  formTitre: {
    measure: 'Nouvelle mesure',
    vaccine: 'Nouveau vaccin',
    appointment: 'Nouveau rendez-vous',
    memory: 'Nouveau souvenir',
    photo: 'Nouvelle photo',
    document: 'Nouveau document',
    exam: 'Nouvel examen',
    treatment: 'Nouveau traitement',
    allergy: 'Nouvelle allergie',
  } as Record<ContentType, string>,
  enregistrer: 'Enregistrer',
  bas: 'Enregistré sur ce téléphone.',
  confirmation: 'Enregistré',
  erreur: 'L’enregistrement a échoué. Rien n’a été perdu : réessayez.',
};

const MAIN: ContentType[] = ['measure', 'vaccine', 'appointment', 'memory', 'photo', 'document'];
const OTHER: ContentType[] = ['exam', 'treatment', 'allergy'];
/** Avant la naissance : pas de mesure ni de vaccin de l'enfant. */
const MAIN_EXPECTED: ContentType[] = ['photo', 'memory', 'appointment', 'document'];

@Component({
  selector: 'app-ajouter-page',
  imports: [IconComponent, EntryFormComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'close()' },
  template: `
    <div class="backdrop">
      <main class="sheet-full">
        <div class="sheet-handle" aria-hidden="true"></div>
        <header class="head">
          <h1>{{ T.titre(prenom()) }}</h1>
          <button type="button" class="icon-btn" [attr.aria-label]="T.fermer" (click)="close()"><app-icon [icon]="X" /></button>
        </header>

        <div class="grid" role="group" [attr.aria-label]="T.types">
          @for (t of main(); track t) {
            <button type="button" class="type" [class]="meta[t].domain" [attr.aria-pressed]="selected() === t" (click)="selected.set(t)">
              <app-icon [icon]="meta[t].icon" />
              <span>{{ meta[t].label }}</span>
            </button>
          }
        </div>
        <div class="chips others" role="group" [attr.aria-label]="T.autres">
          <span class="small muted label">{{ T.autres }}</span>
          @for (t of other; track t) {
            <button type="button" class="chip" [attr.aria-pressed]="selected() === t" (click)="selected.set(t)">{{ meta[t].label }}</button>
          }
        </div>

        <h2>{{ T.formTitre[selected()] }}</h2>
        @if (child(); as c) {
          <app-entry-form [type]="selected()" [childId]="c.id" [vaccinePrefill]="prefill()" [busy]="busy()" [submitLabel]="T.enregistrer" (submitted)="save($event)" />
        }
        @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }
        <p class="foot small muted">{{ T.bas }}</p>
      </main>
    </div>
  `,
  styles: `
    .backdrop { position: fixed; inset: 0; background: #9a9db0; display: flex; align-items: flex-end; justify-content: center; }
    .sheet-full { width: 100%; max-width: 560px; height: calc(100% - var(--safe-top) - 36px); overflow-y: auto; background: var(--surface); border-radius: var(--r-sheet) var(--r-sheet) 0 0; padding: var(--s-md) var(--s-xl) calc(var(--safe-bottom) + var(--s-xxl)); display: flex; flex-direction: column; gap: var(--s-lg); }
    .head { display: flex; align-items: center; justify-content: space-between; gap: var(--s-md); }
    .head h1 { font-size: 26px; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--s-md); }
    .type { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; min-height: 76px; border-radius: 18px; border: 2px solid transparent; font-weight: 800; font-size: 14px; cursor: pointer; font-size-adjust: none; }
    .type app-icon { font-size: 24px; }
    .type.growth { background: var(--growth-tint); color: var(--growth-on-tint); }
    .type.health { background: var(--health-tint); color: var(--health-on-tint); }
    .type.reminder { background: var(--reminder-tint); color: var(--reminder-on-tint); }
    .type.memory { background: var(--memory-tint); color: var(--memory-on-tint); }
    .type.action { background: var(--action-tint); color: var(--action-on-tint); }
    .type[aria-pressed='true'] { border-color: currentColor; }
    .others { align-items: center; }
    .foot { text-align: center; }
  `,
})
export class AjouterPage {
  protected readonly T = TEXTES;
  protected readonly X = X;
  protected readonly main = computed(() => (this.carnet.currentChild()?.expected ? MAIN_EXPECTED : MAIN));
  protected readonly other = OTHER;
  protected readonly meta = TYPE_META;

  private readonly carnet = inject(CarnetService);
  private readonly nav = inject(NavBack);
  private readonly toast = inject(ToastService);
  private readonly refs = inject(ReferentielsService, { optional: true });
  private readonly reminders = inject(RemindersService, { optional: true });

  /** Paramètres de requête (liaison de composant activée par le routeur). */
  readonly type = input<string | undefined>();
  readonly stepId = input<string | undefined>();

  protected readonly child = this.carnet.currentChild;
  protected readonly prenom = computed(() => this.child()?.firstName ?? '');
  protected readonly selected = signal<ContentType>(this.carnet.currentChild()?.expected ? 'photo' : 'measure');
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly prefill = signal<VaccinePrefill | null>(null);

  constructor() {
    effect(() => {
      const t = this.type();
      if (t && (CONTENT_TYPES as string[]).includes(t)) this.selected.set(t as ContentType);
    });
    effect(() => {
      const step = this.stepId();
      if (!step) return this.prefill.set(null);
      this.selected.set('vaccine');
      this.prefill.set({ stepId: step });
      void this.loadStep(step);
    });
  }

  private async loadStep(stepId: string): Promise<void> {
    if (!this.refs) return;
    try {
      const cal = await this.refs.vaccineCalendar();
      const step = cal.steps.find((s) => s.id === stepId);
      if (step) this.prefill.set({ stepId, name: step.vaccines.map((v) => v.name).join(', ') });
    } catch {
      // Calendrier indisponible : le formulaire reste utilisable, sans pré-remplissage.
    }
  }

  protected close(): void {
    this.nav.back('/accueil');
  }

  protected async save(r: EntryFormResult): Promise<void> {
    const c = this.child();
    if (!c || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const entry = { childId: c.id, type: r.type, occurredAt: r.occurredAt, occurredPrecision: r.occurredPrecision, payload: r.payload } as NewEntry<ContentType>;
      await this.carnet.add(entry);
      if (r.type === 'appointment') void this.reminders?.resync().catch(() => undefined);
      this.toast.show(TEXTES.confirmation);
      this.nav.back('/accueil');
    } catch {
      this.error.set(TEXTES.erreur);
    } finally {
      this.busy.set(false);
    }
  }
}
