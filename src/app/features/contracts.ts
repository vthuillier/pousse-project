// Contrats entre briques développées en parallèle. Chaque service est implémenté dans son
// propre fichier par son propriétaire (voir docs/architecture-v1.md) ; les écrans n'utilisent que
// ces classes abstraites.
import { Signal } from '@angular/core';
import { ChildProfile, Upcoming } from '../core/model';
import type { ChildReminders, ReminderPrefs } from './health-logic';
import { ExamSchedule, GrowthIndicator, GrowthTable, PregnancySchedule, ReferentialMeta, VaccineCalendar } from '../referentiels/types';

/** Chargement des référentiels embarqués (propriétaire : référentiels). */
export abstract class ReferentielsService {
  /** Table OMS adaptée à l'âge (standards 0-5 ans, puis référence 5-19 ans). null si absente. */
  abstract growthTable(indicator: GrowthIndicator, sex: ChildProfile['sex'], ageDays: number): Promise<GrowthTable | null>;
  /** Toutes les tables d'un indicateur et d'un sexe, triées par âge (pour tracer une courbe longue). */
  abstract growthTables(indicator: GrowthIndicator, sex: ChildProfile['sex']): Promise<GrowthTable[]>;
  abstract vaccineCalendar(): Promise<VaccineCalendar>;
  abstract examSchedule(): Promise<ExamSchedule>;
  abstract pregnancySchedule(): Promise<PregnancySchedule>;
  /** Métadonnées de tous les référentiels, pour l'écran « À propos des données ». */
  abstract allMeta(): Promise<ReferentialMeta[]>;
}

/** Échéances à venir de l'enfant courant : rendez-vous, étapes vaccinales, examens (propriétaire : santé). */
export abstract class UpcomingService {
  abstract readonly upcoming: Signal<Upcoming[]>;
  /** Échéances de chaque enfant, plus loin dans le temps, pour planifier les rappels. */
  abstract readonly forReminders: Signal<ChildReminders[]>;
}

/** Notifications locales (propriétaire : santé). Aucune notification ne passe par un serveur. */
export abstract class RemindersService {
  /** Demande l'autorisation si besoin, puis replanifie toutes les notifications à partir des données. */
  abstract resync(): Promise<void>;
  abstract readonly permission: Signal<'granted' | 'denied' | 'prompt' | 'unavailable'>;
  /** Réglages propres à ce téléphone. */
  abstract readonly prefs: Signal<ReminderPrefs>;
  abstract setPrefs(prefs: ReminderPrefs): void;
  /** Demande l'autorisation d'afficher des notifications (bouton des réglages). */
  abstract requestPermission(): Promise<void>;
}

/** PDF générés sur l'appareil (propriétaire : santé). */
export abstract class PdfService {
  /** Fiche d'urgence ; `sections` choisies par l'utilisateur. Renvoie le PDF. */
  abstract emergencySheet(child: ChildProfile, sections: EmergencySection[]): Promise<Blob>;
  /** Carnet complet lisible (toutes les entrées, courbes en tableau, vaccins). */
  abstract fullBook(child: ChildProfile): Promise<Blob>;
}

export type EmergencySection = 'allergies' | 'treatments' | 'bloodGroup' | 'doctor' | 'contacts' | 'vaccines' | 'notes';

/** Export et partage de fichiers (propriétaire : cœur). */
export abstract class ExportService {
  /** Archive JSON complète (événements déchiffrés + médias en base64) d'un enfant, conforme à docs/format-v1.md. */
  abstract exportJson(childId: string): Promise<Blob>;
  /** Ouvre la feuille de partage du système (ou téléchargement sur le web). */
  abstract share(blob: Blob, fileName: string, title: string): Promise<void>;
}
