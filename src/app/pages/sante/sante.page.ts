import { ChangeDetectionStrategy, Component, OnDestroy, computed, effect, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Check, CalendarDays, Clock, FileText, HeartPulse, Info, Pill, Plus, Syringe, TriangleAlert, X } from 'lucide';
import { AppointmentPayload, DocumentPayload, Entry } from '../../core/model';
import { CarnetService } from '../../core/services';
import { ReferentielsService } from '../../features/contracts';
import { ExamView, examViews, formatDateLong, localDateTime, ofType, todayIso, vaccineSteps, vaccineSummary } from '../../features/health-logic';
import { ExamSchedule, VaccineCalendar } from '../../referentiels/types';
import { DOCUMENT_KINDS } from '../../shared/entry-meta';
import { formatDateFr, formatDateTimeFr } from '../../shared/format';
import { IconComponent } from '../../shared/icon';
import { CompagnonComponent } from '../../shared/compagnon';
import { MediaImgComponent } from '../../shared/media-img';
import { PageHeaderComponent } from '../../shared/page-header';
import { ToastService } from '../../shared/toast';

const TEXTES = {
  grossesse: {
    titre: 'Suivi de grossesse',
    texte: 'Les rendez-vous officiels, mois par mois.',
    vaccinsTitre: 'Les vaccins viendront après la naissance',
    vaccinsTexte: 'Le calendrier vaccinal de l’enfant s’affichera ici dès que vous aurez indiqué sa naissance.',
  },
  titre: (prenom: string) => `Santé de ${prenom}`,
  urgence: "Fiche d'urgence",
  onglets: { vaccins: 'Vaccins', rdv: 'Rendez-vous', documents: 'Documents' },
  ongletsLabel: 'Rubrique de santé',
  mention: "Ces informations ne remplacent pas l'avis d'un professionnel de santé.",
  vaccins: {
    recap: (done: number, total: number) => `${done} étape${done > 1 ? 's' : ''} sur ${total} enregistrée${done > 1 ? 's' : ''}`,
    prochaine: (date: string) => `Prochaine étape vers le ${date}`,
    toutes: 'Toutes les étapes du calendrier sont enregistrées',
    fait: (date: string, jour = true) => `Fait ${jour ? "le" : "en"} ${date}`,
    prevu: (date: string) => `Prévu vers le ${date}`,
    avenir: (date: string) => `Vers ${date}`,
    marquer: 'Marquer comme fait',
    marquerCourt: 'Déjà fait',
    rdv: 'Prendre RDV',
    retro: (n: number) => `Cocher les ${n} étapes déjà faites`,
    retroTitre: 'Étapes déjà faites',
    retroTexte: "Cochez les étapes faites avant d'utiliser Pousse. La date enregistrée sera le mois prévu par le calendrier, marquée comme approximative : vous pourrez la corriger avec le carnet papier.",
    retroNote: 'Saisie a posteriori, date approximative.',
    retroEnregistrer: (n: number) => (n > 0 ? `Enregistrer ${n} étape${n > 1 ? 's' : ''}` : 'Enregistrer'),
    retroAnnuler: 'Annuler',
    retroOk: (n: number) => `${n} étape${n > 1 ? 's' : ''} enregistrée${n > 1 ? 's' : ''}`,
    dejaFait: 'Ajouter un vaccin déjà fait',
    obligatoire: 'obligatoire',
    recommande: 'recommandé',
    statutFait: 'Fait',
    statutPrevu: 'Prévu',
    statutAvenir: 'À venir',
    etape: (age: string) => `Étape ${age}`,
    autres: 'Autres vaccins enregistrés',
    source: (titre: string, editeur: string, version: string) => `Calendrier : ${titre} · ${editeur} · version ${version}`,
    publie: (date: string) => `Publié le ${date}`,
    transcrit: (date: string) => `Transcrit le ${date}`,
    nonRelu: "Ce calendrier a été transcrit depuis la source officielle mais n'a pas été relu par un professionnel de santé. Vérifiez avec votre médecin.",
    manquant: "Le calendrier vaccinal n'est pas encore disponible dans l'application. Aucune étape n'est affichée : rien n'est supposé. Vous pouvez quand même enregistrer les vaccins déjà faits.",
    chargement: 'Chargement du calendrier…',
    lien: 'Source',
    ageReel: "Les étapes suivent l'âge réel de l'enfant, même s'il est né avant terme.",
  },
  rdv: {
    avenir: 'À venir',
    passes: 'Passés',
    aucunAvenir: 'Aucun rendez-vous planifié.',
    ajouter: 'Ajouter un rendez-vous',
    fait: 'Marquer comme fait',
    annule: 'Marquer comme annulé',
    statut: { planned: 'Prévu', done: 'Fait', cancelled: 'Annulé' } as Record<AppointmentPayload['status'], string>,
    aConfirmer: 'À confirmer',
    reperes: "Examens obligatoires : repères",
    reperesTexte: "Dates indicatives d'après la date de naissance, selon le calendrier officiel des examens obligatoires.",
    examFait: (date: string) => `Enregistré le ${date}`,
    examVers: (date: string) => `Vers le ${date}`,
    examSource: (titre: string, version: string) => `${titre} · version ${version}`,
    examNonRelu: "Non relu par un professionnel de santé.",
    examManquant: "Le calendrier des examens obligatoires n'est pas encore disponible dans l'application.",
    certificat: 'Certificat de santé',
    ajouterExamen: 'Ajouter un examen',
  },
  docs: {
    titre: 'Documents',
    ajouter: 'Ajouter un document',
    aucun: 'Aucun document enregistré.',
    ouvrir: (t: string) => `Ouvrir ${t}`,
    fermer: 'Fermer',
    traitements: 'Traitements',
    allergies: 'Allergies',
    ajouterTraitement: 'Ajouter un traitement',
    ajouterAllergie: 'Ajouter une allergie',
    aucunTraitement: 'Aucun traitement enregistré.',
    aucuneAllergie: 'Aucune allergie enregistrée.',
    depuis: (date: string) => `depuis le ${date}`,
    jusqu: (date: string) => `jusqu'au ${date}`,
    pagesPlus: (n: number) => `${n} images`,
  },
  vide: { titre: 'Rien dans la rubrique santé pour le moment', texte: 'Les vaccins, rendez-vous et documents que vous ajoutez apparaissent ici.' },
  retourVue: 'Image en plein écran',
};

type Tab = 'vaccins' | 'rdv' | 'documents';
const TABS: Tab[] = ['vaccins', 'rdv', 'documents'];
const ONGLET_PARAM: Record<string, Tab> = { vaccins: 'vaccins', rdv: 'rdv', 'rendez-vous': 'rdv', documents: 'documents' };

@Component({
  selector: 'app-sante-page',
  imports: [RouterLink, IconComponent, CompagnonComponent, MediaImgComponent, PageHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page">
      <app-page-header [title]="T.titre(child()?.firstName ?? '')" backFallback="/accueil">
        <a class="icon-btn" routerLink="/urgence" [attr.aria-label]="T.urgence" [title]="T.urgence"><app-icon [icon]="HeartPulse" /></a>
      </app-page-header>

      <div class="segmented" role="tablist" [attr.aria-label]="T.ongletsLabel">
        @for (t of tabs; track t) {
          <button type="button" role="tab" [id]="'tab-' + t" [attr.aria-selected]="tab() === t" [attr.aria-controls]="'panel-' + t" (click)="selectTab(t)">
            {{ T.onglets[t] }}
          </button>
        }
      </div>

      @if (child()?.expected) {
        <a class="card preg-link" routerLink="/grossesse">
          <app-compagnon pose="calendrier" [width]="84" />
          <span class="grow"><span class="title">{{ T.grossesse.titre }}</span><span class="sub">{{ T.grossesse.texte }}</span></span>
        </a>
      }

      <!-- Vaccins -->
      @if (tab() === 'vaccins' && child()?.expected) {
        <section id="panel-vaccins" role="tabpanel" aria-labelledby="tab-vaccins" class="stack">
          <div class="empty-state">
            <app-compagnon pose="endormi" [width]="170" />
            <h2>{{ T.grossesse.vaccinsTitre }}</h2>
            <p>{{ T.grossesse.vaccinsTexte }}</p>
          </div>
        </section>
      } @else if (tab() === 'vaccins') {
        <section id="panel-vaccins" role="tabpanel" aria-labelledby="tab-vaccins" class="stack">
          @if (calendarState() === 'loading') {
            <p class="muted">{{ T.vaccins.chargement }}</p>
          } @else if (calendarState() === 'missing') {
            <div class="notice warn"><app-icon [icon]="Info" /><p>{{ T.vaccins.manquant }}</p></div>
          } @else {
            <div class="recap" role="group" aria-label="Résumé du calendrier vaccinal">
              <span class="ring" aria-hidden="true" [style.--p]="progress()">{{ summary().done }}/{{ summary().total }}</span>
              <div>
                <p class="recap-main">{{ T.vaccins.recap(summary().done, summary().total) }}</p>
                <p class="recap-sub">
                  @if (nextStep(); as n) {
                    {{ T.vaccins.prochaine(longDate(n.dueDate)) }}
                  } @else {
                    {{ T.vaccins.toutes }}
                  }
                </p>
              </div>
            </div>

            @if (pastUndone().length >= 2) {
              <button type="button" class="btn secondary block" (click)="openRetro()"><app-icon [icon]="Check" />{{ T.vaccins.retro(pastUndone().length) }}</button>
            }
            @if (retroOpen()) {
              <div class="sheet-backdrop" (click)="retroOpen.set(false)">
                <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="retro-t" (click)="$event.stopPropagation()">
                  <div class="sheet-handle"></div>
                  <h2 id="retro-t">{{ T.vaccins.retroTitre }}</h2>
                  <p class="small muted retro-text">{{ T.vaccins.retroTexte }}</p>
                  <div class="retro-list">
                    @for (v of pastUndone(); track v.step.id) {
                      <label class="retro-item">
                        <input type="checkbox" [checked]="retroSel().has(v.step.id)" (change)="toggleRetro(v.step.id)" />
                        <span><span class="label">{{ v.step.ageLabel }}</span><br /><span class="small muted">{{ vaccineNames(v) }}</span></span>
                      </label>
                    }
                  </div>
                  <div class="retro-actions">
                    <button type="button" class="btn block" [disabled]="busy() || retroSel().size === 0" (click)="saveRetro()">{{ T.vaccins.retroEnregistrer(retroSel().size) }}</button>
                    <button type="button" class="btn outline block" (click)="retroOpen.set(false)">{{ T.vaccins.retroAnnuler }}</button>
                  </div>
                </div>
              </div>
            }

            <ol class="frise">
              @for (v of steps(); track v.step.id) {
                <li class="step" [class.done]="v.status === 'done'" [class.planned]="v.status === 'planned'">
                  <span class="dot" aria-hidden="true">
                    @if (v.status === 'done') { <app-icon [icon]="Check" [strokeWidth]="3" /> }
                  </span>
                  <div class="step-body">
                    <h3>
                      {{ v.step.ageLabel }} · {{ vaccineNames(v) }}
                    </h3>
                    <p class="status-line">
                      <span class="status-tag">{{ statusLabel(v.status) }}</span>
                      @switch (v.status) {
                        @case ('done') { {{ T.vaccins.fait(shortDate(v.doneOn ?? v.dueDate), (v.doneOn ?? v.dueDate).length === 10) }} }
                        @case ('planned') { {{ T.vaccins.prevu(longDate(v.dueDate)) }} }
                        @default { {{ T.vaccins.avenir(monthDate(v.dueDate)) }} }
                      }
                    </p>
                    <ul class="vax-list">
                      @for (x of v.step.vaccines; track x.name) {
                        <li>{{ x.name }} <span class="muted">({{ x.mandatory ? T.vaccins.obligatoire : T.vaccins.recommande }})</span>@if (x.note) { <span class="muted"> · {{ x.note }}</span> }</li>
                      }
                    </ul>
                    @if (v.step.note) { <p class="small muted">{{ v.step.note }}</p> }
                    @for (e of v.entries; track e.id) {
                      <a class="entry-link" [routerLink]="['/entree', e.id]">{{ doseLine(e) }}</a>
                    }
                    @if (v.step.id === nextStep()?.step?.id) {
                      <div class="actions">
                        <a class="btn small dark" routerLink="/ajouter" [queryParams]="{ type: 'vaccine', stepId: v.step.id }">{{ T.vaccins.marquer }}</a>
                        <a class="btn small outline" routerLink="/ajouter" [queryParams]="{ type: 'appointment' }">{{ T.vaccins.rdv }}</a>
                      </div>
                    } @else if (v.status === 'planned') {
                      <div class="actions">
                        <a class="btn small outline" routerLink="/ajouter" [queryParams]="{ type: 'vaccine', stepId: v.step.id }">{{ T.vaccins.marquerCourt }}</a>
                      </div>
                    }
                  </div>
                </li>
              }
            </ol>
            <p class="small muted">{{ T.vaccins.ageReel }}</p>
          }

          @if (otherVaccines().length > 0) {
            <h2>{{ T.vaccins.autres }}</h2>
            <div class="list">
              @for (e of otherVaccines(); track e.id) {
                <a class="row-item" [routerLink]="['/entree', e.id]">
                  <span class="icon-badge health"><app-icon [icon]="Syringe" /></span>
                  <span><span class="title">{{ e.payload.name }}</span><br /><span class="sub">{{ shortDate(e.occurredAt) }}</span></span>
                </a>
              }
            </div>
          }

          <a class="btn outline block add-done" routerLink="/ajouter" [queryParams]="{ type: 'vaccine' }"><app-icon [icon]="Plus" />{{ T.vaccins.dejaFait }}</a>

          @if (calendar(); as cal) {
            @if (cal.meta.status !== 'manquant') {
              <div class="source small muted">
                <p>{{ T.vaccins.source(cal.meta.source.title, cal.meta.source.publisher, cal.meta.version) }}</p>
                <p>
                  @if (cal.meta.publishedAt) { {{ T.vaccins.publie(longDate(cal.meta.publishedAt)) }} · }
                  @if (cal.meta.transcribedAt) { {{ T.vaccins.transcrit(longDate(cal.meta.transcribedAt)) }} · }
                  <a [href]="cal.meta.source.url" target="_blank" rel="noopener noreferrer">{{ T.vaccins.lien }}</a>
                </p>
              </div>
              @if (cal.meta.status === 'transcrit-non-relu') {
                <div class="notice warn"><app-icon [icon]="TriangleAlert" /><p>{{ T.vaccins.nonRelu }}</p></div>
              }
            }
          }
        </section>
      }

      <!-- Rendez-vous -->
      @if (tab() === 'rdv') {
        <section id="panel-rdv" role="tabpanel" aria-labelledby="tab-rdv" class="stack">
          <h2>{{ T.rdv.avenir }}</h2>
          @if (upcomingAppts().length === 0) {
            <p class="muted">{{ T.rdv.aucunAvenir }}</p>
          }
          @for (e of upcomingAppts(); track e.id) {
            <article class="card appt">
              <a class="appt-main" [routerLink]="['/entree', e.id]">
                <span class="icon-badge reminder"><app-icon [icon]="CalendarDays" /></span>
                <span>
                  <span class="title">{{ apptPayload(e).title }}</span><br />
                  <span class="sub">{{ dateTime(e) }}@if (apptPayload(e).professional) { · {{ apptPayload(e).professional }} }</span>
                  @if (apptPayload(e).place) { <br /><span class="sub">{{ apptPayload(e).place }}</span> }
                </span>
              </a>
              <div class="actions">
                <button type="button" class="btn small secondary" [disabled]="busy()" (click)="setStatus(e, 'done')">{{ T.rdv.fait }}</button>
                <button type="button" class="btn small outline" [disabled]="busy()" (click)="setStatus(e, 'cancelled')">{{ T.rdv.annule }}</button>
              </div>
            </article>
          }
          <a class="btn block" routerLink="/ajouter" [queryParams]="{ type: 'appointment' }"><app-icon [icon]="Plus" />{{ T.rdv.ajouter }}</a>

          @if (pastAppts().length > 0) {
            <h2>{{ T.rdv.passes }}</h2>
            @for (e of pastAppts(); track e.id) {
              <article class="card appt">
                <a class="appt-main" [routerLink]="['/entree', e.id]">
                  <span class="icon-badge health"><app-icon [icon]="Clock" /></span>
                  <span>
                    <span class="title">{{ apptPayload(e).title }}</span><br />
                    <span class="sub">{{ dateTime(e) }} · {{ apptPayload(e).status === 'planned' ? T.rdv.aConfirmer : T.rdv.statut[apptPayload(e).status] }}</span>
                  </span>
                </a>
                @if (apptPayload(e).status === 'planned') {
                  <div class="actions">
                    <button type="button" class="btn small secondary" [disabled]="busy()" (click)="setStatus(e, 'done')">{{ T.rdv.fait }}</button>
                    <button type="button" class="btn small outline" [disabled]="busy()" (click)="setStatus(e, 'cancelled')">{{ T.rdv.annule }}</button>
                  </div>
                }
              </article>
            }
          }

          @if (child()?.expected) {
          } @else {
          <h2>{{ T.rdv.reperes }}</h2>
          <p class="small muted">{{ T.rdv.reperesTexte }}</p>
          @if (examState() === 'missing') {
            <div class="notice warn"><app-icon [icon]="Info" /><p>{{ T.rdv.examManquant }}</p></div>
          } @else {
            <ul class="exams">
              @for (x of exams(); track x.exam.id) {
                <li class="card exam" [class.done]="x.done">
                  <span class="title">{{ x.exam.label }}</span>
                  <span class="sub">
                    {{ x.exam.ageLabel }}
                    @if (x.done) { · {{ T.rdv.examFait(shortDate(x.doneOn ?? x.dueDate)) }} } @else { · {{ T.rdv.examVers(longDate(x.dueDate)) }} }
                  </span>
                  @if (x.exam.window) { <span class="sub">{{ x.exam.window }}</span> }
                  @if (x.exam.certificate) { <span class="sub">{{ T.rdv.certificat }}</span> }
                </li>
              }
            </ul>
            <a class="btn outline block" routerLink="/ajouter" [queryParams]="{ type: 'exam' }"><app-icon [icon]="Plus" />{{ T.rdv.ajouterExamen }}</a>
            @if (examSchedule(); as sch) {
              <p class="small muted">{{ T.rdv.examSource(sch.meta.source.title, sch.meta.version) }}</p>
              @if (sch.meta.status === 'transcrit-non-relu') {
                <p class="small muted">{{ T.rdv.examNonRelu }}</p>
              }
            }
          }
          }
        </section>
      }

      <!-- Documents, traitements, allergies -->
      @if (tab() === 'documents') {
        <section id="panel-documents" role="tabpanel" aria-labelledby="tab-documents" class="stack">
          <h2>{{ T.docs.titre }}</h2>
          @if (documents().length === 0) {
            <div class="empty-state">
              <app-compagnon pose="calendrier" [width]="150" />
              <h3>{{ T.vide.titre }}</h3>
              <p>{{ T.vide.texte }}</p>
            </div>
          } @else {
            <ul class="doc-grid">
              @for (d of documents(); track d.id) {
                <li>
                  <button type="button" class="doc" [attr.aria-label]="T.docs.ouvrir(docPayload(d).title)" (click)="openDoc(d)">
                    <span class="thumb">
                      @if (docPayload(d).mediaIds[0]; as m) {
                        <app-media-img [mediaId]="m" variant="thumb" [alt]="docPayload(d).title" />
                      } @else {
                        <span class="thumb-ph"><app-icon [icon]="FileText" /></span>
                      }
                    </span>
                    <span class="title">{{ docPayload(d).title }}</span>
                    <span class="sub">{{ docKind(d) }} · {{ shortDate(d.occurredAt) }}</span>
                  </button>
                </li>
              }
            </ul>
          }
          <a class="btn block" routerLink="/ajouter" [queryParams]="{ type: 'document' }"><app-icon [icon]="Plus" />{{ T.docs.ajouter }}</a>

          <h2>{{ T.docs.traitements }}</h2>
          @if (treatments().length === 0) { <p class="muted">{{ T.docs.aucunTraitement }}</p> }
          @for (e of treatments(); track e.id) {
            <a class="row-item card-row" [routerLink]="['/entree', e.id]">
              <span class="icon-badge health"><app-icon [icon]="Pill" /></span>
              <span>
                <span class="title">{{ e.payload.name }}@if (e.payload.dosage) { · {{ e.payload.dosage }} }</span><br />
                <span class="sub">
                  @if (e.payload.startDate) { {{ T.docs.depuis(shortDate(e.payload.startDate)) }} }
                  @if (e.payload.endDate) { {{ T.docs.jusqu(shortDate(e.payload.endDate)) }} }
                </span>
              </span>
            </a>
          }
          <a class="btn outline block" routerLink="/ajouter" [queryParams]="{ type: 'treatment' }"><app-icon [icon]="Plus" />{{ T.docs.ajouterTraitement }}</a>

          <h2>{{ T.docs.allergies }}</h2>
          @if (allergies().length === 0) { <p class="muted">{{ T.docs.aucuneAllergie }}</p> }
          @for (e of allergies(); track e.id) {
            <a class="row-item card-row" [routerLink]="['/entree', e.id]">
              <span class="icon-badge health"><app-icon [icon]="TriangleAlert" /></span>
              <span>
                <span class="title">{{ e.payload.substance }}</span>
                @if (e.payload.reaction) { <br /><span class="sub">{{ e.payload.reaction }}</span> }
              </span>
            </a>
          }
          <a class="btn outline block" routerLink="/ajouter" [queryParams]="{ type: 'allergy' }"><app-icon [icon]="Plus" />{{ T.docs.ajouterAllergie }}</a>
        </section>
      }

      <p class="mention small muted"><app-icon [icon]="Info" /> {{ T.mention }}</p>
    </main>

    @if (viewerUrls().length > 0) {
      <div class="viewer" role="dialog" aria-modal="true" [attr.aria-label]="T.retourVue" (click)="closeViewer()">
        <button type="button" class="icon-btn close" [attr.aria-label]="T.docs.fermer" (click)="closeViewer()"><app-icon [icon]="X" /></button>
        <div class="viewer-scroll">
          @for (u of viewerUrls(); track u) {
            <img [src]="u" [alt]="viewerTitle()" (click)="$event.stopPropagation()" />
          }
        </div>
      </div>
    }
  `,
  styles: `
    .preg-link { display: flex; align-items: center; gap: var(--s-md); text-decoration: none; color: inherit; background: linear-gradient(160deg, var(--memory-tint), var(--surface) 75%); border-color: transparent; padding-block: var(--s-sm); }
    .preg-link .grow { display: flex; flex-direction: column; }
    .preg-link .title { font-weight: 800; color: var(--memory-on-tint); }
    .preg-link .sub { font-size: var(--fs-small); }
    .stack { display: flex; flex-direction: column; gap: var(--s-md); }
    .stack > h2 { margin-top: var(--s-sm); }
    .list { display: flex; flex-direction: column; gap: var(--s-sm); }
    .recap { display: flex; align-items: center; gap: var(--s-lg); padding: var(--s-lg); border-radius: var(--r-card); background: var(--health-text); color: #fff; }
    .recap-main { font-family: var(--font-heading); font-size: 20px; font-weight: 600; }
    .recap-sub { font-size: var(--fs-small); font-weight: 700; margin-top: 2px; }
    .ring {
      width: 56px; height: 56px; border-radius: 50%; flex: none; display: grid; place-items: center;
      font-weight: 800; font-size: 14px; position: relative; color: #fff; isolation: isolate;
      background: conic-gradient(#fff calc(var(--p, 0) * 1%), rgb(255 255 255 / 30%) 0);
    }
    .ring::before { content: ''; position: absolute; inset: 5px; border-radius: 50%; background: var(--health-text); }
    .frise { list-style: none; margin: 0; padding: 0; }
    .step { position: relative; display: flex; gap: var(--s-md); padding-bottom: var(--s-lg); }
    .step::before { content: ''; position: absolute; left: 15px; top: 32px; bottom: 0; width: 2px; background: var(--border); }
    .step:last-child::before { display: none; }
    .dot { width: 32px; height: 32px; border-radius: 50%; flex: none; border: 3px solid var(--border); background: var(--surface); display: grid; place-items: center; color: #fff; font-size: 16px; z-index: 1; }
    .step.done .dot { background: var(--growth); border-color: var(--growth); }
    .step.planned .dot { border-color: var(--reminder); }
    .step-body { flex: 1; min-width: 0; padding: 2px 0 0; }
    .step.planned .step-body { background: var(--reminder-tint); color: var(--reminder-on-tint); border-radius: 16px; padding: var(--s-md); }
    .step-body h3 { font-family: var(--font-body); font-weight: 800; font-size: 16px; }
    .status-line { font-size: var(--fs-small); margin-top: 2px; color: var(--ink-muted); }
    .step.planned .status-line { color: var(--reminder-on-tint); font-weight: 700; }
    .status-tag { display: inline-block; font-weight: 800; font-size: 12px; padding: 1px 8px; border-radius: var(--r-chip); background: var(--border-soft); color: var(--ink); margin-right: 6px; }
    .step.done .status-tag { background: var(--growth-tint); color: var(--growth-on-tint); }
    .step.planned .status-tag { background: var(--reminder); color: #3b2a00; }
    .vax-list { margin: var(--s-sm) 0 0; padding-left: 18px; font-size: var(--fs-small); }
    .entry-link { display: block; font-size: var(--fs-small); font-weight: 700; margin-top: 6px; min-height: 24px; }
    .retro-text { margin: var(--s-sm) 0 var(--s-md); }
    .retro-list { display: flex; flex-direction: column; gap: var(--s-sm); }
    .retro-item { display: flex; gap: var(--s-md); align-items: flex-start; padding: var(--s-md); border: 1.5px solid var(--border); border-radius: var(--r-input); cursor: pointer; }
    .retro-item input { width: 24px; height: 24px; flex: none; accent-color: var(--action); margin-top: 2px; }
    .retro-actions { display: grid; gap: var(--s-sm); margin-top: var(--s-lg); }
    .actions { display: flex; flex-wrap: wrap; gap: var(--s-sm); margin-top: var(--s-md); }
    .actions .btn { flex: 1 1 auto; }
    .add-done { color: var(--health-text); border-color: var(--health); }
    .appt { display: flex; flex-direction: column; gap: var(--s-sm); padding: var(--s-md); }
    .appt-main { display: flex; gap: var(--s-md); align-items: center; text-decoration: none; color: inherit; min-height: var(--touch-min); }
    .appt .title, .exam .title, .doc .title { font-weight: 800; }
    .sub { font-size: var(--fs-small); color: var(--ink-muted); }
    .exams { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s-sm); }
    .exam { display: flex; flex-direction: column; padding: var(--s-md) var(--s-lg); }
    .exam.done { border-left: 4px solid var(--growth); }
    .doc-grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--s-md); }
    .doc { width: 100%; display: flex; flex-direction: column; gap: 4px; text-align: left; background: var(--surface); border: 1px solid var(--border-soft); border-radius: var(--r-card); padding: var(--s-sm); cursor: pointer; min-height: var(--touch-min); box-shadow: var(--shadow-card); }
    .thumb { display: block; width: 100%; aspect-ratio: 4 / 3; border-radius: 14px; overflow: hidden; background: var(--health-tint); }
    .thumb-ph { display: grid; place-items: center; height: 100%; font-size: 32px; color: var(--health-text); }
    .mention { display: flex; gap: var(--s-sm); align-items: flex-start; margin-top: var(--s-sm); }
    .viewer { position: fixed; inset: 0; z-index: 60; background: rgb(15 17 30 / 94%); display: flex; flex-direction: column; }
    .viewer .close { position: absolute; top: calc(var(--safe-top) + 12px); right: 12px; z-index: 2; background: #fff; }
    .viewer-scroll { flex: 1; overflow: auto; padding: calc(var(--safe-top) + 64px) 12px 24px; display: flex; flex-direction: column; gap: 12px; align-items: center; }
    .viewer-scroll img { max-width: 100%; height: auto; border-radius: 8px; }
  `,
})
export class SantePage implements OnDestroy {
  protected readonly T = TEXTES;
  protected readonly tabs = TABS;
  protected readonly Check = Check;
  protected readonly CalendarDays = CalendarDays;
  protected readonly Clock = Clock;
  protected readonly FileText = FileText;
  protected readonly HeartPulse = HeartPulse;
  protected readonly Info = Info;
  protected readonly Pill = Pill;
  protected readonly Plus = Plus;
  protected readonly Syringe = Syringe;
  protected readonly TriangleAlert = TriangleAlert;
  protected readonly X = X;

  private readonly carnet = inject(CarnetService);
  private readonly referentiels = inject(ReferentielsService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService, { optional: true });

  /** Paramètre d'URL `?onglet=` (liaison des paramètres de route sur les entrées). */
  readonly onglet = input<string | undefined>();

  protected readonly child = this.carnet.currentChild;
  private readonly entries = this.carnet.entries;

  protected readonly tab = computed<Tab>(() => ONGLET_PARAM[this.onglet() ?? ''] ?? 'vaccins');

  protected readonly calendar = signal<VaccineCalendar | null>(null);
  protected readonly examSchedule = signal<ExamSchedule | null>(null);
  protected readonly calendarState = computed<'loading' | 'missing' | 'ready'>(() => {
    const c = this.calendar();
    if (!c) return 'loading';
    return c.meta.status === 'manquant' || c.steps.length === 0 ? 'missing' : 'ready';
  });
  protected readonly examState = computed<'loading' | 'missing' | 'ready'>(() => {
    const c = this.examSchedule();
    if (!c) return 'loading';
    return c.meta.status === 'manquant' || c.exams.length === 0 ? 'missing' : 'ready';
  });

  private readonly now = signal(new Date());
  protected readonly busy = signal(false);

  protected readonly steps = computed(() => {
    const c = this.child();
    const cal = this.calendar();
    if (!c || !cal || this.calendarState() !== 'ready') return [];
    return vaccineSteps(cal, c.birthDate, this.entries(), todayIso(this.now()));
  });
  protected readonly summary = computed(() => vaccineSummary(this.steps()));
  /** Prochaine étape non faite à partir d'aujourd'hui (sinon la première non faite). */
  protected readonly nextStep = computed(() => {
    const today = todayIso(this.now());
    const undone = this.steps().filter((v) => v.status !== 'done');
    return undone.find((v) => v.dueDate >= today) ?? undone[0] ?? null;
  });
  /** Étapes dont la date est passée et qui ne sont pas enregistrées : saisie rétroactive. */
  protected readonly pastUndone = computed(() => {
    const today = todayIso(this.now());
    return this.steps().filter((v) => v.status !== 'done' && v.dueDate < today);
  });
  protected readonly retroOpen = signal(false);
  protected readonly retroSel = signal<ReadonlySet<string>>(new Set());

  protected openRetro(): void {
    // Pré-coche seulement les étapes comportant un vaccin obligatoire ; le reste au choix du parent.
    this.retroSel.set(new Set(this.pastUndone().filter((v) => v.step.vaccines.some((x) => x.mandatory)).map((v) => v.step.id)));
    this.retroOpen.set(true);
  }

  protected toggleRetro(id: string): void {
    const next = new Set(this.retroSel());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.retroSel.set(next);
  }

  protected async saveRetro(): Promise<void> {
    const c = this.child();
    if (!c) return;
    const chosen = this.pastUndone().filter((v) => this.retroSel().has(v.step.id));
    this.busy.set(true);
    try {
      for (const v of chosen) {
        await this.carnet.add({
          childId: c.id,
          type: 'vaccine',
          occurredAt: v.dueDate.slice(0, 7),
          occurredPrecision: 'month',
          payload: { stepId: v.step.id, name: this.vaccineNames(v), note: TEXTES.vaccins.retroNote },
        });
      }
      this.retroOpen.set(false);
      this.toast?.show(TEXTES.vaccins.retroOk(chosen.length));
    } finally {
      this.busy.set(false);
    }
  }
  protected readonly progress = computed(() => {
    const s = this.summary();
    return s.total === 0 ? 0 : Math.round((s.done / s.total) * 100);
  });
  protected readonly exams = computed<ExamView[]>(() => {
    const c = this.child();
    const sch = this.examSchedule();
    if (!c || !sch || this.examState() !== 'ready') return [];
    return examViews(sch, c.birthDate, this.entries());
  });

  /** Vaccins enregistrés qui ne se rattachent à aucune étape du calendrier affiché. */
  protected readonly otherVaccines = computed(() => {
    const ids = new Set(this.steps().map((s) => s.step.id));
    return ofType(this.entries(), 'vaccine').filter((e) => !e.payload.stepId || !ids.has(e.payload.stepId));
  });

  private readonly appointments = computed(() => this.entries().filter((e): e is Entry<'appointment'> => e.type === 'appointment'));
  protected readonly upcomingAppts = computed(() => {
    const now = localDateTime(this.now());
    return this.appointments()
      .filter((e) => e.payload.status === 'planned' && this.when(e) >= now)
      .sort((a, b) => this.when(a).localeCompare(this.when(b)));
  });
  protected readonly pastAppts = computed(() => {
    const now = localDateTime(this.now());
    return this.appointments()
      .filter((e) => !(e.payload.status === 'planned' && this.when(e) >= now))
      .sort((a, b) => this.when(b).localeCompare(this.when(a)));
  });

  protected readonly documents = computed(() => this.entries().filter((e): e is Entry<'document'> => e.type === 'document'));
  protected readonly treatments = computed(() => this.entries().filter((e): e is Entry<'treatment'> => e.type === 'treatment'));
  protected readonly allergies = computed(() => this.entries().filter((e): e is Entry<'allergy'> => e.type === 'allergy'));

  protected readonly viewerUrls = signal<string[]>([]);
  protected readonly viewerTitle = signal('');

  constructor() {
    this.referentiels.vaccineCalendar().then((c) => this.calendar.set(c), () => this.calendar.set({ meta: missingMeta('calendrier-vaccinal'), steps: [] }));
    this.referentiels.examSchedule().then((e) => this.examSchedule.set(e), () => this.examSchedule.set({ meta: missingMeta('examens-obligatoires'), exams: [] }));
    effect((onCleanup) => {
      const id = setInterval(() => this.now.set(new Date()), 60_000);
      onCleanup(() => clearInterval(id));
    });
  }

  ngOnDestroy(): void {
    this.revokeViewer();
  }

  protected selectTab(t: Tab): void {
    void this.router.navigate([], { queryParams: { onglet: t }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  protected statusLabel(s: 'done' | 'planned' | 'upcoming'): string {
    return s === 'done' ? TEXTES.vaccins.statutFait : s === 'planned' ? TEXTES.vaccins.statutPrevu : TEXTES.vaccins.statutAvenir;
  }

  protected vaccineNames(v: { step: { vaccines: { name: string }[] } }): string {
    return v.step.vaccines.map((x) => x.name).join(', ');
  }

  protected doseLine(e: Entry<'vaccine'>): string {
    const p = e.payload;
    const parts = [p.name, p.productName, p.batchNumber ? `lot ${p.batchNumber}` : '', p.administeredBy].filter(Boolean);
    return parts.join(' · ');
  }

  protected shortDate(iso: string): string {
    // La précision se lit dans la forme de la date : AAAA, AAAA-MM ou AAAA-MM-JJ.
    const precision = iso.length === 4 ? 'year' : iso.length === 7 ? 'month' : 'day';
    return formatDateFr(iso, precision, { withYear: true });
  }
  protected longDate(iso: string): string {
    return formatDateLong(iso);
  }
  protected monthDate(iso: string): string {
    return formatDateFr(iso, 'month');
  }
  protected dateTime(e: Entry<'appointment'>): string {
    return formatDateTimeFr(e.payload.dateTime || e.occurredAt);
  }
  protected apptPayload(e: Entry<'appointment'>): AppointmentPayload {
    return e.payload;
  }
  protected docPayload(e: Entry<'document'>): DocumentPayload {
    return e.payload;
  }
  protected docKind(e: Entry<'document'>): string {
    return DOCUMENT_KINDS[e.payload.kind] ?? DOCUMENT_KINDS['other'];
  }

  private when(e: Entry<'appointment'>): string {
    return e.payload.dateTime || `${e.occurredAt}T00:00`;
  }

  protected async setStatus(e: Entry<'appointment'>, status: AppointmentPayload['status']): Promise<void> {
    this.busy.set(true);
    try {
      await this.carnet.correct<'appointment'>(e.id, { ...e.payload, status });
    } finally {
      this.busy.set(false);
    }
  }

  protected async openDoc(d: Entry<'document'>): Promise<void> {
    const ids = d.payload.mediaIds ?? [];
    if (ids.length === 0) {
      void this.router.navigate(['/entree', d.id]);
      return;
    }
    this.revokeViewer();
    this.viewerTitle.set(d.payload.title);
    const urls = await Promise.all(ids.map((id) => this.carnet.mediaUrl(id, 'original').catch(() => null)));
    this.viewerUrls.set(urls.filter((u): u is string => !!u));
  }

  protected closeViewer(): void {
    this.revokeViewer();
  }

  private revokeViewer(): void {
    for (const u of this.viewerUrls()) URL.revokeObjectURL(u);
    this.viewerUrls.set([]);
  }
}

function missingMeta(id: string): VaccineCalendar['meta'] {
  return { id, version: '', publishedAt: null, transcribedAt: null, reviewedBy: null, status: 'manquant', source: { title: '', publisher: '', url: '' } };
}
