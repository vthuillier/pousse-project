// Choix de stockage fait au premier lancement, en attendant que le premier enfant existe (la synchro se
// branche sur un carnet). En mémoire seulement : le mot de passe du serveur n'est jamais écrit avant d'être
// confié à l'état de synchro chiffré.
import { Injectable, signal } from '@angular/core';
import type { WebDavAccount } from '../sync/webdav';

export type StorageChoice = 'local' | 'drive' | 'server';

@Injectable({ providedIn: 'root' })
export class PendingStorage {
  readonly choice = signal<StorageChoice | null>(null);
  readonly server = signal<WebDavAccount | null>(null);
  clear(): void {
    this.choice.set(null);
    this.server.set(null);
  }
}
