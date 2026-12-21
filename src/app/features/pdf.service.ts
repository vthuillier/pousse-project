import { inject, Injectable } from '@angular/core';
import { ChildProfile, DocumentPayload, Entry, ExamPayload, MemoryPayload, PhotoPayload } from '../core/model';
import { CarnetService } from '../core/services';
import { ExamSchedule, VaccineCalendar } from '../referentiels/types';
import { DOCUMENT_KINDS } from '../shared/entry-meta';
import { EmergencySection, PdfService, ReferentielsService } from './contracts';
import { birthLabel, emergencyRows } from './emergency-data';
import { buildGrowthRows } from './growth-data';
import { examViews, formatDateLong, formatDateShort, formatTime, todayIso, vaccineSteps } from './health-logic';
import type { PdfWriter } from './pdf-writer';

/** « Enregistré le 3 avril 2026 », ou « en avril 2026 » pour une date au mois ou à l'année près. */
function enregistreLe(date: string): string {
  return `Enregistré ${date.length === 10 ? 'le' : 'en'} ${formatDateLong(date)}`;
}

const TEXTES = {
  urgenceKicker: "Fiche d'urgence",
  urgenceTitre: (prenom: string, naissance: string) => `${prenom} · né(e) le ${naissance}`,
  aJourAu: (date: string) => `À jour au ${date}`,
  avertissement: "Une fois partagée, cette fiche n'est plus chiffrée. Donnez-la seulement à des personnes de confiance.",
  mentionSante: "Ces informations ne remplacent pas l'avis d'un professionnel de santé.",
  pied: (date: string) => `Généré sur l'appareil le ${date} · Pousse`,
  carnetKicker: 'Carnet de suivi',
  profil: 'Profil',
  naissance: 'Naissance',
  terme: (sa: number) => (sa >= 37 ? `${sa} SA (à terme)` : `${sa} SA (né avant terme : âge corrigé pour les courbes jusqu'à 2 ans)`),
  sexe: { female: 'Fille', male: 'Garçon' },
  mesures: 'Mesures',
  mesuresSource: 'Les percentiles sont calculés d’après les standards de croissance OMS ; ils décrivent la position de la mesure, sans interprétation. Âge corrigé utilisé pour les enfants nés avant 37 SA, jusqu’à 24 mois.',
  vaccins: 'Vaccins',
  rdv: 'Rendez-vous',
  examens: 'Examens',
  traitements: 'Traitements',
  allergies: 'Allergies',
  documents: 'Documents',
  souvenirs: 'Souvenirs',
  photos: 'Photos',
  aucun: 'Aucun enregistrement.',
  statut: { planned: 'Prévu', done: 'Fait', cancelled: 'Annulé' } as Record<string, string>,
  calendrierMissing: "Le calendrier vaccinal n'est pas disponible dans l'application : seuls les vaccins enregistrés sont listés.",
  nonRelu: "Référentiel transcrit depuis la source officielle, non relu par un professionnel de santé.",
};

const MAX_PHOTOS = 24;

function nowLabel(): string {
  return formatDateLong(todayIso());
}

@Injectable()
export class PdfServiceImpl extends PdfService {
  private readonly carnet = inject(CarnetService);
  private readonly referentiels = inject(ReferentielsService);

  async emergencySheet(child: ChildProfile, sections: EmergencySection[]): Promise<Blob> {
    const today = todayIso();
    const entries = this.carnet.entries().filter((e) => e.childId === child.id);
    const calendar = sections.includes('vaccines') ? await this.safeCalendar() : null;
    const rows = emergencyRows(child, entries, calendar, sections, today);

    // Chargé à la demande : pdf-lib et fontkit pèsent lourd et ne servent qu'ici.
    const { COLORS, PdfWriter } = await import('./pdf-writer');
    const w = await PdfWriter.create(`${TEXTES.urgenceKicker} – ${child.firstName}`);
    w.banner(TEXTES.urgenceKicker, TEXTES.urgenceTitre(child.firstName, birthLabel(child.birthDate)), COLORS.health);
    w.gap(4);
    for (const r of rows) {
      w.fieldRow(r.label, r.value);
      for (const d of r.detail.slice(0, 14)) {
        w.text(d, { size: 9, color: COLORS.muted, x: 44 + 14 + 150 + 14, maxWidth: w.contentWidth - 150 - 28 });
      }
      if (r.detail.length > 0) w.gap(6);
    }
    w.gap(10);
    w.notice(TEXTES.aJourAu(formatDateLong(today)), COLORS.reminderTint, COLORS.reminderOn);
    w.notice(TEXTES.avertissement, COLORS.healthTint, COLORS.healthOn);
    w.text(TEXTES.mentionSante, { size: 8.5, color: COLORS.muted });
    return w.finish(TEXTES.pied(formatDateLong(today)));
  }

  async fullBook(child: ChildProfile): Promise<Blob> {
    const today = todayIso();
    const entries = this.carnet.entries().filter((e) => e.childId === child.id);
    const [calendar, exams, growth] = await Promise.all([this.safeCalendar(), this.safeExams(), buildGrowthRows(this.referentiels, child, entries)]);

    const { COLORS, PdfWriter } = await import('./pdf-writer');
    const w = await PdfWriter.create(`Carnet de ${child.firstName}`);
    w.banner(TEXTES.carnetKicker, `${child.firstName} · né(e) le ${birthLabel(child.birthDate)}`, COLORS.growth);

    // Profil
    w.section(TEXTES.profil);
    w.table(
      [
        { label: '', width: 1 },
        { label: '', width: 3 },
      ],
      [
        [TEXTES.naissance, `${formatDateLong(child.birthDate)} · ${TEXTES.terme(child.gestationalWeeks)}`],
        ['Sexe (choix des courbes)', TEXTES.sexe[child.sex]],
        ['Groupe sanguin', child.bloodGroup || 'Non renseigné'],
        ['Médecin traitant', child.doctor?.name ? [child.doctor.name, child.doctor.phone].filter(Boolean).join(' · ') : 'Non renseigné'],
        ['Contacts', child.emergencyContacts.length ? child.emergencyContacts.map((c) => [c.name, c.relation, c.phone].filter(Boolean).join(' · ')).join('\n') : 'Non renseignés'],
        ...(child.emergencyNotes ? [['Notes', child.emergencyNotes]] : []),
      ],
    );

    // Mesures
    w.section(TEXTES.mesures);
    if (growth.rows.length === 0) {
      w.text(TEXTES.aucun, { color: COLORS.muted });
    } else {
      w.table(
        [
          { label: 'Date', width: 1.5 },
          { label: 'Âge', width: 1.4 },
          { label: 'Taille', width: 1.8 },
          { label: 'Poids', width: 1.8 },
          { label: 'Crâne', width: 1.8 },
          { label: 'IMC', width: 1.8 },
        ],
        growth.rows.map((r) => [formatDateShort(r.date), r.age, r.height, r.weight, r.head, r.bmi]),
      );
    }
    w.text(TEXTES.mesuresSource, { size: 8.5, color: COLORS.muted });
    if (growth.sources.length > 0) w.text(`Sources : ${growth.sources.join(' ; ')}`, { size: 8.5, color: COLORS.muted });

    // Vaccins
    w.section(TEXTES.vaccins);
    const doses = entries.filter((e): e is Entry<'vaccine'> => e.type === 'vaccine').sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
    if (calendar && calendar.meta.status !== 'manquant' && calendar.steps.length > 0) {
      const views = vaccineSteps(calendar, child.birthDate, entries, today);
      w.table(
        [
          { label: 'Étape', width: 1.3 },
          { label: 'Vaccins prévus', width: 3 },
          { label: 'Statut', width: 2.6 },
        ],
        views.map((v) => [
          v.step.ageLabel,
          v.step.vaccines.map((x) => x.name).join(', '),
          v.status === 'done' ? enregistreLe(v.doneOn ?? v.dueDate) : `Non enregistré · vers ${formatDateShort(v.dueDate)}`,
        ]),
      );
      w.text(`Calendrier : ${calendar.meta.source.title} · ${calendar.meta.source.publisher} · version ${calendar.meta.version}`, { size: 8.5, color: COLORS.muted });
      if (calendar.meta.status === 'transcrit-non-relu') w.text(TEXTES.nonRelu, { size: 8.5, color: COLORS.muted });
    } else {
      w.text(TEXTES.calendrierMissing, { size: 9.5, color: COLORS.muted });
    }
    if (doses.length > 0) {
      w.gap(6);
      w.text('Doses enregistrées', { font: 'bold', size: 10 });
      w.table(
        [
          { label: 'Date', width: 1.6 },
          { label: 'Vaccin', width: 3 },
          { label: 'Détails', width: 2.6 },
        ],
        doses.map((d) => [formatDateShort(d.occurredAt), d.payload.name, [d.payload.productName, d.payload.batchNumber ? `lot ${d.payload.batchNumber}` : '', d.payload.administeredBy].filter(Boolean).join(' · ')]),
      );
    }

    // Rendez-vous
    w.section(TEXTES.rdv);
    const appts = entries.filter((e): e is Entry<'appointment'> => e.type === 'appointment').sort((a, b) => (a.payload.dateTime || a.occurredAt).localeCompare(b.payload.dateTime || b.occurredAt));
    if (appts.length === 0) w.text(TEXTES.aucun, { color: COLORS.muted });
    else
      w.table(
        [
          { label: 'Date', width: 1.8 },
          { label: 'Rendez-vous', width: 3 },
          { label: 'Statut', width: 1.2 },
        ],
        appts.map((a) => [
          `${formatDateShort(a.occurredAt)}${a.payload.dateTime ? ` · ${formatTime(a.payload.dateTime)}` : ''}`,
          [a.payload.title, a.payload.professional, a.payload.place].filter(Boolean).join(' · '),
          TEXTES.statut[a.payload.status] ?? '',
        ]),
      );

    // Examens
    w.section(TEXTES.examens);
    const examEntries = entries.filter((e): e is Entry<'exam'> => e.type === 'exam');
    if (exams && exams.meta.status !== 'manquant' && exams.exams.length > 0) {
      w.table(
        [
          { label: 'Examen', width: 3 },
          { label: 'Repère', width: 1.5 },
          { label: 'Statut', width: 2 },
        ],
        examViews(exams, child.birthDate, entries).map((x) => [x.exam.label, x.exam.ageLabel, x.done ? enregistreLe(x.doneOn ?? x.dueDate) : `Non enregistré · vers ${formatDateShort(x.dueDate)}`]),
      );
    }
    const otherExams = examEntries.filter((e) => !(e.payload as ExamPayload).examId);
    if (otherExams.length > 0) {
      w.table(
        [
          { label: 'Date', width: 1.6 },
          { label: 'Examen', width: 4 },
        ],
        otherExams.map((e) => [formatDateShort(e.occurredAt), [e.payload.title, e.payload.professional, e.payload.note].filter(Boolean).join(' · ')]),
      );
    } else if (examEntries.length === 0 && !(exams && exams.exams.length > 0)) {
      w.text(TEXTES.aucun, { color: COLORS.muted });
    }

    // Traitements et allergies
    w.section(TEXTES.traitements);
    const treatments = entries.filter((e): e is Entry<'treatment'> => e.type === 'treatment');
    if (treatments.length === 0) w.text(TEXTES.aucun, { color: COLORS.muted });
    else
      w.table(
        [
          { label: 'Traitement', width: 2.6 },
          { label: 'Début', width: 1.5 },
          { label: 'Fin', width: 1.5 },
          { label: 'Note', width: 2 },
        ],
        treatments.map((t) => [[t.payload.name, t.payload.dosage].filter(Boolean).join(', '), t.payload.startDate ? formatDateShort(t.payload.startDate) : '', t.payload.endDate ? formatDateShort(t.payload.endDate) : '', t.payload.note ?? '']),
      );
    w.section(TEXTES.allergies);
    const allergies = entries.filter((e): e is Entry<'allergy'> => e.type === 'allergy');
    if (allergies.length === 0) w.text(TEXTES.aucun, { color: COLORS.muted });
    else
      w.table(
        [
          { label: 'Substance', width: 2.4 },
          { label: 'Réaction notée par les parents', width: 3.2 },
        ],
        allergies.map((a) => [a.payload.substance, [a.payload.reaction, a.payload.note].filter(Boolean).join(' · ')]),
      );

    // Documents
    const docs = entries.filter((e): e is Entry<'document'> => e.type === 'document');
    if (docs.length > 0) {
      w.section(TEXTES.documents);
      w.table(
        [
          { label: 'Date', width: 1.6 },
          { label: 'Document', width: 3 },
          { label: 'Type', width: 1.6 },
        ],
        docs.map((d) => [formatDateShort(d.occurredAt), (d.payload as DocumentPayload).title, DOCUMENT_KINDS[d.payload.kind] ?? '']),
      );
    }

    // Souvenirs
    const memories = entries.filter((e): e is Entry<'memory'> => e.type === 'memory').sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
    w.section(TEXTES.souvenirs);
    if (memories.length === 0) w.text(TEXTES.aucun, { color: COLORS.muted });
    else
      w.table(
        [
          { label: 'Date', width: 1.6 },
          { label: 'Souvenir', width: 4.6 },
        ],
        memories.map((m) => [formatDateShort(m.occurredAt), [(m.payload as MemoryPayload).firstTime ? '1re fois · ' : '', m.payload.title, m.payload.text ? ` — ${m.payload.text}` : ''].join('')]),
      );

    // Photos (miniatures)
    const photoItems = await this.photoThumbs(entries, w);
    if (photoItems.length > 0) {
      w.section(TEXTES.photos);
      w.imageGrid(photoItems);
    }

    w.gap(8);
    w.text(TEXTES.mentionSante, { size: 8.5, color: COLORS.muted });
    return w.finish(TEXTES.pied(nowLabel()));
  }

  private async safeCalendar(): Promise<VaccineCalendar | null> {
    try {
      return await this.referentiels.vaccineCalendar();
    } catch {
      return null;
    }
  }
  private async safeExams(): Promise<ExamSchedule | null> {
    try {
      return await this.referentiels.examSchedule();
    } catch {
      return null;
    }
  }

  /** Miniatures des photos les plus récentes, converties en JPEG (pdf-lib lit JPEG et PNG). */
  private async photoThumbs(entries: Entry[], w: PdfWriter) {
    const photos = entries
      .filter((e): e is Entry<'photo'> => e.type === 'photo')
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
    const items: { image: Awaited<ReturnType<PdfWriter['embedJpeg']>>; caption: string }[] = [];
    for (const p of photos) {
      for (const id of (p.payload as PhotoPayload).mediaIds ?? []) {
        if (items.length >= MAX_PHOTOS) return items;
        try {
          const blob = await this.carnet.mediaBlob(id, 'thumb');
          const jpeg = await toJpeg(blob, 480);
          if (!jpeg) continue;
          items.push({ image: await w.embedJpeg(jpeg), caption: formatDateShort(p.occurredAt) });
        } catch {
          // Une photo illisible ne doit pas empêcher la génération du carnet.
        }
      }
    }
    return items;
  }
}

/** Redessine une image sur un canvas blanc et renvoie des octets JPEG ; null si le navigateur ne sait pas la lire. */
async function toJpeg(blob: Blob, maxSide: number): Promise<Uint8Array | null> {
  const bitmap = await createImageBitmap(blob);
  try {
    const ratio = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * ratio));
    const h = Math.max(1, Math.round(bitmap.height * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);
    const out: Blob | null = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.8));
    return out ? new Uint8Array(await out.arrayBuffer()) : null;
  } finally {
    bitmap.close();
  }
}
