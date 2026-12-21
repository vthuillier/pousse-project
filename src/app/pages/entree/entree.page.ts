// Détail d'une entrée (/entree/:id) : lecture, modification (correction), suppression définitive.
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { CalendarPlus, Pencil, Trash2 } from 'lucide';
import type { AppointmentPayload, ContentPayload, Entry } from '../../core/model';
import { Agenda, appointmentEvent } from '../../features/agenda';
import { CarnetService } from '../../core/services';
import { RemindersService } from '../../features/contracts';
import { ConfirmSheetComponent } from '../../shared/confirm-sheet';
import { EntryFormComponent, EntryFormResult } from '../../shared/entry-form';
import { detailRows, entryTitle, mediaIdsOf, TYPE_META } from '../../shared/entry-meta';
import { formatAge } from '../../shared/format';
import { IconComponent } from '../../shared/icon';
import { MediaImgComponent } from '../../shared/media-img';
import { NavBack } from '../../shared/nav-back';
import { PageHeaderComponent } from '../../shared/page-header';
import { PhotoViewerComponent } from '../../shared/photo-viewer';
import { ToastService } from '../../shared/toast';

const TEXTES = {
  introuvable: 'Cette entrée est introuvable. Elle a peut-être été supprimée.',
  retour: 'Retour',
  corrige: 'Corrigé',
  corrigeAide: 'Cette entrée a été corrigée. Le carnet garde l’historique des modifications.',
  age: (a: string) => `À ${a}`,
  modifier: 'Modifier',
  agenda: 'Ajouter à mon agenda',
  agendaAide: 'Copie le rendez-vous dans l’agenda du téléphone (Google Agenda…). Là-bas, il n’est plus chiffré.',
  agendaAucun: 'Aucune application d’agenda sur ce téléphone.',
  supprimer: 'Supprimer',
  modifierTitre: 'Modifier l’entrée',
  enregistrer: 'Enregistrer les modifications',
  annulerEdition: 'Annuler',
  photos: 'Photos',
  voirPhoto: (n: number) => `Agrandir la photo ${n}`,
  confirmTitre: 'Supprimer cette entrée ?',
  confirmTexte:
    'La suppression est définitive. L’entrée et ses photos seront effacées de ce téléphone et leur clé de chiffrement sera détruite : il sera impossible de les récupérer, même avec la clé de secours.',
  confirmOui: 'Supprimer définitivement',
  confirmation: 'Entrée supprimée',
  corrConfirmation: 'Modification enregistrée',
  erreur: 'L’opération a échoué. Rien n’a été modifié : réessayez.',
};

@Component({
  selector: 'app-entree-page',
  imports: [PageHeaderComponent, IconComponent, EntryFormComponent, MediaImgComponent, ConfirmSheetComponent, PhotoViewerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page no-nav">
      @if (entry(); as e) {
        <app-page-header [title]="meta().label" backFallback="/fil" />
        @if (!editing()) {
          <section class="card hero">
            <span class="icon-badge" [class]="meta().domain"><app-icon [icon]="meta().icon" /></span>
            <div>
              <h2>{{ title() }}</h2>
              @if (age(); as a) { <p class="small muted">{{ T.age(a) }}</p> }
            </div>
          </section>
          @if (e.corrected) { <p class="notice" role="status"><span class="label">{{ T.corrige }}</span> — {{ T.corrigeAide }}</p> }
          <dl class="card rows">
            @for (r of rows(); track r.label) {
              <div class="r"><dt class="muted small label">{{ r.label }}</dt><dd>{{ r.value }}</dd></div>
            }
          </dl>
          @if (media().length) {
            <section aria-labelledby="e-ph">
              <h2 id="e-ph" class="sec">{{ T.photos }}</h2>
              <div class="grid">
                @for (id of media(); track id; let i = $index) {
                  <button type="button" class="cell" [attr.aria-label]="T.voirPhoto(i + 1)" (click)="viewing.set(i)"><app-media-img [mediaId]="id" /></button>
                }
              </div>
            </section>
          }
          @if (appointment(); as a) {
            <div class="agenda">
              <button type="button" class="btn block outline" (click)="toAgenda(a)"><app-icon [icon]="CalendarPlus" /> {{ T.agenda }}</button>
              <p class="small muted">{{ T.agendaAide }}</p>
            </div>
          }
          @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }
          <div class="actions">
            <button type="button" class="btn secondary" (click)="editing.set(true)"><app-icon [icon]="Pencil" /> {{ T.modifier }}</button>
            <button type="button" class="btn danger" (click)="askDelete.set(true)"><app-icon [icon]="Trash2" /> {{ T.supprimer }}</button>
          </div>
        } @else {
          <h2>{{ T.modifierTitre }}</h2>
          @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }
          <app-entry-form [type]="e.type" [childId]="e.childId" [initial]="e" [busy]="busy()" [submitLabel]="T.enregistrer" (submitted)="correct($event)">
            <button type="button" class="btn outline block" (click)="editing.set(false)">{{ T.annulerEdition }}</button>
          </app-entry-form>
        }
        <app-photo-viewer [ids]="media()" [(index)]="viewing" />
        <app-confirm-sheet [open]="askDelete()" [title]="T.confirmTitre" [message]="T.confirmTexte" [confirmLabel]="T.confirmOui" [danger]="true" [busy]="busy()" (confirmed)="remove()" (cancelled)="askDelete.set(false)" />
      } @else {
        <app-page-header title="" backFallback="/fil" />
        <p class="notice warn" role="alert">{{ T.introuvable }}</p>
      }
    </main>
  `,
  styles: `
    .hero { display: flex; align-items: center; gap: var(--s-md); }
    .hero h2 { overflow-wrap: anywhere; }
    .rows { margin: 0; display: flex; flex-direction: column; gap: var(--s-md); }
    .r dd { margin: 2px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; font-weight: 600; }
    .sec { margin-bottom: var(--s-md); }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
    .cell { aspect-ratio: 1; padding: 0; border: 0; border-radius: 14px; overflow: hidden; cursor: pointer; background: var(--border-soft); }
    .actions { display: grid; grid-template-columns: 1fr 1fr; gap: var(--s-md); }
    .agenda { display: flex; flex-direction: column; gap: var(--s-xs, 4px); }
  `,
})
export class EntreePage {
  protected readonly T = TEXTES;
  protected readonly Pencil = Pencil;
  protected readonly Trash2 = Trash2;
  protected readonly CalendarPlus = CalendarPlus;
  /** Rendez-vous à venir encore prévu : seul cas où l'ajout à l'agenda a du sens. */
  protected readonly appointment = computed<AppointmentPayload | null>(() => {
    const e = this.entry();
    if (e?.type !== 'appointment') return null;
    const p = e.payload as AppointmentPayload;
    return p.status === 'planned' && p.dateTime ? p : null;
  });

  protected async toAgenda(p: AppointmentPayload): Promise<void> {
    this.error.set('');
    try {
      await Agenda.add(appointmentEvent(p, this.carnet.currentChild()?.firstName ?? ''));
    } catch (e) {
      this.error.set((e as { code?: string })?.code === 'NO_CALENDAR' ? TEXTES.agendaAucun : TEXTES.erreur);
    }
  }
  private readonly carnet = inject(CarnetService);
  private readonly nav = inject(NavBack);
  private readonly toast = inject(ToastService);
  private readonly reminders = inject(RemindersService, { optional: true });

  /** Paramètre de route :id (liaison de composant). */
  readonly id = input.required<string>();

  protected readonly entry = computed<Entry | null>(() => this.carnet.entries().find((e) => e.id === this.id()) ?? null);
  protected readonly meta = computed(() => TYPE_META[this.entry()?.type ?? 'memory']);
  protected readonly title = computed(() => (this.entry() ? entryTitle(this.entry() as Entry) : ''));
  protected readonly rows = computed(() => (this.entry() ? detailRows(this.entry() as Entry) : []));
  protected readonly media = computed(() => (this.entry() ? mediaIdsOf(this.entry() as Entry) : []));
  protected readonly age = computed(() => {
    const e = this.entry();
    const c = this.carnet.currentChild();
    if (!e || !c || e.occurredPrecision !== 'day' || e.type === 'appointment') return '';
    return e.occurredAt >= c.birthDate ? formatAge(c.birthDate, e.occurredAt) : '';
  });

  protected readonly editing = signal(false);
  protected readonly askDelete = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly viewing = signal<number | null>(null);

  protected async correct(r: EntryFormResult): Promise<void> {
    const e = this.entry();
    if (!e) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.carnet.correct(e.id, r.payload as ContentPayload as never, r.occurredAt, r.occurredPrecision);
      if (e.type === 'appointment') void this.reminders?.resync().catch(() => undefined);
      this.editing.set(false);
      this.toast.show(TEXTES.corrConfirmation);
    } catch {
      this.error.set(TEXTES.erreur);
    } finally {
      this.busy.set(false);
    }
  }

  protected async remove(): Promise<void> {
    const e = this.entry();
    if (!e) return;
    this.busy.set(true);
    try {
      await this.carnet.remove(e.id);
      if (e.type === 'appointment') void this.reminders?.resync().catch(() => undefined);
      this.askDelete.set(false);
      this.toast.show(TEXTES.confirmation);
      this.nav.back('/fil');
    } catch {
      this.askDelete.set(false);
      this.error.set(TEXTES.erreur);
    } finally {
      this.busy.set(false);
    }
  }
}
