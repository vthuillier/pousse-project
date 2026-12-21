// Réglages des rappels : notifications locales pour toute la famille, propres à ce téléphone.
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RemindersService } from '../../features/contracts';
import type { ReminderPrefs } from '../../features/health-logic';
import { CompagnonComponent } from '../../shared/compagnon';
import { PageHeaderComponent } from '../../shared/page-header';

type Kind = 'appointments' | 'vaccines' | 'exams' | 'pregnancy';

const TEXTES = {
  titre: 'Rappels',
  intro: 'Pousse vous prévient sur ce téléphone, pour tous les enfants du carnet. Les rappels ne passent par aucun serveur.',
  quoi: 'Me rappeler',
  types: {
    appointments: ['Les rendez-vous', 'À l’heure choisie sur chaque rendez-vous.'],
    vaccines: ['Les vaccins', 'Les étapes du calendrier vaccinal.'],
    exams: ['Les examens obligatoires', 'Les 20 examens de suivi de l’enfant.'],
    pregnancy: ['Le suivi de grossesse', 'Les consultations mois par mois.'],
  } as Record<Kind, [string, string]>,
  quand: 'Pour les vaccins, examens et la grossesse',
  delais: { 7: '7 jours avant', 3: '3 jours avant', 1: 'La veille', 0: 'Le jour même' } as Record<number, string>,
  heure: 'Le rappel arrive à 9 h.',
  discretion: 'Le texte reste discret : le prénom et le moment, jamais l’objet du rendez-vous ni le vaccin.',
  refus: 'Les notifications sont bloquées pour Pousse. Autorisez-les dans les réglages du téléphone (Applications, Pousse, Notifications).',
  autoriser: 'Autoriser les notifications',
  indispo: 'Les rappels fonctionnent dans l’app Android.',
};

const DELAIS: ReminderPrefs['leadDays'][] = [7, 3, 1, 0];
const KINDS: Kind[] = ['appointments', 'vaccines', 'exams', 'pregnancy'];

@Component({
  selector: 'app-rappels-page',
  imports: [PageHeaderComponent, CompagnonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page no-nav rise">
      <app-page-header [title]="T.titre" backFallback="/reglages" />
      <app-compagnon pose="calendrier" [width]="140" />
      <p class="muted">{{ T.intro }}</p>

      @switch (permission()) {
        @case ('unavailable') { <p class="notice">{{ T.indispo }}</p> }
        @case ('denied') { <p class="notice warn" role="alert">{{ T.refus }}</p> }
        @case ('prompt') { <button type="button" class="btn block" (click)="ask()">{{ T.autoriser }}</button> }
      }

      <section aria-labelledby="r-quoi">
        <h2 id="r-quoi">{{ T.quoi }}</h2>
        <div class="list">
          @for (k of kinds; track k) {
            <label class="row-item toggle">
              <span class="grow"><span class="title">{{ T.types[k][0] }}</span><span class="sub">{{ T.types[k][1] }}</span></span>
              <input type="checkbox" role="switch" [checked]="prefs()[k]" (change)="set(k, $any($event.target).checked)" />
            </label>
          }
        </div>
      </section>

      <section aria-labelledby="r-quand">
        <h2 id="r-quand">{{ T.quand }}</h2>
        <div class="chips" role="radiogroup" aria-labelledby="r-quand">
          @for (d of delais; track d) {
            <button type="button" class="chip" role="radio" [attr.aria-checked]="prefs().leadDays === d" [attr.aria-pressed]="prefs().leadDays === d" (click)="lead(d)">{{ T.delais[d] }}</button>
          }
        </div>
        <p class="small muted">{{ T.heure }}</p>
      </section>

      <p class="small muted">{{ T.discretion }}</p>
    </main>
  `,
  styles: `
    app-compagnon { align-self: center; }
    section { display: flex; flex-direction: column; gap: var(--s-md); }
    .list { display: flex; flex-direction: column; gap: var(--s-sm); }
    .toggle { cursor: pointer; }
    .toggle .grow { display: flex; flex-direction: column; }
    .toggle .sub { font-size: var(--fs-small); color: var(--muted); }
    /* Interrupteur : case à cocher native restylée (role="switch"). */
    .toggle input {
      appearance: none; flex: none; width: 52px; height: 32px; border-radius: 16px; margin: 0;
      background: var(--border); position: relative; cursor: pointer; transition: background 200ms var(--ease-out);
    }
    .toggle input::after {
      content: ''; position: absolute; top: 3px; left: 3px; width: 26px; height: 26px; border-radius: 50%;
      background: #fff; box-shadow: 0 1px 4px rgb(0 0 0 / 20%); transition: transform 260ms var(--ease-spring);
    }
    .toggle input:checked { background: var(--growth); }
    .toggle input:checked::after { transform: translateX(20px); }
    .toggle input:focus-visible { outline: 3px solid var(--action); outline-offset: 2px; }
  `,
})
export class RappelsPage {
  protected readonly T = TEXTES;
  protected readonly kinds = KINDS;
  protected readonly delais = DELAIS;
  private readonly reminders = inject(RemindersService);
  protected readonly prefs = this.reminders.prefs;
  protected readonly permission = computed(() => this.reminders.permission());

  protected set(k: Kind, on: boolean): void {
    this.reminders.setPrefs({ ...this.prefs(), [k]: on });
  }

  protected lead(d: ReminderPrefs['leadDays']): void {
    this.reminders.setPrefs({ ...this.prefs(), leadDays: d });
  }

  protected ask(): void {
    void this.reminders.requestPermission();
  }
}
