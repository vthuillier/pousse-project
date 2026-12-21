// Génère suivi-grossesse.json : les rendez-vous du suivi de grossesse, mois par mois.
// Données saisies à la main depuis leurs sources officielles (voir meta.notes). Aucune valeur inventée.
// Usage : node scripts/referentiels/grossesse.mjs [dossier de sortie]
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const sortie = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'referentiels');
const jour = '2026-12-21';

/** Mois de grossesse comptés à partir de la date de début de grossesse ; fromMonth et toMonth inclus. */
const s = (id, label, fromMonth, toMonth, whenLabel, details, mandatory = true) => ({ id, label, fromMonth, toMonth, whenLabel, details, mandatory });

const steps = [
  s('g01-consultation-1', '1re consultation', 1, 3, 'Avant la fin du 3e mois', [
    'Le médecin ou la sage-femme fait la déclaration de grossesse à l’Assurance maladie et à la Caf (ou la MSA).',
    '1re échographie, dite de datation.',
    'Examens prescrits lors de cette consultation (prise de sang, dépistages).',
  ]),
  s('g02-entretien-prenatal', 'Entretien prénatal précoce', 4, 9, 'Conseillé dès le 4e mois', [
    'Obligatoire. Avec une sage-femme ou un médecin, seule ou en couple : un temps d’échange sur le projet de naissance et les besoins d’accompagnement.',
    'Il n’est jamais trop tard pour le faire. Le calendrier des séances de préparation à la naissance y est défini.',
  ]),
  s('g03-consultation-2', '2e consultation', 4, 4, '4e mois', [
    'Un examen de prévention bucco-dentaire est possible à partir du 4e mois.',
  ]),
  s('g04-consultation-3', '3e consultation', 5, 5, '5e mois', [
    'Prise de sang.',
    'Échographie : morphologie et croissance du fœtus.',
  ]),
  s('g05-consultation-4', '4e consultation', 6, 6, '6e mois', ['Prise de sang.']),
  s('g06-consultation-5', '5e consultation', 7, 7, '7e mois', [
    'Échographie : emplacement du placenta, position et développement du bébé.',
    'Les séances de préparation à la naissance et à la parentalité commencent le plus souvent à partir du 7e mois.',
  ]),
  s('g07-consultation-6', '6e consultation', 8, 8, '8e mois', [
    'Consultation pré-anesthésique, obligatoire même sans péridurale.',
    '2e détermination du groupe sanguin, à ce rendez-vous ou au suivant.',
  ]),
  s('g08-consultation-7', '7e consultation', 9, 9, '9e mois', ['Dernière consultation avant la naissance.']),
];

const suivi = {
  meta: {
    id: 'suivi-grossesse',
    version: 'fiche vérifiée le 2026-03-16',
    publishedAt: '2026-03-16',
    transcribedAt: jour,
    reviewedBy: null,
    status: 'transcrit-non-relu',
    source: {
      title: 'Grossesse : examens médicaux',
      publisher: 'Service-Public.fr (DILA, Premier ministre), citant les articles R2122-1 à R2122-3 du Code de la santé publique',
      url: 'https://www.service-public.gouv.fr/particuliers/vosdroits/F963',
    },
    notes: [
      'Transcrit le ' + jour + ' depuis la fiche service-public F963, « Vérifié le 16 mars 2026 » : 7 consultations, la 1re avant la fin du 3e mois, puis une par mois du 4e au 9e mois ; consultation pré-anesthésique obligatoire au 8e mois.',
      'Entretien prénatal précoce : obligatoire selon F963 (« une fois la déclaration de grossesse effectuée ») ; le moment conseillé vient de la page Assurance Maladie « Suivi mensuel de la grossesse à partir du 4e mois » (ameli.fr, 2 juin 2026, https://www.ameli.fr/assure/sante/devenir-parent/grossesse/grossesse-en-bonne-sante/grossesse/consultation-suivi-mensuel) : « de préférence dès le 4e mois. Mais il n’est jamais trop tard pour le réaliser ».',
      'Mois de grossesse : comptés en mois civils à partir de la date de début de grossesse saisie par la famille (celle que donne le médecin ou la sage-femme). L’app ne calcule ni le terme ni les semaines d’aménorrhée : la date prévue d’accouchement est saisie telle que donnée par le professionnel.',
      'Écart entre sources : ameli place la 2e échographie au 4e mois (« entre 20 et 24 semaines d’aménorrhée »), F963 la cite au 5e mois. Ce fichier suit F963 ; à trancher à la relecture.',
      'Détail des examens biologiques volontairement résumé (« prise de sang », « dépistages ») : la liste complète est sur la fiche.',
      'Non repris : suivi après l’accouchement (entretien postnatal, examen postnatal de la mère), dépistage néonatal.',
      'Non relu par un professionnel de santé.',
    ].join('\n'),
  },
  steps,
};

writeFileSync(join(sortie, 'suivi-grossesse.json'), JSON.stringify(suivi, null, 2) + '\n');
console.log(`suivi-grossesse.json : ${steps.length} étapes`);
