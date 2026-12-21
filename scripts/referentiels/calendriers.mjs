#!/usr/bin/env node
// Génère calendrier-vaccinal-2026.json et examens-obligatoires.json.
// Les données sont transcrites À LA MAIN depuis les sources officielles citées dans `notes`
// (PDF du calendrier vaccinal 2026, fiche service-public F35490) : ce script ne fait que les mettre en forme.
// Usage : node scripts/referentiels/calendriers.mjs [dossier-de-sortie]
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const sortie = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'referentiels');
const jour = '2026-12-21';

// ---------------- Calendrier vaccinal ----------------
const O = true, R = false;
const v = (name, mandatory, note) => (note ? { name, mandatory, note } : { name, mandatory });
const steps = [
  { id: 'naissance', ageLabel: 'Naissance', ageMonths: 0, vaccines: [
    v('Anticorps monoclonal contre le VRS (Beyfortus)', R, 'Immunisation (et non vaccin) dès la naissance pour les nourrissons nés pendant la campagne, avant la saison d’épidémie sinon ; réservée aux enfants dont la mère n’a pas reçu Abrysvo pendant la grossesse.'),
  ] },
  { id: 'm2', ageLabel: '2 mois', ageMonths: 2, vaccines: [
    v('Diphtérie, tétanos, coqueluche acellulaire, poliomyélite (DTCaP)', O, '1re injection de la primovaccination (vaccin hexavalent DTCaP-Hib-HepB).'),
    v('Haemophilus influenzae b (Hib)', O),
    v('Hépatite B', O),
    v('Pneumocoque (PnC)', O),
    v('Rotavirus', R, '1re dose (Rotarix ou RotaTeq) ; schéma complet avec le même vaccin.'),
  ] },
  { id: 'm3', ageLabel: '3 mois', ageMonths: 3, vaccines: [
    v('Méningocoque B', O, '1re dose (enfants nés à compter du 1er janvier 2023).'),
    v('Rotavirus', R, '2e dose (dernière dose pour Rotarix ; 2e sur 3 pour RotaTeq).'),
  ] },
  { id: 'm4', ageLabel: '4 mois', ageMonths: 4, vaccines: [
    v('Diphtérie, tétanos, coqueluche acellulaire, poliomyélite (DTCaP)', O, '2e injection de la primovaccination.'),
    v('Haemophilus influenzae b (Hib)', O),
    v('Hépatite B', O),
    v('Pneumocoque (PnC)', O),
    v('Rotavirus (3e dose, RotaTeq uniquement)', R, 'Le tableau du calendrier indique « +/- Rota » : 3e dose seulement avec RotaTeq.'),
  ] },
  { id: 'm5', ageLabel: '5 mois', ageMonths: 5, vaccines: [
    v('Méningocoque B', O, '2e dose (enfants nés à compter du 1er janvier 2023).'),
  ] },
  { id: 'm6', ageLabel: '6 mois', ageMonths: 6, vaccines: [
    v('Méningocoque ACWY (vaccin conjugué)', O, '1re dose, Nimenrix (enfants nés à compter du 1er janvier 2023).'),
  ] },
  { id: 'm11', ageLabel: '11 mois', ageMonths: 11, vaccines: [
    v('Diphtérie, tétanos, coqueluche acellulaire, poliomyélite (DTCaP)', O, 'Rappel.'),
    v('Haemophilus influenzae b (Hib)', O, 'Rappel.'),
    v('Hépatite B', O, 'Rappel.'),
    v('Pneumocoque (PnC)', O, 'Rappel.'),
  ] },
  { id: 'm12', ageLabel: '12 mois', ageMonths: 12, vaccines: [
    v('Méningocoque B', O, 'Rappel (enfants nés à compter du 1er janvier 2023).'),
    v('Méningocoque ACWY (vaccin conjugué)', O, 'Rappel, Nimenrix ou MenQuadfi (enfants nés à compter du 1er janvier 2023).'),
    v('Rougeole, oreillons, rubéole (ROR)', O, '1re dose.'),
  ] },
  { id: 'm16-18', ageLabel: '16–18 mois', ageMonths: 16, vaccines: [
    v('Rougeole, oreillons, rubéole (ROR)', O, '2e dose, entre 16 et 18 mois.'),
  ] },
  { id: 'a6', ageLabel: '6 ans', ageMonths: 72, vaccines: [
    v('Diphtérie, tétanos, coqueluche acellulaire, poliomyélite (DTCaP)', R, 'Rappel recommandé à 6 ans (doses entières).'),
  ] },
  { id: 'a11-14', ageLabel: '11–14 ans', ageMonths: 132, vaccines: [
    v('Diphtérie, tétanos, coqueluche acellulaire, poliomyélite (dTcaP)', R, 'Rappel entre 11 et 13 ans (doses réduites ; DTCaP à doses entières si pas de rappel coquelucheux à 6 ans).'),
    v('Papillomavirus humains (HPV)', R, 'Filles et garçons de 11 à 14 ans révolus : 2 doses espacées de 5 à 13 mois (Gardasil 9).'),
    v('Méningocoque ACWY (vaccin conjugué)', R, '1 dose entre 11 et 14 ans, quel que soit le statut vaccinal antérieur.'),
  ] },
  { id: 'a15-24', ageLabel: '15 ans et plus (rattrapage)', ageMonths: 180, vaccines: [
    v('Papillomavirus humains (HPV)', R, 'Rattrapage de 15 à 26 ans révolus : 3 doses selon le schéma 0, 2, 6 mois (Gardasil 9).'),
    v('Méningocoque ACWY (vaccin conjugué)', R, 'Rattrapage : 1 dose entre 15 et 24 ans révolus.'),
    v('Méningocoque B', R, 'Peut être proposée de 15 à 24 ans révolus.'),
  ] },
];
const vaccinal = {
  meta: {
    id: 'calendrier-vaccinal-2026',
    version: '2026 (juillet 2026)',
    publishedAt: '2026-07-01',
    transcribedAt: jour,
    reviewedBy: null,
    status: 'transcrit-non-relu',
    source: {
      title: 'Calendrier des vaccinations et recommandations vaccinales 2026 (juillet 2026), tableau 4.1 « chez les enfants et les adolescents » et chapitres 2.x',
      publisher: 'Ministère de la Santé',
      url: 'https://sante.gouv.fr/IMG/pdf/2026_07_calendrier_vaccinal-2026_a4_93p_v11.pdf',
    },
    notes: [
      'Transcrit à la main depuis le PDF officiel de 93 pages (page « Le calendrier des vaccinations » : https://www.sante.fr/le-calendrier-des-vaccinations, lien vers le PDF ci-dessus).',
      'Le serveur sante.gouv.fr refuse le téléchargement automatisé (« Request Rejected ») : le fichier réellement lu est une copie du même document (« Calendrier des vaccinations et recommandations vaccinales 2026 », Juillet 2026, 93 pages) hébergée sur https://res.cloudinary.com/dpkkwt8w0/raw/upload/v1786964353/2026-08/CALENDRIER%202026.pdf, téléchargée le ' + jour + '. Authenticité par rapport au PDF de sante.gouv.fr non vérifiée octet à octet : À CONFIRMER à la relecture.',
      'sha256 du PDF lu : e2cbd96672e35a3469df118638e32a94b7b8068aa8d9849a8463e7db0f466743',
      'Pages utilisées : tableau 4.1 (p. 58, âges lus sur l’image de la page) ; obligations et schémas : chapitres 2.5, 2.9, 2.10, 2.11, 2.12, 2.13, 2.17, 2.18 et rubrique « Points-clefs » (p. 5-6).',
      'Obligatoire selon la source : DTCaP, Hib, hépatite B, pneumocoque et ROR pour les enfants nés à compter du 1er janvier 2018 ; méningocoques ACWY et B pour les enfants nés à compter du 1er janvier 2023. Les autres vaccins sont « recommandés » (mandatory = false).',
      'Périmètre : recommandations générales du nourrisson à l’adolescent (tableau 4.1, partie « Recommandations générales » et rattrapages de 15 ans et plus). Non repris : populations particulières ou à risque, rattrapages transitoires 2-4 ans, hépatite B de rattrapage, calendriers Guyane/Mayotte/Réunion/Antilles, grippe, Covid-19, BCG.',
      'Les âges sont des âges réels (jamais l’âge corrigé), y compris pour les prématurés. Tout âge « cible » est le début de la fenêtre indiquée dans le libellé.',
      'Vérification partielle le 2026-12-21 : le PDF de sante.gouv.fr renvoie désormais « Page non trouvée » (HTTP 404, même avec un User-Agent de navigateur) et n’a pas pu être lu. Les étapes du nourrisson ont été contrôlées contre la page officielle Vaccination Info Service « Nourrissons et enfants (de la naissance à 10 ans) », mise à jour le 03.05.2026 (https://vaccination-info-service.fr/La-vaccination-au-cours-de-la-vie/nourrissons-et-enfants-de-la-naissance-a-10-ans, sha256 f1f536cf37b042b436daedc30e9905c17e6c34df47756df25f14cbbb69efc7b7) : DTCaP-Hib-HepB et pneumocoque à 2, 4 et 11 mois ; ROR à 12 et 16-18 mois ; méningocoque B à 3, 5 et 12 mois ; ACWY à 6 et 12 mois (B et ACWY obligatoires pour les nés depuis le 01/01/2023, les autres de la liste pour les nés depuis le 01/01/2018) ; rotavirus et anticorps monoclonal VRS recommandés ; rappel DTCaP à 6 ans. Aucun écart avec ce JSON. Le détail (rotavirus 2-3-4 mois, adolescents) reste vérifié uniquement contre la copie cloudinary.',
      'Non relu par un professionnel de santé.',
    ].join('\n'),
  },
  steps,
};

// ---------------- Examens obligatoires ----------------
const MOIS = 30.4375, AN = 365.25;
const m = (n) => Math.round(n * MOIS);
const a = (n) => Math.round(n * AN);
const e = (id, label, ageLabel, ageDays, extra = {}) => ({ id, label, ageLabel, ageDays, ...extra });
const exams = [
  e('e01-naissance', 'Examen du nouveau-né', 'Dans les 8 jours suivant la naissance', 0, { window: 'dans les 8 jours suivant la naissance', certificate: true }),
  e('e02-sem2', 'Examen de la 2e semaine', 'Au cours de la 2e semaine', 14, { window: 'au cours de la 2e semaine', certificate: false }),
  e('e03-m1', 'Examen du 1er mois', '1 mois', m(1), { window: 'entre 1 et 5 mois (5 examens)', certificate: false }),
  e('e04-m2', 'Examen du 2e mois', '2 mois', m(2), { window: 'entre 1 et 5 mois (5 examens)', certificate: false }),
  e('e05-m3', 'Examen du 3e mois', '3 mois', m(3), { window: 'entre 1 et 5 mois (5 examens)', certificate: false }),
  e('e06-m4', 'Examen du 4e mois', '4 mois', m(4), { window: 'entre 1 et 5 mois (5 examens)', certificate: false }),
  e('e07-m5', 'Examen du 5e mois', '5 mois', m(5), { window: 'entre 1 et 5 mois (5 examens)', certificate: false }),
  e('e08-m8', 'Examen du 9e mois', '8 mois', m(8), { window: 'à 8 mois (« au cours du 9e mois » dans l’arrêté du 14 novembre 2024)', certificate: true }),
  e('e09-m11', 'Examen du 11e mois', '11 mois', m(11), { certificate: false }),
  e('e10-m12', 'Examen du 12e mois', '12 mois', m(12), { certificate: false }),
  e('e11-m16-18', 'Examen du 16e au 18e mois', 'Entre 16 et 18 mois', m(16), { window: 'entre 16 et 18 mois', certificate: false }),
  e('e12-m23-24', 'Examen du 24e mois', 'Entre 23 et 24 mois', m(23), { window: 'entre 23 et 24 mois', certificate: true }),
  e('e13-a2', 'Examen de 2 ans', '2 ans', a(2), { window: 'entre 2 et 5 ans : 1 examen par an', certificate: false }),
  e('e14-a3', 'Examen de 3 ans', '3 ans', a(3), { window: 'entre 2 et 5 ans : 1 examen par an', certificate: false }),
  e('e15-a4', 'Examen de 4 ans', '4 ans', a(4), { window: 'entre 2 et 5 ans : 1 examen par an', certificate: false }),
  e('e16-a5', 'Examen de 5 ans', '5 ans', a(5), { window: 'entre 2 et 5 ans : 1 examen par an', certificate: false }),
  e('e17-a6', 'Examen de 6 ans', '6 ans', a(6), { certificate: false }),
  e('e18-a8-9', 'Examen de 8-9 ans', 'Entre 8 et 9 ans inclus', a(8), { window: 'entre 8 et 9 ans inclus', certificate: false }),
  e('e19-a11-13', 'Examen de 11-13 ans', 'Entre 11 et 13 ans inclus', a(11), { window: 'entre 11 et 13 ans inclus', certificate: false }),
  e('e20-a15-16', 'Examen de 15-16 ans', 'Entre 15 et 16 ans inclus', a(15), { window: 'entre 15 et 16 ans inclus', certificate: false }),
];
const examens = {
  meta: {
    id: 'examens-obligatoires',
    version: 'fiche vérifiée le 2026-07-29',
    publishedAt: '2026-07-29',
    transcribedAt: jour,
    reviewedBy: null,
    status: 'transcrit-non-relu',
    source: {
      title: 'Visites médicales de l’enfant : examens obligatoires (jusqu’à 6 ans ; à 6 ans et plus)',
      publisher: 'Service-Public.fr (DILA, Premier ministre), citant les articles R2132-1 à R2132-3 du Code de la santé publique',
      url: 'https://www.service-public.gouv.fr/particuliers/vosdroits/F35490',
    },
    notes: [
      'Transcrit depuis les deux onglets de la fiche service-public F35490, « Vérifié le 29 juillet 2026 », téléchargés le ' + jour + ' :',
      '  - https://www.service-public.gouv.fr/particuliers/vosdroits/F35490/0?idFicheParent=F967 (jusqu’à 6 ans), sha256 060a56389b79ad5a9833459db37ceb2bf28db4ef63dbda4640b4fc9415cf238f',
      '  - https://www.service-public.gouv.fr/particuliers/vosdroits/F35490/1?idFicheParent=F967 (6 ans et plus), sha256 f2630cc4f9fa2de7a523de38aec2ad4c60efc24bbf686627f7d137fdcb996fbe',
      'Légifrance (texte réglementaire) refuse le téléchargement automatisé (HTTP 403) : le texte de l’arrêté en vigueur n’a PAS été lu directement. Textes cités par la fiche : CSP R2132-1 à R2132-3 ; arrêté du 26 février 2019 (calendrier) ; arrêtés du 14 novembre 2024 (certificats de santé aux 8 jours, 9e et 24e mois ; carnet de santé). À vérifier sur Légifrance à la relecture.',
      'Âges donnés par la source : dans les 8 jours ; 2e semaine ; « entre 1 et 5 mois : 5 examens » ; 8 mois ; 11 mois ; 12 mois ; 16-18 mois ; 23-24 mois ; 2, 3, 4, 5 ans (1 par an) ; 6 ans ; 8-9 ans ; 11-13 ans ; 15-16 ans = 20 examens.',
      'CONFIRMÉ le 2026-12-21 par la page officielle Assurance Maladie « 20 examens de suivi médical de l’enfant et de l’adolescent » (ameli.fr, 11 août 2025, https://www.ameli.fr/assure/sante/themes/suivi-medical-de-l-enfant-et-de-l-adolescent/enfant-et-adolescent-20-examens-de-suivi-medical, sha256 fbf3c8059608d2f2f4ef605378a378c7243919978faa9b128a61343c4bbe0bc1) : rendez-vous « dans les 8 jours, 2e semaine, à 1 mois, 2 mois, 3 mois, 4 mois, 5 mois, 8 mois, 11 mois, 12 mois, entre le 16e et le 18e mois, entre le 23e et le 24e mois, à 2, 3, 4 et 5 ans », puis 6 ans, 8-9 ans, 11-13 ans, 15-16 ans. Cela lève le doute sur les mois des 5 examens (1 à 5 mois ; l’affiche Cnam de 2019 https://afpa.org/content/uploads/2024/04/calendrier_des_examens_de_suivi_de_lenfant_1_page.pdf, sha256 4b88cddaa01d3b05334668a8d0eb445a6c4c96307b35d7854f242e33c9f9f55f, concordait déjà). Les deux examens « 23-24 mois » et « 2 ans » existent bien tous deux ; il n’y a pas d’examen du 13e mois. L’examen « à 8 mois » est dit « du 9e mois » dans l’intitulé de l’arrêté (certificat) ; les sources lues disent « 8 mois ».',
      'Certificats de santé : 3, à l’issue de l’examen des 8 jours (1er), de l’examen de 8 mois (2e, « 9e mois » dans l’intitulé de l’arrêté) et de l’examen de 23-24 mois (3e). Les autres examens : certificate = false.',
      'ageDays est l’âge cible en jours (mois = 30,4375 j, an = 365,25 j) ; pour une fenêtre, c’est le début de la fenêtre (voir `window`). Pour l’examen des 8 jours, 0 = dès la naissance.',
      'Non repris : le rendez-vous de dépistage cardio-neuro-vasculaire de l’année suivant les 6 ans, ajouté « en complément de ces 20 examens depuis le 29 juillet 2026 » selon la fiche ; la visite à l’école maternelle (3-4 ans).',
      'Non relu par un professionnel de santé.',
    ].join('\n'),
  },
  exams,
};

writeFileSync(join(sortie, 'calendrier-vaccinal-2026.json'), JSON.stringify(vaccinal, null, 2) + '\n');
writeFileSync(join(sortie, 'examens-obligatoires.json'), JSON.stringify(examens, null, 2) + '\n');
console.log(`calendrier-vaccinal-2026.json : ${steps.length} étapes ; examens-obligatoires.json : ${exams.length} examens`);
