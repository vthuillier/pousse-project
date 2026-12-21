// Formulaire de profil d'enfant (création et modification), partagé par « Créer un profil » et « Enfant ».
// Usage : <app-child-form [initial]="child | null" [extended]="true" submitLabel="Enregistrer" [busy]="b" (submitted)="save($event)" />
//  - `extended` ajoute groupe sanguin, médecin traitant, contacts d'urgence, notes d'urgence.
//  - émet ChildFormResult : champs du profil + `photo` (Blob choisi, à chiffrer par l'appelant) ou `removePhoto`.
//  - `allowExpected` propose « On l'attend » (bébé à naître) ; `mode="born"` force la saisie de la naissance
//    d'un bébé attendu (écran « Bébé est né »).
import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, output, signal, untracked } from '@angular/core';
import { Camera, ImagePlus, Plus, Trash2, X } from 'lucide';
import type { ChildProfile, Contact, ExpectedBirth, Sex } from '../core/model';
import { addMonths } from '../features/health-logic';
import { todayIso } from './format';
import { IconComponent } from './icon';
import { MediaImgComponent } from './media-img';
import { pickPhotos } from './photo-picker';

export interface ChildFormResult {
  firstName: string;
  birthDate: string;
  sex: Sex;
  gestationalWeeks: number;
  bloodGroup?: string;
  doctor?: Contact;
  emergencyContacts: Contact[];
  emergencyNotes?: string;
  photo?: Blob;
  removePhoto?: boolean;
  /** Présent si l'enfant est attendu. */
  expected?: ExpectedBirth;
}

const TEXTES = {
  ajouterPhoto: 'Ajouter une photo',
  changerPhoto: 'Changer la photo',
  photoAide: 'Facultatif, modifiable plus tard',
  prendre: 'Prendre une photo',
  galerie: 'Galerie',
  retirer: 'Retirer la photo',
  prenom: 'Prénom',
  prenomAttendu: 'Prénom (facultatif)',
  prenomAttenduAide: 'Pas encore choisi ? Laissez vide : on l’appellera « Bébé », modifiable plus tard.',
  prenomParDefaut: 'Bébé',
  statut: 'L’enfant',
  dejaNe: 'Est né(e)',
  attendu: 'Est attendu(e)',
  debut: 'Début de grossesse',
  debutAide: 'La date indiquée par le médecin ou la sage-femme (sur la déclaration de grossesse).',
  terme: 'Date prévue d’accouchement',
  termeDpaAide: 'Celle donnée par le médecin ou la sage-femme. L’app ne la calcule pas.',
  sexeAttendu: 'Fille ou garçon ?',
  surprise: 'On ne sait pas',
  sexeAttenduAide: 'Modifiable à tout moment. Sert seulement aux courbes, après la naissance.',
  errDebut: 'Indiquez une date de début de grossesse des 10 derniers mois.',
  errDpa: 'Indiquez une date prévue après le début de grossesse (au plus 10 mois après).',
  naissance: 'Date de naissance',
  courbes: 'Courbes de croissance',
  fille: 'Fille',
  garcon: 'Garçon',
  courbesAide: 'Ce choix sert uniquement à afficher la bonne courbe de référence.',
  nee: 'Né(e)',
  aTerme: 'À terme',
  premature: 'Prématuré(e)',
  termeAide: 'Né avant 37 semaines ? Choisissez Prématuré(e) : les courbes tiendront compte de l’âge corrigé.',
  termeNaissance: 'Terme de naissance',
  termeChoisir: 'Choisir…',
  semaines: (n: number) => `${n} semaines`,
  errPrenom: 'Indiquez un prénom.',
  errNaissance: 'Indiquez une date de naissance qui ne soit pas dans le futur.',
  errSexe: 'Choisissez fille ou garçon pour les courbes.',
  errTerme: 'Indiquez le terme de naissance.',
  urgenceTitre: 'Informations d’urgence',
  urgenceAide: 'Ces informations alimentent la fiche d’urgence. Elles restent sur ce téléphone.',
  groupe: 'Groupe sanguin (facultatif)',
  groupeNonRenseigne: 'Non renseigné',
  medecin: 'Médecin traitant',
  medecinNom: 'Nom',
  telephone: 'Téléphone',
  contacts: 'Contacts d’urgence',
  contactNom: 'Nom',
  contactRelation: 'Lien (mère, grand-père…)',
  ajouterContact: 'Ajouter un contact',
  retirerContact: 'Retirer ce contact',
  notes: 'Notes pour la fiche d’urgence',
  notesAide: 'Texte libre, par exemple : conduite à tenir communiquée par le médecin.',
};

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const WEEKS = Array.from({ length: 20 }, (_, i) => 22 + i);

@Component({
  selector: 'app-child-form',
  imports: [IconComponent, MediaImgComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="form rise" style="--rise-base: 140ms; --rise-step: 45ms" (submit)="$event.preventDefault(); submit()" novalidate>
      <div class="photo-row">
        <div class="avatar" aria-hidden="true">
          @if (photoUrl(); as u) {
            <img [src]="u" alt="" />
          } @else if (existingPhoto(); as id) {
            <app-media-img [mediaId]="id" />
          } @else {
            <app-icon [icon]="Camera" />
          }
        </div>
        <div class="photo-actions">
          <p class="label">{{ hasPhoto() ? T.changerPhoto : T.ajouterPhoto }}</p>
          <p class="small muted">{{ T.photoAide }}</p>
          <div class="chips">
            <button type="button" class="chip" (click)="pick('camera')"><app-icon [icon]="Camera" /> {{ T.prendre }}</button>
            <button type="button" class="chip" (click)="pick('gallery')"><app-icon [icon]="ImagePlus" /> {{ T.galerie }}</button>
            @if (hasPhoto()) { <button type="button" class="chip" (click)="clearPhoto()"><app-icon [icon]="X" /> {{ T.retirer }}</button> }
          </div>
        </div>
      </div>

      @if (allowExpected() && mode() === 'auto') {
        <div class="field">
          <span class="field-label" id="c-statut">{{ T.statut }}</span>
          <div class="seg2" role="group" aria-labelledby="c-statut">
            <button type="button" class="choice" [attr.aria-pressed]="!expecting()" (click)="expecting.set(false)">{{ T.dejaNe }}</button>
            <button type="button" class="choice expect" [attr.aria-pressed]="expecting()" (click)="expecting.set(true)">{{ T.attendu }}</button>
          </div>
        </div>
      }

      <div class="field">
        <label for="c-prenom">{{ expecting() ? T.prenomAttendu : T.prenom }}</label>
        <input id="c-prenom" class="input" type="text" autocomplete="given-name" autocapitalize="words" [value]="firstName()" (input)="firstName.set($any($event.target).value)" [attr.aria-invalid]="errors()['firstName'] ? 'true' : null" />
        @if (expecting()) { <p class="small muted">{{ T.prenomAttenduAide }}</p> }
        @if (errors()['firstName']) { <p class="err small" role="alert">{{ errors()['firstName'] }}</p> }
      </div>

      @if (expecting()) {
        <div class="field">
          <label for="c-debut">{{ T.debut }}</label>
          <input id="c-debut" class="input" type="date" [max]="today" [value]="pregnancyStart()" (input)="pregnancyStart.set($any($event.target).value)" [attr.aria-invalid]="errors()['start'] ? 'true' : null" />
          <p class="small muted">{{ T.debutAide }}</p>
          @if (errors()['start']) { <p class="err small" role="alert">{{ errors()['start'] }}</p> }
        </div>
        <div class="field">
          <label for="c-dpa">{{ T.terme }}</label>
          <input id="c-dpa" class="input" type="date" [value]="dueDate()" (input)="dueDate.set($any($event.target).value)" [attr.aria-invalid]="errors()['due'] ? 'true' : null" />
          <p class="small muted">{{ T.termeDpaAide }}</p>
          @if (errors()['due']) { <p class="err small" role="alert">{{ errors()['due'] }}</p> }
        </div>
        <div class="field">
          <span class="field-label" id="c-sexe-a">{{ T.sexeAttendu }}</span>
          <div class="seg3" role="group" aria-labelledby="c-sexe-a">
            <button type="button" class="choice" [attr.aria-pressed]="sex() === 'female'" (click)="sex.set('female')">{{ T.fille }}</button>
            <button type="button" class="choice" [attr.aria-pressed]="sex() === 'male'" (click)="sex.set('male')">{{ T.garcon }}</button>
            <button type="button" class="choice" [attr.aria-pressed]="sex() === null" (click)="sex.set(null)">{{ T.surprise }}</button>
          </div>
          <p class="small muted">{{ T.sexeAttenduAide }}</p>
        </div>
      } @else {
      <div class="field">
        <label for="c-naissance">{{ T.naissance }}</label>
        <input id="c-naissance" class="input" type="date" [max]="today" min="1990-01-01" [value]="birthDate()" (input)="birthDate.set($any($event.target).value)" [attr.aria-invalid]="errors()['birthDate'] ? 'true' : null" />
        @if (errors()['birthDate']) { <p class="err small" role="alert">{{ errors()['birthDate'] }}</p> }
      </div>

      <div class="field">
        <span class="field-label" id="c-sexe">{{ T.courbes }}</span>
        <div class="seg2" role="group" aria-labelledby="c-sexe">
          <button type="button" class="choice" [attr.aria-pressed]="sex() === 'female'" (click)="sex.set('female')">{{ T.fille }}</button>
          <button type="button" class="choice" [attr.aria-pressed]="sex() === 'male'" (click)="sex.set('male')">{{ T.garcon }}</button>
        </div>
        <p class="small muted">{{ T.courbesAide }}</p>
        @if (errors()['sex']) { <p class="err small" role="alert">{{ errors()['sex'] }}</p> }
      </div>

      <div class="field">
        <span class="field-label" id="c-terme">{{ T.nee }}</span>
        <div class="seg2" role="group" aria-labelledby="c-terme">
          <button type="button" class="choice" [attr.aria-pressed]="!premature()" (click)="premature.set(false)">{{ T.aTerme }}</button>
          <button type="button" class="choice" [attr.aria-pressed]="premature()" (click)="premature.set(true)">{{ T.premature }}</button>
        </div>
        @if (premature()) {
          <label for="c-sa" class="field-label">{{ T.termeNaissance }}</label>
          <select id="c-sa" class="input" [value]="weeks()" (change)="weeks.set($any($event.target).value)">
            <option value="" [selected]="weeks() === ''">{{ T.termeChoisir }}</option>
            @for (w of WEEKS; track w) { <option [value]="w" [selected]="weeks() === '' + w">{{ T.semaines(w) }}</option> }
          </select>
          @if (errors()['weeks']) { <p class="err small" role="alert">{{ errors()['weeks'] }}</p> }
        }
        <p class="small muted">{{ T.termeAide }}</p>
      </div>
      }

      @if (extended() && !expecting()) {
        <h2>{{ T.urgenceTitre }}</h2>
        <p class="small muted">{{ T.urgenceAide }}</p>
        <div class="field">
          <label for="c-gs">{{ T.groupe }}</label>
          <select id="c-gs" class="input" (change)="bloodGroup.set($any($event.target).value)">
            <option value="" [selected]="!bloodGroup()">{{ T.groupeNonRenseigne }}</option>
            @for (g of BLOOD; track g) { <option [value]="g" [selected]="bloodGroup() === g">{{ g }}</option> }
          </select>
        </div>
        <fieldset class="group">
          <legend class="label">{{ T.medecin }}</legend>
          <div class="field"><label for="c-dn">{{ T.medecinNom }}</label><input id="c-dn" class="input" type="text" [value]="doctorName()" (input)="doctorName.set($any($event.target).value)" /></div>
          <div class="field"><label for="c-dt">{{ T.telephone }}</label><input id="c-dt" class="input" type="tel" inputmode="tel" [value]="doctorPhone()" (input)="doctorPhone.set($any($event.target).value)" /></div>
        </fieldset>
        <fieldset class="group">
          <legend class="label">{{ T.contacts }}</legend>
          @for (c of contacts(); track $index; let i = $index) {
            <div class="contact">
              <div class="field"><label [for]="'cn' + i">{{ T.contactNom }}</label><input [id]="'cn' + i" class="input" type="text" [value]="c.name" (input)="setContact(i, 'name', $any($event.target).value)" /></div>
              <div class="field"><label [for]="'cr' + i">{{ T.contactRelation }}</label><input [id]="'cr' + i" class="input" type="text" [value]="c.relation ?? ''" (input)="setContact(i, 'relation', $any($event.target).value)" /></div>
              <div class="field"><label [for]="'cp' + i">{{ T.telephone }}</label><input [id]="'cp' + i" class="input" type="tel" inputmode="tel" [value]="c.phone ?? ''" (input)="setContact(i, 'phone', $any($event.target).value)" /></div>
              <button type="button" class="btn danger small" (click)="removeContact(i)"><app-icon [icon]="Trash2" /> {{ T.retirerContact }}</button>
            </div>
          }
          <button type="button" class="btn secondary small" (click)="addContact()"><app-icon [icon]="Plus" /> {{ T.ajouterContact }}</button>
        </fieldset>
        <div class="field">
          <label for="c-notes">{{ T.notes }}</label>
          <textarea id="c-notes" class="input" [value]="notes()" (input)="notes.set($any($event.target).value)"></textarea>
          <p class="small muted">{{ T.notesAide }}</p>
        </div>
      }

      <button type="submit" class="btn block" [disabled]="busy()">{{ submitLabel() }}</button>
    </form>
  `,
  styles: `
    :host { display: block; }
    .form { display: flex; flex-direction: column; gap: var(--s-lg); }
    .photo-row { display: flex; gap: var(--s-lg); align-items: center; }
    .avatar { width: 80px; height: 80px; border-radius: 50%; border: 2px dashed var(--action); background: var(--action-tint); color: var(--action); display: flex; align-items: center; justify-content: center; font-size: 30px; overflow: hidden; flex: none; }
    .avatar img { width: 100%; height: 100%; object-fit: cover; }
    .photo-actions { display: flex; flex-direction: column; gap: 2px; }
    .photo-actions .chips { margin-top: var(--s-sm); }
    .seg2 { display: grid; grid-template-columns: 1fr 1fr; gap: var(--s-md); }
    .seg3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: var(--s-sm); }
    .seg3 .choice { font-size: 15px; padding: 0 4px; }
    .choice.expect[aria-pressed='true'] { background: var(--memory-tint); border-color: var(--memory); color: var(--memory-on-tint); }
    .choice { min-height: 52px; border-radius: var(--r-button); border: 1.5px solid var(--border); background: var(--surface); font-weight: 800; font-size: 16px; cursor: pointer; }
    .choice[aria-pressed='true'] { background: var(--growth-tint); border-color: var(--growth); color: var(--growth-on-tint); }
    .err { color: var(--health-text); font-weight: 700; }
    .input[aria-invalid='true'] { border-color: var(--health); }
    .group { border: 1px solid var(--border-soft); border-radius: var(--r-card); padding: var(--s-lg); display: flex; flex-direction: column; gap: var(--s-md); margin: 0; min-width: 0; }
    .contact { display: flex; flex-direction: column; gap: var(--s-md); padding-bottom: var(--s-md); border-bottom: 1px solid var(--border-soft); }
  `,
})
export class ChildFormComponent {
  protected readonly T = TEXTES;
  protected readonly Camera = Camera;
  protected readonly ImagePlus = ImagePlus;
  protected readonly X = X;
  protected readonly Plus = Plus;
  protected readonly Trash2 = Trash2;
  protected readonly WEEKS = WEEKS;
  protected readonly BLOOD = BLOOD_GROUPS;
  protected readonly today = todayIso();

  readonly initial = input<ChildProfile | null>(null);
  readonly extended = input(false);
  readonly allowExpected = input(false);
  readonly mode = input<'auto' | 'born'>('auto');
  readonly submitLabel = input('Enregistrer');
  readonly busy = input(false);
  readonly submitted = output<ChildFormResult>();

  protected readonly expecting = signal(false);
  protected readonly pregnancyStart = signal('');
  protected readonly dueDate = signal('');
  protected readonly firstName = signal('');
  protected readonly birthDate = signal('');
  protected readonly sex = signal<Sex | null>(null);
  protected readonly premature = signal(false);
  protected readonly weeks = signal('');
  protected readonly bloodGroup = signal('');
  protected readonly doctorName = signal('');
  protected readonly doctorPhone = signal('');
  protected readonly contacts = signal<Contact[]>([]);
  protected readonly notes = signal('');
  protected readonly errors = signal<Record<string, string>>({});
  protected readonly photoBlob = signal<Blob | null>(null);
  protected readonly photoUrl = signal<string | null>(null);
  protected readonly existingPhoto = signal<string | null>(null);
  protected readonly hasPhoto = () => !!this.photoUrl() || !!this.existingPhoto();
  private removePhoto = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.revoke());
    effect(() => {
      const c = this.initial();
      untracked(() => {
        if (!c) return;
        const born = this.mode() === 'born';
        this.firstName.set(c.firstName);
        this.expecting.set(!!c.expected && !born);
        this.pregnancyStart.set(c.expected?.pregnancyStart ?? '');
        this.dueDate.set(c.expected?.dueDate ?? '');
        this.birthDate.set(c.expected ? (born ? todayIso() : '') : c.birthDate);
        this.sex.set(c.expected && !c.expected.sexKnown ? null : c.sex);
        this.premature.set(c.gestationalWeeks !== 40);
        this.weeks.set(c.gestationalWeeks !== 40 ? String(c.gestationalWeeks) : '');
        this.bloodGroup.set(c.bloodGroup ?? '');
        this.doctorName.set(c.doctor?.name ?? '');
        this.doctorPhone.set(c.doctor?.phone ?? '');
        this.contacts.set(c.emergencyContacts.map((x) => ({ ...x })));
        this.notes.set(c.emergencyNotes ?? '');
        this.existingPhoto.set(c.photoMediaId ?? null);
      });
    });
  }

  private revoke(): void {
    const u = this.photoUrl();
    if (u) URL.revokeObjectURL(u);
  }

  protected async pick(source: 'camera' | 'gallery'): Promise<void> {
    const [blob] = await pickPhotos(source, false);
    if (!blob) return;
    this.revoke();
    this.photoBlob.set(blob);
    this.photoUrl.set(URL.createObjectURL(blob));
    this.removePhoto = false;
  }

  protected clearPhoto(): void {
    this.revoke();
    this.photoBlob.set(null);
    this.photoUrl.set(null);
    if (this.existingPhoto()) this.removePhoto = true;
    this.existingPhoto.set(null);
  }

  protected setContact(i: number, key: keyof Contact, value: string): void {
    this.contacts.update((l) => l.map((c, k) => (k === i ? { ...c, [key]: value } : c)));
  }
  protected addContact(): void {
    this.contacts.update((l) => [...l, { name: '' }]);
  }
  protected removeContact(i: number): void {
    this.contacts.update((l) => l.filter((_, k) => k !== i));
  }

  protected submit(): void {
    if (this.busy()) return;
    const errs: Record<string, string> = {};
    if (this.expecting()) return this.submitExpected();
    const name = this.firstName().trim();
    if (!name) errs['firstName'] = TEXTES.errPrenom;
    const bd = this.birthDate();
    if (!bd || bd > todayIso() || bd < '1990-01-01') errs['birthDate'] = TEXTES.errNaissance;
    if (!this.sex()) errs['sex'] = TEXTES.errSexe;
    let weeks = 40;
    if (this.premature()) {
      weeks = Number(this.weeks());
      if (!weeks || weeks < 22 || weeks > 41) errs['weeks'] = TEXTES.errTerme;
    }
    this.errors.set(errs);
    if (Object.keys(errs).length) return;

    const opt = (s: string) => (s.trim() ? s.trim() : undefined);
    const contacts = this.contacts()
      .filter((c) => c.name.trim() || c.phone?.trim())
      .map((c) => ({ name: c.name.trim(), relation: opt(c.relation ?? ''), phone: opt(c.phone ?? '') }));
    const dname = this.doctorName().trim();
    const dphone = opt(this.doctorPhone());
    const result: ChildFormResult = {
      firstName: name,
      birthDate: bd,
      sex: this.sex() as Sex,
      gestationalWeeks: weeks,
      emergencyContacts: contacts,
    };
    if (this.extended()) {
      result.bloodGroup = opt(this.bloodGroup());
      result.doctor = dname || dphone ? { name: dname, phone: dphone } : undefined;
      result.emergencyNotes = opt(this.notes());
    }
    const blob = this.photoBlob();
    if (blob) result.photo = blob;
    if (this.removePhoto) result.removePhoto = true;
    this.submitted.emit(result);
  }

  private submitExpected(): void {
    const errs: Record<string, string> = {};
    const today = todayIso();
    const start = this.pregnancyStart();
    const due = this.dueDate();
    if (!start || start > today || start < addMonths(today, -10)) errs['start'] = TEXTES.errDebut;
    if (!due || (start && (due <= start || due > addMonths(start, 10)))) errs['due'] = TEXTES.errDpa;
    this.errors.set(errs);
    if (Object.keys(errs).length) return;
    const sex = this.sex();
    const result: ChildFormResult = {
      firstName: this.firstName().trim() || TEXTES.prenomParDefaut,
      birthDate: due,
      // Sans signification tant que sexKnown est faux (voir ExpectedBirth).
      sex: sex ?? 'female',
      gestationalWeeks: 40,
      emergencyContacts: [],
      expected: { pregnancyStart: start, dueDate: due, sexKnown: sex !== null },
    };
    const blob = this.photoBlob();
    if (blob) result.photo = blob;
    if (this.removePhoto) result.removePhoto = true;
    this.submitted.emit(result);
  }
}
