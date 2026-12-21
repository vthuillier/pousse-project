// Synchro des carnets : connexion au stockage, invitation, rejoindre un carnet, cycles automatiques.
// Déclenchée au déverrouillage, après chaque saisie (avec un court délai), au retour dans l'app et au
// retour du réseau. Une erreur est toujours visible : une synchro qui échoue en silence ferait croire
// aux parents qu'ils sont sauvegardés.
import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { SecureCarnetService } from '../core/secure-carnet.service';
import { VaultService } from '../core/services';
import { DriveAuth } from './drive-auth';
import { DriveClient, DriveError, DriveStorage, MissingFolderError } from './drive';
import type { StorageQuota } from './storage';
import { joinCarnet, publishCarnet, syncCarnet, SyncCursor, SyncReport } from './sync-engine';
import { decodeInvitation, encodeInvitation, folderName } from './sync-format';

/** Seuil de l'alerte « stockage presque plein ». */
export const NEARLY_FULL = 0.9;
/** Délai entre une saisie et l'envoi (regroupe les saisies rapprochées). */
const DEBOUNCE_MS = 4000;
/** Un jeton Google vaut une heure ; on le redemande un peu avant. */
const TOKEN_TTL_MS = 45 * 60 * 1000;

const TEXTES = {
  horsLigne: 'Pas de connexion internet. Les saisies restent sur ce téléphone et partiront plus tard.',
  reconnecter: 'La connexion à Google Drive est à renouveler.',
  plein: 'Le stockage Google Drive est plein : rien ne part plus. Libérez de la place.',
  dossierPerdu: 'Le dossier du carnet n’est plus accessible (supprimé ou plus partagé). Synchronisation arrêtée ; vos données restent sur ce téléphone.',
  echec: 'La synchronisation a échoué. Nouvel essai au prochain changement.',
  indisponible: 'La synchronisation est disponible sur Android.',
  dejaLa: 'Ce carnet est déjà sur ce téléphone.',
  dossierInvisible: 'Une partie du dossier partagé est invisible depuis ce compte Google. La synchronisation ne peut pas continuer.',
  mauvaisDossier: (nom: string) => `Impossible de lire le dossier. Dans le sélecteur Google, choisissez le dossier « ${nom} ».`,
};

export interface SyncConfig {
  v: 1;
  provider: 'gdrive';
  folderId: string;
  /** owner : ce téléphone a créé le dossier ; member : il l'a rejoint. */
  role: 'owner' | 'member';
  account: string | null;
  linkedAt: string;
  cursor: SyncCursor;
  lastSyncAt?: string;
  quota?: StorageQuota | null;
}

export type SyncPhase = 'syncing' | 'ok' | 'offline' | 'needs-auth' | 'error' | 'stopped';

export interface ChildSync {
  config: SyncConfig;
  phase: SyncPhase;
  error: string | null;
  nearlyFull: boolean;
}

@Injectable({ providedIn: 'root' })
export class SyncService {
  private readonly carnet = inject(SecureCarnetService);
  private readonly vault = inject(VaultService);

  /** La connexion Google passe par un plugin natif Android. */
  readonly available = Capacitor.getPlatform() === 'android';
  private readonly states = signal<Record<string, ChildSync>>({});
  readonly all = this.states.asReadonly();
  /** État de l'enfant affiché ; null si son carnet n'est pas synchronisé. */
  readonly current = computed(() => {
    const c = this.carnet.currentChild();
    return c ? (this.states()[c.id] ?? null) : null;
  });

  private token: { value: string; at: number } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly running = new Map<string, Promise<void>>();
  private readonly again = new Set<string>();

  constructor() {
    effect(() => {
      const unlocked = this.vault.state() === 'unlocked';
      untracked(() => (unlocked ? void this.loadAndSync() : this.reset()));
    });
    let first = true;
    effect(() => {
      this.carnet.localChanges();
      if (first) return void (first = false);
      this.schedule(DEBOUNCE_MS);
    });
    if (typeof window !== 'undefined') window.addEventListener('online', () => this.schedule(0));
    if (Capacitor.isNativePlatform()) void App.addListener('resume', () => this.schedule(500));
  }

  // --- Actions de l'utilisateur ---------------------------------------------------

  /** Crée le dossier du carnet sur le Drive de ce parent et y envoie tout. */
  async connect(childId: string): Promise<void> {
    this.requireAvailable();
    const client = await this.client(true, true);
    const folder = await client.createFolder(folderName(childId));
    const storage = new DriveStorage(client, folder.id, true);
    await storage.createAll();
    const config: SyncConfig = {
      v: 1,
      provider: 'gdrive',
      folderId: folder.id,
      role: 'owner',
      account: await client.account().catch(() => null),
      linkedAt: new Date().toISOString(),
      cursor: {},
    };
    this.setState(childId, { config, phase: 'syncing', error: null, nearlyFull: false });
    await this.exclusive(childId, async () => {
      try {
        await this.saveReport(childId, config, await publishCarnet(storage, this.carnet, childId));
      } catch (e) {
        this.patch(childId, describeError(e));
        throw e;
      }
    });
  }

  /** Partage le dossier avec le compte Google de l'autre parent. */
  async share(childId: string, email: string): Promise<void> {
    const s = this.states()[childId];
    if (!s) throw new Error('Carnet non synchronisé');
    const client = await this.client(true);
    await client.shareWith(s.config.folderId, email.trim());
  }

  /** Code d'invitation (QR) : contient la clé du carnet, à ne montrer qu'en face à face. */
  async invitation(childId: string): Promise<string> {
    const s = this.states()[childId];
    if (!s) throw new Error('Carnet non synchronisé');
    const carnetKey = this.carnet.carnetKey(childId);
    try {
      return await encodeInvitation({ provider: 'gdrive', childId, folder: s.config.folderId, carnetKey });
    } finally {
      carnetKey.fill(0);
    }
  }

  /** Nom du dossier à choisir dans le sélecteur Google, d'après une invitation. */
  async folderNameOf(code: string): Promise<string> {
    return folderName((await decodeInvitation(code)).childId);
  }

  /**
   * Rejoint un carnet partagé : connexion Google, désignation du dossier dans le sélecteur
   * (obligatoire avec drive.file), puis reconstruction du carnet sur ce téléphone. Renvoie l'id de l'enfant.
   */
  async join(code: string): Promise<string> {
    this.requireAvailable();
    const invite = await decodeInvitation(code);
    if (this.carnet.hasChild(invite.childId)) throw new Error(TEXTES.dejaLa);
    await this.client(true, true);
    const picked = await DriveAuth.pick({ allowFolders: true });
    if (picked.accessToken) this.token = { value: picked.accessToken, at: Date.now() };
    const client = await this.client(false);
    const storage = new DriveStorage(client, invite.folder, false);
    let report: SyncReport;
    try {
      report = await this.exclusive(invite.childId, () => joinCarnet(storage, this.carnet, invite.childId, invite.carnetKey));
    } catch (e) {
      if (e instanceof MissingFolderError || (e instanceof DriveError && (e.status === 404 || e.status === 403))) {
        throw new Error(TEXTES.mauvaisDossier(folderName(invite.childId)));
      }
      throw e;
    } finally {
      invite.carnetKey.fill(0);
    }
    const config: SyncConfig = {
      v: 1,
      provider: 'gdrive',
      folderId: invite.folder,
      role: 'member',
      account: await client.account().catch(() => null),
      linkedAt: new Date().toISOString(),
      cursor: {},
    };
    await this.saveReport(invite.childId, config, report);
    this.carnet.selectChild(invite.childId);
    return invite.childId;
  }

  /** Synchronise maintenant (bouton) : peut rouvrir la connexion Google si elle a expiré. */
  async syncNow(childId: string): Promise<void> {
    await this.run(childId, true);
  }

  /** Arrête la synchro sur CE téléphone. Rien n'est effacé, ni ici ni dans le stockage. */
  async stop(childId: string): Promise<void> {
    await this.carnet.writeSyncState(childId, null);
    this.states.update((all) => {
      const next = { ...all };
      delete next[childId];
      return next;
    });
  }

  // --- Cycles -----------------------------------------------------------------------

  private async loadAndSync(): Promise<void> {
    const next: Record<string, ChildSync> = {};
    for (const c of this.carnet.children()) {
      const raw = await this.carnet.readSyncState(c.id).catch(() => null);
      if (!raw) continue;
      const config = JSON.parse(raw) as SyncConfig;
      next[c.id] = { config, phase: 'ok', error: null, nearlyFull: isNearlyFull(config.quota) };
    }
    this.states.set(next);
    this.schedule(0);
  }

  private reset(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.token = null;
    this.states.set({});
  }

  private schedule(delay: number): void {
    if (this.vault.state() !== 'unlocked' || !this.available) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      for (const id of Object.keys(this.states())) {
        if (this.states()[id].phase !== 'stopped') void this.run(id, false);
      }
    }, delay);
  }

  /** Un cycle à la fois par enfant ; une demande pendant un cycle relance un cycle à la fin. */
  private run(childId: string, interactive: boolean): Promise<void> {
    const current = this.running.get(childId);
    if (current) {
      this.again.add(childId);
      return current;
    }
    return this.exclusive(childId, () => this.cycle(childId, interactive));
  }

  /** Réserve l'enfant le temps de `fn` : aucun autre cycle ne tourne en même temps sur son dossier. */
  private async exclusive<T>(childId: string, fn: () => Promise<T>): Promise<T> {
    while (this.running.has(childId)) await this.running.get(childId)!.catch(() => undefined);
    const p = fn();
    const done = p.then(
      () => undefined,
      () => undefined,
    );
    this.running.set(childId, done);
    try {
      return await p;
    } finally {
      this.running.delete(childId);
      if (this.again.delete(childId)) void this.run(childId, false);
    }
  }

  private async cycle(childId: string, interactive: boolean): Promise<void> {
    const s = this.states()[childId];
    if (!s) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return this.patch(childId, { phase: 'offline', error: TEXTES.horsLigne });
    }
    this.patch(childId, { phase: 'syncing', error: null });
    const attempt = async () => {
      const client = await this.client(interactive);
      const config = this.states()[childId]?.config ?? s.config;
      const storage = new DriveStorage(client, config.folderId, config.role !== 'member');
      const report = await syncCarnet(storage, this.carnet, childId, config.cursor);
      await this.saveReport(childId, config, report);
    };
    try {
      try {
        await attempt();
      } catch (e) {
        // Jeton refusé (expiré plus tôt que prévu) : un nouvel essai avec un jeton neuf.
        if (!(e instanceof DriveError && e.status === 401)) throw e;
        this.token = null;
        await attempt();
      }
    } catch (e) {
      console.warn('Synchro en échec', e);
      this.patch(childId, describeError(e));
    }
  }

  private async saveReport(childId: string, config: SyncConfig, report: SyncReport): Promise<void> {
    const next: SyncConfig = { ...config, cursor: report.cursor, lastSyncAt: new Date().toISOString(), quota: report.quota };
    await this.carnet.writeSyncState(childId, JSON.stringify(next));
    this.setState(childId, { config: next, phase: 'ok', error: null, nearlyFull: isNearlyFull(report.quota) });
  }

  // --- Connexion Google ------------------------------------------------------------

  private async client(interactive: boolean, selectAccount = false): Promise<DriveClient> {
    if (selectAccount || !this.token || Date.now() - this.token.at > TOKEN_TTL_MS) {
      const r = await DriveAuth.authorize({ interactive, selectAccount });
      if (!r.accessToken) throw new Error('Connexion Google refusée');
      this.token = { value: r.accessToken, at: Date.now() };
    }
    return new DriveClient(async () => this.token!.value);
  }

  private requireAvailable(): void {
    if (!this.available) throw new Error(TEXTES.indisponible);
  }

  private setState(childId: string, s: ChildSync): void {
    this.states.update((all) => ({ ...all, [childId]: s }));
  }

  private patch(childId: string, p: Partial<ChildSync>): void {
    this.states.update((all) => (all[childId] ? { ...all, [childId]: { ...all[childId], ...p } } : all));
  }
}

function isNearlyFull(q: StorageQuota | null | undefined): boolean {
  return !!q && q.total !== null && q.total > 0 && q.used / q.total >= NEARLY_FULL;
}

function describeError(e: unknown): Partial<ChildSync> {
  const code = (e as { code?: string })?.code;
  if (code === 'NEEDS_CONSENT') return { phase: 'needs-auth', error: TEXTES.reconnecter };
  if (e instanceof MissingFolderError) return { phase: 'error', error: TEXTES.dossierInvisible };
  if (e instanceof DriveError) {
    if (e.full) return { phase: 'error', error: TEXTES.plein, nearlyFull: true };
    if (e.status === 401) return { phase: 'needs-auth', error: TEXTES.reconnecter };
    if (e.status === 404) return { phase: 'stopped', error: TEXTES.dossierPerdu };
  }
  return { phase: 'error', error: TEXTES.echec };
}
