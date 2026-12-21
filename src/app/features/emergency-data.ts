// Contenu de la fiche d'urgence : lignes calculées à partir du profil et des entrées.
// Partagé par l'aperçu de l'écran « urgence » et par le PDF, pour qu'ils restent identiques.
// Afficher sans interpréter : « aucune enregistrée » dit ce que contient le carnet, pas qu'il n'y a rien.
import { ChildProfile, Contact, Entry } from '../core/model';
import { VaccineCalendar } from '../referentiels/types';
import { EmergencySection } from './contracts';
import { formatDateLong, ofType, vaccineSteps, vaccineSummary } from './health-logic';

export const EMERGENCY_ORDER: EmergencySection[] = ['allergies', 'treatments', 'bloodGroup', 'doctor', 'contacts', 'vaccines', 'notes'];

export const EMERGENCY_LABELS: Record<EmergencySection, string> = {
  allergies: 'Allergies',
  treatments: 'Traitements en cours',
  bloodGroup: 'Groupe sanguin',
  doctor: 'Médecin traitant',
  contacts: 'Parents et contacts',
  vaccines: 'Vaccins',
  notes: 'Notes',
};

export interface EmergencyRow {
  section: EmergencySection;
  label: string;
  value: string;
  /** Lignes de détail supplémentaires (PDF seulement). */
  detail: string[];
  /** Vrai si la rubrique n'est pas renseignée dans le carnet. */
  missing: boolean;
}

function contactLine(c: Contact): string {
  const name = c.relation ? `${c.name} (${c.relation})` : c.name;
  return c.phone ? `${name} · ${c.phone}` : name;
}

export function emergencyRows(
  child: ChildProfile,
  entries: Entry[],
  calendar: VaccineCalendar | null,
  sections: EmergencySection[],
  today: string,
): EmergencyRow[] {
  const rows: EmergencyRow[] = [];
  for (const section of EMERGENCY_ORDER) {
    if (!sections.includes(section)) continue;
    const label = EMERGENCY_LABELS[section];
    let value = '';
    let detail: string[] = [];
    let missing = false;

    switch (section) {
      case 'allergies': {
        const list = entries.filter((e): e is Entry<'allergy'> => e.type === 'allergy');
        if (list.length === 0) {
          value = 'Aucune enregistrée';
          missing = true;
        } else {
          value = list.map((e) => (e.payload.reaction ? `${e.payload.substance} (${e.payload.reaction})` : e.payload.substance)).join(' ; ');
        }
        break;
      }
      case 'treatments': {
        const list = ofType(entries, 'treatment').filter(
          (e) => (!e.payload.startDate || e.payload.startDate <= today) && (!e.payload.endDate || e.payload.endDate >= today),
        );
        if (list.length === 0) {
          value = 'Aucun enregistré';
          missing = true;
        } else {
          value = list.map((e) => (e.payload.dosage ? `${e.payload.name}, ${e.payload.dosage}` : e.payload.name)).join(' ; ');
        }
        break;
      }
      case 'bloodGroup':
        value = child.bloodGroup?.trim() || 'À renseigner';
        missing = !child.bloodGroup?.trim();
        break;
      case 'doctor':
        value = child.doctor?.name ? contactLine(child.doctor) : 'À renseigner';
        missing = !child.doctor?.name;
        break;
      case 'contacts':
        if (child.emergencyContacts.length === 0) {
          value = 'À renseigner';
          missing = true;
        } else {
          value = child.emergencyContacts.map(contactLine).join('\n');
        }
        break;
      case 'vaccines': {
        const doses = entries.filter((e): e is Entry<'vaccine'> => e.type === 'vaccine').sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
        if (calendar && calendar.meta.status !== 'manquant' && calendar.steps.length > 0) {
          const s = vaccineSummary(vaccineSteps(calendar, child.birthDate, entries, today));
          value = `${s.done} étape${s.done > 1 ? 's' : ''} sur ${s.total} enregistrée${s.done > 1 ? 's' : ''} (calendrier ${calendar.meta.version})`;
        } else {
          value = doses.length === 0 ? 'Aucun enregistré' : `${doses.length} vaccin${doses.length > 1 ? 's' : ''} enregistré${doses.length > 1 ? 's' : ''}`;
        }
        missing = doses.length === 0;
        detail = doses.map((d) => `${d.payload.name} · ${formatDateLong(d.occurredAt)}${d.payload.batchNumber ? ` · lot ${d.payload.batchNumber}` : ''}`);
        break;
      }
      case 'notes':
        value = child.emergencyNotes?.trim() || 'Aucune note';
        missing = !child.emergencyNotes?.trim();
        break;
    }
    rows.push({ section, label, value, detail, missing });
  }
  return rows;
}

/** 'AAAA-MM-JJ' -> 'JJ/MM/AAAA' */
export function birthLabel(birthDate: string): string {
  const [y, m, d] = birthDate.split('-');
  return `${d}/${m}/${y}`;
}
