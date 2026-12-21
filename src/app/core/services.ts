// Contrats des services centraux. Les écrans ne dépendent que de ces classes abstraites ;
// l'implémentation réelle (chiffrée, SQLite) est fournie dans app.config.ts.
import { Signal } from '@angular/core';
import {
  BookEvent,
  ChildProfile,
  ContentType,
  Entry,
  MediaRef,
  PayloadByType,
  Precision,
  Section,
} from './model';

export type VaultState = 'loading' | 'new' | 'locked' | 'unlocked';

/**
 * Coffre de l'appareil : une clé aléatoire de 256 bits protège tout ce qui est stocké localement.
 * Elle est enveloppée par la clé de secours (6 mots, Argon2id) et par le Keystore (biométrie).
 */
export abstract class VaultService {
  abstract readonly state: Signal<VaultState>;
  /** Vrai si le déverrouillage biométrique est configuré sur cet appareil. */
  abstract readonly biometricEnabled: Signal<boolean>;
  /** Vrai si l'appareil propose une biométrie utilisable (faux sur le web). */
  abstract readonly biometricAvailable: Signal<boolean>;

  /** Crée le coffre. Renvoie les 6 mots de la clé de secours, à afficher une seule fois. */
  abstract create(): Promise<string[]>;
  abstract unlockWithBiometric(): Promise<void>;
  /** Lève une erreur lisible si les mots sont faux. */
  abstract unlockWithRecoveryWords(words: string[]): Promise<void>;
  abstract enableBiometric(): Promise<void>;
  abstract disableBiometric(): Promise<void>;
  abstract lock(): void;
  /** Efface toutes les données de CET appareil (jamais celles d'un autre membre). */
  abstract wipeThisDevice(): Promise<void>;
}

export interface NewEntry<T extends ContentType> {
  childId: string;
  type: T;
  occurredAt: string;
  occurredPrecision?: Precision;
  payload: PayloadByType[T];
}

/** Carnet(s) déchiffré(s) en mémoire et opérations d'écriture (toujours en ajout seul). */
export abstract class CarnetService {
  /** Profils des enfants, triés par date de naissance. */
  abstract readonly children: Signal<ChildProfile[]>;
  /** Enfant affiché ; null si aucun profil. */
  abstract readonly currentChild: Signal<ChildProfile | null>;
  /** Entrées de l'enfant courant, de la plus récente à la plus ancienne (occurredAt puis recordedAt). */
  abstract readonly entries: Signal<Entry[]>;
  /** Entrées de chaque enfant (clé : identifiant de l'enfant), pour les rappels de toute la famille. */
  abstract readonly entriesByChild: Signal<Map<string, Entry[]>>;
  /** Identifiant de l'auteur sur cet appareil. */
  abstract readonly authorId: Signal<string>;

  abstract selectChild(childId: string): void;
  abstract createChild(profile: Omit<ChildProfile, 'id' | 'createdAt' | 'updatedAt'>): Promise<ChildProfile>;
  abstract updateChild(profile: ChildProfile): Promise<void>;

  abstract add<T extends ContentType>(entry: NewEntry<T>): Promise<Entry<T>>;
  /** Crée un événement de correction. */
  abstract correct<T extends ContentType>(
    entryId: string,
    payload: PayloadByType[T],
    occurredAt?: string,
    occurredPrecision?: Precision,
  ): Promise<void>;
  /** Crée un événement de suppression et détruit la clé de l'entrée (crypto-shredding) et ses médias. */
  abstract remove(entryId: string): Promise<void>;

  /** Chiffre et stocke une image : miniature (~512 px) + original. */
  abstract addMedia(childId: string, section: Section, blob: Blob): Promise<MediaRef>;
  /** URL objet (blob:) de la miniature ou de l'original déchiffré. L'appelant la révoque. */
  abstract mediaUrl(mediaId: string, variant: 'thumb' | 'original'): Promise<string>;
  abstract mediaBlob(mediaId: string, variant: 'thumb' | 'original'): Promise<Blob>;

  /** Tous les événements bruts de l'enfant (pour l'export JSON). */
  abstract rawEvents(childId: string): Promise<BookEvent[]>;
}
