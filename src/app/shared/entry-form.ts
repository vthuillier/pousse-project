// Formulaire de saisie / modification d'une entrée du carnet (tous les types de contenu).
// Utilisé par l'écran « Ajouter » (création) et par « Entrée » (modification → carnet.correct).
//
// Usage :
//   <app-entry-form [type]="'measure'" [childId]="child.id" [initial]="entry | null"
//                   [vaccinePrefill]="{ stepId, name }" [busy]="saving()" submitLabel="Enregistrer"
//                   (submitted)="onSubmit($event)" />
// `submitted` émet { type, occurredAt, occurredPrecision, payload } ; les nouvelles photos sont
// chiffrées (carnet.addMedia) AVANT l'émission et leurs identifiants sont dans le payload.
// Le composant ne déclenche aucune écriture d'entrée : l'appelant fait carnet.add / carnet.correct.
import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { Camera, ImagePlus, X } from 'lucide';
import type {
  AppointmentPayload,
  ContentPayload,
  ContentType,
  DocumentPayload,
  Entry,
  MeasurePayload,
  Precision,
} from '../core/model';
import { SECTION_OF } from '../core/model';
import { CarnetService } from '../core/services';
import { ApproxDateComponent } from './approx-date';
import { DOCUMENT_KINDS } from './entry-meta';
import { formatDecimal, isoForPrecision, nowTimeLocal, parseDecimal, todayIso } from './format';
import { IconComponent } from './icon';
import { MediaImgComponent } from './media-img';
import { pickPhotos } from './photo-picker';
import { UnitInputComponent } from './unit-input';

export interface EntryFormResult {
  type: ContentType;
  occurredAt: string;
  occurredPrecision: Precision;
  payload: ContentPayload;
}

export interface VaccinePrefill {
  stepId?: string;
  name?: string;
}

const TEXTES = {
  today: 'Aujourd’hui',
  otherDate: 'Autre date',
  date: 'Date',
  height: 'Taille',
  weight: 'Poids',
  head: 'Périmètre crânien',
  optional: 'facultatif',
  measuredBy: 'Mesuré par',
  me: 'Moi',
  doctor: 'Un médecin',
  note: 'Note',
  noteOptional: 'Note (facultatif)',
  vaccineName: 'Vaccin',
  vaccineNamePh: 'Ex. Hexavalent',
  batch: 'Numéro de lot',
  administeredBy: 'Administré par',
  administeredByPh: 'Médecin, infirmière, pharmacie…',
  apptTitle: 'Titre',
  apptTitlePh: 'Ex. Visite chez le pédiatre',
  apptDate: 'Date',
  apptTime: 'Heure',
  professional: 'Professionnel',
  place: 'Lieu',
  reminder: 'Rappel',
  reminderNone: 'Aucun rappel',
  reminder1h: '1 heure avant',
  reminder1d: '1 jour avant',
  memoryTitle: 'Titre',
  memoryTitlePh: 'Ex. Premiers pas',
  memoryText: 'Racontez (facultatif)',
  firstTime: 'C’est une première fois',
  when: 'Quand ?',
  caption: 'Légende (facultatif)',
  photos: 'Photos',
  takePhoto: 'Prendre une photo',
  gallery: 'Galerie',
  removePhoto: 'Retirer cette photo',
  docTitle: 'Titre',
  docTitlePh: 'Ex. Ordonnance du 9 décembre',
  docKind: 'Type de document',
  docPhotos: 'Photos du document',
  examTitle: 'Examen',
  examTitlePh: 'Ex. Examen du 9e mois',
  treatName: 'Traitement',
  treatDosage: 'Posologie (facultatif)',
  treatStart: 'Début',
  treatEnd: 'Fin (facultatif)',
  allergySubstance: 'Substance',
  allergyReaction: 'Réaction observée (facultatif)',
  required: 'Ce champ est nécessaire.',
  needValue: 'Saisissez au moins une mesure.',
  badValue: (min: number, max: number) => `Vérifiez la valeur saisie (entre ${min} et ${max}).`,
  needPhoto: 'Ajoutez au moins une photo.',
  mediaError: 'Impossible d’enregistrer une photo. Réessayez.',
};

const RANGES = { height: [20, 200], weight: [0.3, 150], head: [20, 70] } as const;
const REMINDERS: { value: string; label: string }[] = [
  { value: '', label: TEXTES.reminderNone },
  { value: '60', label: TEXTES.reminder1h },
  { value: '1440', label: TEXTES.reminder1d },
];

interface NewPhoto {
  blob: Blob;
  url: string;
}

@Component({
  selector: 'app-entry-form',
  imports: [NgTemplateOutlet, UnitInputComponent, ApproxDateComponent, IconComponent, MediaImgComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="form" (submit)="$event.preventDefault(); submit()" novalidate>
      @switch (type()) {
        @case ('measure') {
          <div class="chips" role="group" aria-label="Date de la mesure">
            <button type="button" class="chip" [attr.aria-pressed]="!otherDate()" (click)="otherDate.set(false); day.set(today)">{{ T.today }}</button>
            <button type="button" class="chip" [attr.aria-pressed]="otherDate()" (click)="otherDate.set(true)">{{ T.otherDate }}</button>
          </div>
          @if (otherDate()) {
            <app-approx-date [label]="T.date" [allowApprox]="false" [(date)]="day" />
          }
          <div class="two">
            <app-unit-input [label]="T.height" unit="cm" placeholder="0" [error]="errors()['height'] ?? ''" [(value)]="height" />
            <app-unit-input [label]="T.weight" unit="kg" placeholder="0" [error]="errors()['weight'] ?? ''" [(value)]="weight" />
          </div>
          <app-unit-input [label]="T.head" [hint]="T.optional" unit="cm" [error]="errors()['head'] ?? ''" [(value)]="head" />
          @if (errors()['measure']) { <p class="err" role="alert">{{ errors()['measure'] }}</p> }
          <div class="field">
            <span class="field-label" id="mb">{{ T.measuredBy }}</span>
            <div class="chips" role="group" aria-labelledby="mb">
              <button type="button" class="chip growth" [attr.aria-pressed]="measuredBy() === 'parent'" (click)="measuredBy.set('parent')">{{ T.me }}</button>
              <button type="button" class="chip growth" [attr.aria-pressed]="measuredBy() === 'doctor'" (click)="measuredBy.set('doctor')">{{ T.doctor }}</button>
            </div>
          </div>
        }
        @case ('vaccine') {
          <div class="field">
            <label for="f-vname">{{ T.vaccineName }}</label>
            <input id="f-vname" class="input" type="text" [placeholder]="T.vaccineNamePh" [value]="name()" (input)="name.set($any($event.target).value)" [attr.aria-invalid]="errors()['name'] ? 'true' : null" />
            @if (errors()['name']) { <p class="err small" role="alert">{{ errors()['name'] }}</p> }
          </div>
          <app-approx-date [label]="T.date" [allowApprox]="false" [(date)]="day" />
          <div class="field">
            <label for="f-lot">{{ T.batch }} <span class="muted small">({{ T.optional }})</span></label>
            <input id="f-lot" class="input" type="text" autocapitalize="characters" [value]="batch()" (input)="batch.set($any($event.target).value)" />
          </div>
          <div class="field">
            <label for="f-by">{{ T.administeredBy }} <span class="muted small">({{ T.optional }})</span></label>
            <input id="f-by" class="input" type="text" [placeholder]="T.administeredByPh" [value]="person()" (input)="person.set($any($event.target).value)" />
          </div>
        }
        @case ('appointment') {
          <div class="field">
            <label for="f-at">{{ T.apptTitle }}</label>
            <input id="f-at" class="input" type="text" [placeholder]="T.apptTitlePh" [value]="name()" (input)="name.set($any($event.target).value)" [attr.aria-invalid]="errors()['name'] ? 'true' : null" />
            @if (errors()['name']) { <p class="err small" role="alert">{{ errors()['name'] }}</p> }
          </div>
          <div class="two">
            <div class="field">
              <label for="f-ad">{{ T.apptDate }}</label>
              <input id="f-ad" class="input" type="date" [value]="day()" (input)="day.set($any($event.target).value)" />
            </div>
            <div class="field">
              <label for="f-ah">{{ T.apptTime }}</label>
              <input id="f-ah" class="input" type="time" [value]="time()" (input)="time.set($any($event.target).value)" />
            </div>
          </div>
          <div class="field">
            <label for="f-pro">{{ T.professional }} <span class="muted small">({{ T.optional }})</span></label>
            <input id="f-pro" class="input" type="text" [value]="person()" (input)="person.set($any($event.target).value)" />
          </div>
          <div class="field">
            <label for="f-place">{{ T.place }} <span class="muted small">({{ T.optional }})</span></label>
            <input id="f-place" class="input" type="text" [value]="place()" (input)="place.set($any($event.target).value)" />
          </div>
          <div class="field">
            <span class="field-label" id="rm">{{ T.reminder }}</span>
            <div class="chips" role="group" aria-labelledby="rm">
              @for (r of reminders; track r.value) {
                <button type="button" class="chip" [attr.aria-pressed]="reminder() === r.value" (click)="reminder.set(r.value)">{{ r.label }}</button>
              }
            </div>
          </div>
        }
        @case ('memory') {
          <div class="field">
            <label for="f-mt">{{ T.memoryTitle }}</label>
            <input id="f-mt" class="input" type="text" [placeholder]="T.memoryTitlePh" [value]="name()" (input)="name.set($any($event.target).value)" [attr.aria-invalid]="errors()['name'] ? 'true' : null" />
            @if (errors()['name']) { <p class="err small" role="alert">{{ errors()['name'] }}</p> }
          </div>
          <div class="field">
            <label for="f-mx">{{ T.memoryText }}</label>
            <textarea id="f-mx" class="input" [value]="text()" (input)="text.set($any($event.target).value)"></textarea>
          </div>
          <button type="button" class="chip" style="align-self: flex-start" [attr.aria-pressed]="firstTime()" (click)="firstTime.set(!firstTime())">
            {{ firstTime() ? '✓ ' : '' }}{{ T.firstTime }}
          </button>
          <app-approx-date [label]="T.when" [(date)]="day" [(precision)]="precision" />
          <ng-container [ngTemplateOutlet]="photosBlock" />
        }
        @case ('photo') {
          <ng-container [ngTemplateOutlet]="photosBlock" />
          @if (errors()['photos']) { <p class="err" role="alert">{{ errors()['photos'] }}</p> }
          <div class="field">
            <label for="f-cap">{{ T.caption }}</label>
            <input id="f-cap" class="input" type="text" [value]="text()" (input)="text.set($any($event.target).value)" />
          </div>
          <div class="chips" role="group" aria-label="Date de la photo">
            <button type="button" class="chip" [attr.aria-pressed]="!otherDate()" (click)="otherDate.set(false); day.set(today)">{{ T.today }}</button>
            <button type="button" class="chip" [attr.aria-pressed]="otherDate()" (click)="otherDate.set(true)">{{ T.otherDate }}</button>
          </div>
          @if (otherDate()) { <app-approx-date [label]="T.date" [allowApprox]="false" [(date)]="day" /> }
        }
        @case ('document') {
          <div class="field">
            <label for="f-dt">{{ T.docTitle }}</label>
            <input id="f-dt" class="input" type="text" [placeholder]="T.docTitlePh" [value]="name()" (input)="name.set($any($event.target).value)" [attr.aria-invalid]="errors()['name'] ? 'true' : null" />
            @if (errors()['name']) { <p class="err small" role="alert">{{ errors()['name'] }}</p> }
          </div>
          <div class="field">
            <label for="f-dk">{{ T.docKind }}</label>
            <select id="f-dk" class="input" [value]="docKind()" (change)="docKind.set($any($event.target).value)">
              @for (k of docKinds; track k[0]) { <option [value]="k[0]" [selected]="docKind() === k[0]">{{ k[1] }}</option> }
            </select>
          </div>
          <ng-container [ngTemplateOutlet]="photosBlock" />
          @if (errors()['photos']) { <p class="err" role="alert">{{ errors()['photos'] }}</p> }
          <app-approx-date [label]="T.date" [allowApprox]="false" [(date)]="day" />
        }
        @case ('exam') {
          <div class="field">
            <label for="f-et">{{ T.examTitle }}</label>
            <input id="f-et" class="input" type="text" [placeholder]="T.examTitlePh" [value]="name()" (input)="name.set($any($event.target).value)" [attr.aria-invalid]="errors()['name'] ? 'true' : null" />
            @if (errors()['name']) { <p class="err small" role="alert">{{ errors()['name'] }}</p> }
          </div>
          <app-approx-date [label]="T.date" [allowApprox]="false" [(date)]="day" />
          <div class="field">
            <label for="f-ep">{{ T.professional }} <span class="muted small">({{ T.optional }})</span></label>
            <input id="f-ep" class="input" type="text" [value]="person()" (input)="person.set($any($event.target).value)" />
          </div>
        }
        @case ('treatment') {
          <div class="field">
            <label for="f-tn">{{ T.treatName }}</label>
            <input id="f-tn" class="input" type="text" [value]="name()" (input)="name.set($any($event.target).value)" [attr.aria-invalid]="errors()['name'] ? 'true' : null" />
            @if (errors()['name']) { <p class="err small" role="alert">{{ errors()['name'] }}</p> }
          </div>
          <div class="field">
            <label for="f-td">{{ T.treatDosage }}</label>
            <input id="f-td" class="input" type="text" [value]="place()" (input)="place.set($any($event.target).value)" />
          </div>
          <app-approx-date [label]="T.treatStart" [allowApprox]="false" [(date)]="day" />
          <div class="field">
            <label for="f-te">{{ T.treatEnd }}</label>
            <input id="f-te" class="input" type="date" [value]="endDate()" (input)="endDate.set($any($event.target).value)" />
          </div>
        }
        @case ('allergy') {
          <div class="field">
            <label for="f-as">{{ T.allergySubstance }}</label>
            <input id="f-as" class="input" type="text" [value]="name()" (input)="name.set($any($event.target).value)" [attr.aria-invalid]="errors()['name'] ? 'true' : null" />
            @if (errors()['name']) { <p class="err small" role="alert">{{ errors()['name'] }}</p> }
          </div>
          <div class="field">
            <label for="f-ar">{{ T.allergyReaction }}</label>
            <input id="f-ar" class="input" type="text" [value]="place()" (input)="place.set($any($event.target).value)" />
          </div>
          <app-approx-date [label]="T.date" [allowApprox]="false" [(date)]="day" />
        }
      }

      @if (hasNote()) {
        <div class="field">
          <label for="f-note">{{ T.noteOptional }}</label>
          <textarea id="f-note" class="input" [value]="note()" (input)="note.set($any($event.target).value)"></textarea>
        </div>
      }
      @if (errors()['media']) { <p class="err" role="alert">{{ errors()['media'] }}</p> }
      <button type="submit" class="btn block" [disabled]="busy()">{{ submitLabel() }}</button>
      <ng-content />
    </form>

    <ng-template #photosBlock>
      <div class="field">
        <span class="field-label">{{ type() === 'document' ? T.docPhotos : T.photos }}</span>
        <div class="photo-grid">
          @for (id of existingMedia(); track id) {
            <div class="ph"><app-media-img [mediaId]="id" /></div>
          }
          @for (p of newPhotos(); track p.url; let i = $index) {
            <div class="ph">
              <img [src]="p.url" alt="" />
              <button type="button" class="rm" [attr.aria-label]="T.removePhoto" (click)="removePhoto(i)"><app-icon [icon]="X" /></button>
            </div>
          }
        </div>
        <div class="chips">
          <button type="button" class="btn secondary small" (click)="add('camera')"><app-icon [icon]="Camera" /> {{ T.takePhoto }}</button>
          <button type="button" class="btn secondary small" (click)="add('gallery')"><app-icon [icon]="ImagePlus" /> {{ T.gallery }}</button>
        </div>
      </div>
    </ng-template>
  `,
  styles: `
    :host { display: block; }
    .form { display: flex; flex-direction: column; gap: var(--s-lg); }
    .two { display: grid; grid-template-columns: 1fr 1fr; gap: var(--s-md); }
    .err { color: var(--health-text); font-weight: 700; }
    .input[aria-invalid='true'] { border-color: var(--health); }
    .photo-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--s-sm); }
    .photo-grid:empty { display: none; }
    .ph { position: relative; aspect-ratio: 1; border-radius: 14px; overflow: hidden; background: var(--border-soft); }
    .ph img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .rm { position: absolute; top: 4px; right: 4px; width: 44px; height: 44px; border: 0; border-radius: 50%; background: rgb(30 34 53 / 70%); color: #fff; display: inline-flex; align-items: center; justify-content: center; font-size: 18px; cursor: pointer; }
  `,
})
export class EntryFormComponent {
  protected readonly T = TEXTES;
  protected readonly Camera = Camera;
  protected readonly ImagePlus = ImagePlus;
  protected readonly X = X;
  protected readonly today = todayIso();
  protected readonly reminders = REMINDERS;
  protected readonly docKinds = Object.entries(DOCUMENT_KINDS);

  private readonly carnet = inject(CarnetService);

  readonly type = input.required<ContentType>();
  readonly childId = input.required<string>();
  readonly initial = input<Entry | null>(null);
  readonly vaccinePrefill = input<VaccinePrefill | null>(null);
  readonly busy = input(false);
  readonly submitLabel = input('Enregistrer');
  readonly submitted = output<EntryFormResult>();

  // État du formulaire (une seule instance par type affiché ; réinitialisé quand `type` change).
  protected readonly day = signal(todayIso());
  protected readonly precision = signal<Precision>('day');
  protected readonly otherDate = signal(false);
  protected readonly height = signal('');
  protected readonly weight = signal('');
  protected readonly head = signal('');
  protected readonly measuredBy = signal<'parent' | 'doctor'>('parent');
  protected readonly name = signal('');
  protected readonly batch = signal('');
  protected readonly person = signal('');
  protected readonly place = signal('');
  protected readonly time = signal('09:00');
  protected readonly reminder = signal('1440');
  protected readonly text = signal('');
  protected readonly firstTime = signal(false);
  protected readonly docKind = signal<DocumentPayload['kind']>('other');
  protected readonly endDate = signal('');
  protected readonly note = signal('');
  protected readonly existingMedia = signal<string[]>([]);
  protected readonly newPhotos = signal<NewPhoto[]>([]);
  protected readonly errors = signal<Record<string, string>>({});
  private stepId: string | undefined;
  private status: AppointmentPayload['status'] = 'planned';

  protected readonly hasNote = computed(() => ['measure', 'vaccine', 'appointment', 'treatment', 'allergy', 'document'].includes(this.type()));

  constructor() {
    inject(DestroyRef).onDestroy(() => this.revokeAll());
    effect(() => {
      const type = this.type();
      const initial = this.initial();
      const prefill = this.vaccinePrefill();
      untracked(() => this.reset(type, initial, prefill));
    });
  }

  private revokeAll(): void {
    for (const p of this.newPhotos()) URL.revokeObjectURL(p.url);
  }

  private reset(type: ContentType, initial: Entry | null, prefill: VaccinePrefill | null): void {
    this.revokeAll();
    this.newPhotos.set([]);
    this.errors.set({});
    this.day.set(todayIso());
    this.precision.set('day');
    this.otherDate.set(false);
    this.height.set('');
    this.weight.set('');
    this.head.set('');
    this.measuredBy.set('parent');
    this.name.set('');
    this.batch.set('');
    this.person.set('');
    this.place.set('');
    this.time.set('09:00');
    this.reminder.set('1440');
    this.text.set('');
    this.firstTime.set(false);
    this.docKind.set('other');
    this.endDate.set('');
    this.note.set('');
    this.existingMedia.set([]);
    this.stepId = undefined;
    this.status = 'planned';

    if (type === 'vaccine' && prefill) {
      this.stepId = prefill.stepId;
      this.name.set(prefill.name ?? '');
    }
    if (!initial || initial.type !== type) return;

    this.day.set(initial.occurredAt);
    this.precision.set(initial.occurredPrecision);
    this.otherDate.set(initial.occurredAt !== todayIso());
    const dec = (v?: number) => (v == null ? '' : formatDecimal(v, 2));
    switch (type) {
      case 'measure': {
        const p = initial.payload as MeasurePayload;
        this.height.set(dec(p.heightCm));
        this.weight.set(dec(p.weightKg));
        this.head.set(dec(p.headCircumferenceCm));
        this.measuredBy.set(p.measuredBy === 'doctor' ? 'doctor' : 'parent');
        this.note.set(p.note ?? '');
        break;
      }
      case 'vaccine': {
        const p = initial.payload as Entry<'vaccine'>['payload'];
        this.stepId = p.stepId;
        this.name.set(p.name);
        this.batch.set(p.batchNumber ?? '');
        this.person.set(p.administeredBy ?? '');
        this.note.set(p.note ?? '');
        break;
      }
      case 'appointment': {
        const p = initial.payload as AppointmentPayload;
        const [d, t] = p.dateTime.split('T');
        this.day.set(d);
        this.time.set(t ?? '09:00');
        this.name.set(p.title);
        this.person.set(p.professional ?? '');
        this.place.set(p.place ?? '');
        this.reminder.set(p.reminderMinutesBefore == null ? '' : String(p.reminderMinutesBefore));
        this.status = p.status;
        this.note.set(p.note ?? '');
        break;
      }
      case 'memory': {
        const p = initial.payload as Entry<'memory'>['payload'];
        this.name.set(p.title);
        this.text.set(p.text ?? '');
        this.firstTime.set(!!p.firstTime);
        this.existingMedia.set(p.mediaIds ?? []);
        break;
      }
      case 'photo': {
        const p = initial.payload as Entry<'photo'>['payload'];
        this.text.set(p.caption ?? '');
        this.existingMedia.set(p.mediaIds);
        break;
      }
      case 'document': {
        const p = initial.payload as DocumentPayload;
        this.name.set(p.title);
        this.docKind.set(p.kind);
        this.existingMedia.set(p.mediaIds);
        this.note.set(p.note ?? '');
        break;
      }
      case 'exam': {
        const p = initial.payload as Entry<'exam'>['payload'];
        this.name.set(p.title);
        this.person.set(p.professional ?? '');
        this.existingMedia.set(p.mediaIds ?? []);
        break;
      }
      case 'treatment': {
        const p = initial.payload as Entry<'treatment'>['payload'];
        this.name.set(p.name);
        this.place.set(p.dosage ?? '');
        this.day.set(p.startDate ?? initial.occurredAt);
        this.endDate.set(p.endDate ?? '');
        this.note.set(p.note ?? '');
        break;
      }
      case 'allergy': {
        const p = initial.payload as Entry<'allergy'>['payload'];
        this.name.set(p.substance);
        this.place.set(p.reaction ?? '');
        this.note.set(p.note ?? '');
        break;
      }
    }
  }

  protected async add(source: 'camera' | 'gallery'): Promise<void> {
    const multiple = this.type() === 'photo' || this.type() === 'document';
    const blobs = await pickPhotos(source, multiple);
    if (!blobs.length) return;
    const photos = blobs.map((blob) => ({ blob, url: URL.createObjectURL(blob) }));
    this.newPhotos.update((l) => (multiple ? [...l, ...photos] : photos));
    this.errors.update((e) => ({ ...e, photos: '' }));
  }

  protected removePhoto(i: number): void {
    const list = this.newPhotos();
    URL.revokeObjectURL(list[i].url);
    this.newPhotos.set(list.filter((_, k) => k !== i));
  }

  private static opt(s: string): string | undefined {
    const t = s.trim();
    return t ? t : undefined;
  }

  protected async submit(): Promise<void> {
    if (this.busy()) return;
    const type = this.type();
    const errs: Record<string, string> = {};
    const o = EntryFormComponent.opt;
    let payload: ContentPayload | null = null;
    let occurredAt = this.day();
    let precision: Precision = 'day';
    if (!occurredAt) occurredAt = todayIso();

    const mediaNeeded = type === 'photo' || type === 'document';
    if (mediaNeeded && !this.existingMedia().length && !this.newPhotos().length) errs['photos'] = TEXTES.needPhoto;
    if (['vaccine', 'appointment', 'memory', 'document', 'exam', 'treatment', 'allergy'].includes(type) && !this.name().trim()) errs['name'] = TEXTES.required;

    const num = (key: 'height' | 'weight' | 'head', raw: string): number | undefined => {
      if (!raw.trim()) return undefined;
      const v = parseDecimal(raw);
      const [min, max] = RANGES[key];
      if (v === null || v < min || v > max) {
        errs[key] = TEXTES.badValue(min, max);
        return undefined;
      }
      return v;
    };

    switch (type) {
      case 'measure': {
        const heightCm = num('height', this.height());
        const weightKg = num('weight', this.weight());
        const headCircumferenceCm = num('head', this.head());
        if (!errs['height'] && !errs['weight'] && !errs['head'] && heightCm === undefined && weightKg === undefined && headCircumferenceCm === undefined) errs['measure'] = TEXTES.needValue;
        payload = { heightCm, weightKg, headCircumferenceCm, measuredBy: this.measuredBy(), note: o(this.note()) } satisfies MeasurePayload;
        break;
      }
      case 'vaccine':
        payload = { stepId: this.stepId, name: this.name().trim(), batchNumber: o(this.batch()), administeredBy: o(this.person()), note: o(this.note()) };
        break;
      case 'appointment': {
        const mins = this.reminder();
        payload = {
          title: this.name().trim(),
          dateTime: `${occurredAt}T${this.time() || '09:00'}`,
          professional: o(this.person()),
          place: o(this.place()),
          reminderMinutesBefore: mins ? Number(mins) : null,
          status: this.status,
          note: o(this.note()),
        } satisfies AppointmentPayload;
        break;
      }
      case 'memory':
        precision = this.precision();
        occurredAt = isoForPrecision(occurredAt, precision);
        payload = { title: this.name().trim(), text: o(this.text()), firstTime: this.firstTime() || undefined, mediaIds: [] };
        break;
      case 'photo':
        payload = { mediaIds: [], caption: o(this.text()) };
        break;
      case 'document':
        payload = { title: this.name().trim(), kind: this.docKind(), mediaIds: [], note: o(this.note()) };
        break;
      case 'exam':
        payload = { title: this.name().trim(), professional: o(this.person()), mediaIds: this.existingMedia() };
        break;
      case 'treatment':
        payload = { name: this.name().trim(), dosage: o(this.place()), startDate: occurredAt, endDate: o(this.endDate()), note: o(this.note()) };
        break;
      case 'allergy':
        payload = { substance: this.name().trim(), reaction: o(this.place()), note: o(this.note()) };
        break;
    }

    this.errors.set(errs);
    if (Object.keys(errs).length || !payload) return;

    // Chiffrement des nouvelles photos avant l'émission.
    if (type === 'memory' || type === 'photo' || type === 'document') {
      try {
        const ids = [...this.existingMedia()];
        for (const p of this.newPhotos()) {
          ids.push((await this.carnet.addMedia(this.childId(), SECTION_OF[type], p.blob)).id);
        }
        (payload as { mediaIds: string[] }).mediaIds = ids;
      } catch {
        this.errors.set({ media: TEXTES.mediaError });
        return;
      }
    }
    this.submitted.emit({ type, occurredAt, occurredPrecision: precision, payload: stripUndefined(payload) });
  }
}

function stripUndefined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}
