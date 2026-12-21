// Ce que la synchro demande au carnet local. Implémenté par SecureCarnetService.
// La synchro ne manipule que des enregistrements chiffrés : elle ne voit jamais un événement en clair.
import type { ChildRecord, EventRecord, MediaRecord } from '../core/keyring';

export type MediaVariant = 'thumb' | 'original';

export interface ImportReport {
  /** Événements ajoutés au carnet. */
  added: number;
  /** Entrées détruites à la suite d'une suppression reçue. */
  shredded: number;
  /** Fichiers ignorés car illisibles (mauvaise clé ou données altérées). */
  rejected: number;
}

export interface SyncBridge {
  /** Copie de la clé du carnet ; l'appelant l'efface après usage. */
  carnetKey(childId: string): Uint8Array;
  childRecord(childId: string): ChildRecord;
  hasChild(childId: string): boolean;

  /** Tous les événements stockés, y compris détruits (data et clé à null). */
  localEvents(childId: string): Promise<EventRecord[]>;
  /** Tous les médias stockés, y compris détruits. */
  localMedia(childId: string): Promise<MediaRecord[]>;
  /** Fichier chiffré d'un média ; null s'il n'existe pas (pas de miniature, ou média détruit). */
  readMediaFile(mediaId: string, variant: MediaVariant): Promise<Uint8Array | null>;

  /** Vérifie, stocke et applique des événements reçus (y compris les suppressions). */
  importEvents(childId: string, records: EventRecord[]): Promise<ImportReport>;
  /** Vérifie et stocke un média reçu avec ses fichiers chiffrés. Faux s'il est illisible. */
  importMedia(record: MediaRecord, files: { original: Uint8Array; thumb?: Uint8Array }): Promise<boolean>;
  /**
   * Applique un profil reçu s'il est plus récent que le profil local.
   * 'applied' : appliqué ; 'local-newer' : le profil local est plus récent ; 'same' : identique.
   */
  importProfile(childId: string, sealedProfile: string): Promise<'applied' | 'local-newer' | 'same'>;
  /** Ajoute sur cet appareil un carnet reçu d'un autre membre. */
  adoptChild(input: {
    childId: string;
    carnetKey: Uint8Array;
    wrappedHealthKey: string;
    wrappedMemoriesKey: string;
    sealedProfile: string;
  }): Promise<void>;

  /** État de synchro propre à cet appareil (JSON), chiffré dans la base locale. */
  readSyncState(childId: string): Promise<string | null>;
  writeSyncState(childId: string, value: string | null): Promise<void>;
}
