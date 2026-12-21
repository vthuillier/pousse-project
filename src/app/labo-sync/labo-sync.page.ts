// Écran de test unique du prototype v0 : synchro chiffrée via Google Drive.
// Interface volontairement brute ; tout est journalisé pour rédiger docs/prototype-v0.md.
import { Component, ElementRef, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Preferences } from '@capacitor/preferences';
import QRCode from 'qrcode';
import { decryptEvent, encryptEvent, Envelope, generateBookKey, keyFromString, keyToString } from './v0-crypto';
import { DriveAuth } from './drive-auth';
import { DriveClient, DriveError, DriveFile, FOLDER_MIME } from './drive';
import { BookEvent, MeasurePayload, newId, newMeasureEvent } from './events';
import { scanQr } from './qr-scanner';

const BOOK_FOLDER = 'Carnet-test';
// v0 : clé stockée en clair dans les préférences de l'app. En v1 : protégée par Argon2id,
// le Keystore Android et le verrou biométrique.
const PREF_KEY = 'v0.bookKey';
const PREF_AUTHOR = 'v0.authorId';
const PREF_CHILD = 'v0.childId';
const PREF_FOLDER = 'v0.folderId';

/** Contenu du QR code. Le dossier est indiqué pour tester l'accès direct par identifiant. */
interface QrPayload {
  pousse: 0;
  k: string;
  child: string;
  folder?: string;
}

@Component({
  selector: 'app-labo-sync',
  imports: [FormsModule],
  templateUrl: './labo-sync.page.html',
  styleUrl: './labo-sync.page.css',
})
export class LaboSyncPage {
  readonly log = signal<string[]>([]);
  readonly busy = signal(false);
  readonly token = signal<string | null>(null);
  readonly scopes = signal<string[]>([]);
  readonly hasKey = signal(false);
  readonly folderId = signal<string | null>(null);
  readonly qrDataUrl = signal<string | null>(null);
  readonly scanning = signal(false);
  readonly decrypted = signal<BookEvent[]>([]);
  readonly pickedIds = signal<string[]>([]);

  measureKind: MeasurePayload['kind'] = 'weight';
  measureValue: number | null = null;
  shareEmail = '';
  pastedQr = '';

  private key: Uint8Array | null = null;
  private authorId = '';
  private childId = '';
  private scanAbort?: AbortController;
  private readonly video = viewChild<ElementRef<HTMLVideoElement>>('video');
  private readonly drive = new DriveClient(() => {
    const t = this.token();
    if (!t) throw new Error('Pas de jeton Google : se connecter d’abord');
    return t;
  });

  constructor() {
    void this.restore();
  }

  private say(msg: string): void {
    const t = new Date().toISOString().slice(11, 19);
    this.log.update((l) => [`${t} ${msg}`, ...l]);
  }

  private async step(label: string, fn: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.say(`▶ ${label}`);
    try {
      await fn();
    } catch (e) {
      const msg = e instanceof DriveError ? `${e.operation} HTTP ${e.status} : ${e.body}` : String(e);
      this.say(`✖ ${label} : ${msg}`);
    } finally {
      this.busy.set(false);
    }
  }

  private async restore(): Promise<void> {
    const get = async (k: string) => (await Preferences.get({ key: k })).value;
    this.authorId = (await get(PREF_AUTHOR)) ?? newId();
    await Preferences.set({ key: PREF_AUTHOR, value: this.authorId });
    this.childId = (await get(PREF_CHILD)) ?? '';
    const k = await get(PREF_KEY);
    if (k) {
      this.key = await keyFromString(k);
      this.hasKey.set(true);
    }
    this.folderId.set(await get(PREF_FOLDER));
    this.say(`Prêt. Auteur ${this.authorId.slice(0, 8)}…, clé ${k ? 'présente' : 'absente'}`);
  }

  // --- Connexion Google ---------------------------------------------------

  signIn(selectAccount: boolean): Promise<void> {
    return this.step('Connexion Google (drive.file)', async () => {
      const r = await DriveAuth.authorize({ selectAccount });
      this.token.set(r.accessToken);
      this.scopes.set(r.grantedScopes);
      this.say(`Jeton ${r.accessToken ? 'obtenu' : 'ABSENT'} ; scopes : ${r.grantedScopes.join(' ')}`);
    });
  }

  // --- Appareil A ---------------------------------------------------------

  newKey(): Promise<void> {
    return this.step('Génération de la clé du carnet', async () => {
      this.key = await generateBookKey();
      this.childId = newId();
      await Preferences.set({ key: PREF_KEY, value: await keyToString(this.key) });
      await Preferences.set({ key: PREF_CHILD, value: this.childId });
      this.hasKey.set(true);
      this.qrDataUrl.set(null);
      this.say('Clé de 256 bits générée (libsodium) et stockée localement');
    });
  }

  writeMeasure(): Promise<void> {
    return this.step('Écriture d’un événement « mesure » chiffré', async () => {
      if (!this.key) throw new Error('Pas de clé');
      if (this.measureValue == null || !(this.measureValue > 0)) throw new Error('Saisir une valeur de mesure');
      const unit = this.measureKind === 'weight' ? 'kg' : 'cm';
      const book = await this.drive.ensureFolder(BOOK_FOLDER);
      const events = await this.drive.ensureFolder('events', book.id);
      this.folderId.set(book.id);
      await Preferences.set({ key: PREF_FOLDER, value: book.id });
      this.say(`Dossier ${BOOK_FOLDER} : ${book.id} ; events/ : ${events.id}`);

      const existing = await this.drive.list(book.id);
      if (!existing.some((f) => f.name === 'manifest.enc')) {
        const manifest = await encryptEvent(this.key, 'manifest', { format: 1, bookId: book.id, childId: this.childId });
        await this.drive.writeText(book.id, 'manifest.enc', JSON.stringify(manifest), 'application/octet-stream');
        this.say('manifest.enc écrit');
      }

      const ev = newMeasureEvent(this.childId, this.authorId, { kind: this.measureKind, value: this.measureValue, unit });
      const env = await encryptEvent(this.key, ev.id, ev);
      const f = await this.drive.writeText(events.id, `${ev.id}.enc`, JSON.stringify(env), 'application/octet-stream');
      this.say(`✔ Événement ${ev.id} écrit (${f.size ?? '?'} octets) dans events/`);
    });
  }

  share(): Promise<void> {
    return this.step(`Partage du dossier avec ${this.shareEmail}`, async () => {
      const id = this.folderId();
      if (!id) throw new Error('Pas de dossier : écrire un événement d’abord');
      await this.drive.shareWith(id, this.shareEmail.trim());
      this.say('✔ Dossier partagé en écriture');
    });
  }

  showQr(): Promise<void> {
    return this.step('QR code de la clé', async () => {
      if (!this.key) throw new Error('Pas de clé');
      const payload: QrPayload = {
        pousse: 0,
        k: await keyToString(this.key),
        child: this.childId,
        folder: this.folderId() ?? undefined,
      };
      this.qrDataUrl.set(await QRCode.toDataURL(JSON.stringify(payload), { errorCorrectionLevel: 'M', width: 320 }));
    });
  }

  // --- Appareil B ---------------------------------------------------------

  async scan(): Promise<void> {
    this.scanning.set(true);
    this.scanAbort = new AbortController();
    // Laisse le temps à la balise <video> d'apparaître.
    await new Promise((r) => setTimeout(r));
    await this.step('Scan du QR code', async () => {
      const video = this.video()?.nativeElement;
      if (!video) throw new Error('Vidéo indisponible');
      try {
        await this.importQr(await scanQr(video, this.scanAbort!.signal));
      } finally {
        this.scanning.set(false);
      }
    });
  }

  stopScan(): void {
    this.scanAbort?.abort();
  }

  importPasted(): Promise<void> {
    return this.step('Import du contenu du QR collé', () => this.importQr(this.pastedQr));
  }

  private async importQr(text: string): Promise<void> {
    const p = JSON.parse(text) as QrPayload;
    if (p.pousse !== 0 || !p.k) throw new Error('QR code non reconnu');
    this.key = await keyFromString(p.k);
    this.childId = p.child;
    await Preferences.set({ key: PREF_KEY, value: p.k });
    await Preferences.set({ key: PREF_CHILD, value: p.child });
    this.hasKey.set(true);
    if (p.folder) {
      this.folderId.set(p.folder);
      await Preferences.set({ key: PREF_FOLDER, value: p.folder });
    }
    this.say(`✔ Clé importée ; dossier indiqué par le QR : ${p.folder ?? 'aucun'}`);
  }

  pick(folders: boolean): Promise<void> {
    return this.step(folders ? 'Sélecteur Google : dossier' : 'Sélecteur Google : fichiers', async () => {
      const r = await DriveAuth.pick({ allowFolders: folders, multiple: !folders });
      if (r.accessToken) this.token.set(r.accessToken);
      this.scopes.set(r.grantedScopes);
      this.pickedIds.set(r.pickedFileIds);
      this.say(`Choisis : ${r.pickedFileIds.join(', ') || 'aucun'} ; brut : ${r.rawTokenResponseParams}`);
      if (folders && r.pickedFileIds[0]) {
        this.folderId.set(r.pickedFileIds[0]);
        await Preferences.set({ key: PREF_FOLDER, value: r.pickedFileIds[0] });
      }
    });
  }

  readAll(): Promise<void> {
    return this.step('Lecture et déchiffrement', async () => {
      if (!this.key) throw new Error('Pas de clé');
      const found = new Map<string, BookEvent>();

      // 1. Via le dossier (créé ici, ou désigné par le sélecteur, ou indiqué par le QR).
      const folder = this.folderId();
      if (folder) {
        try {
          const meta = await this.drive.get(folder);
          this.say(`Dossier visible : ${meta.name}`);
          const children = await this.drive.list(folder);
          this.say(`Enfants visibles du dossier : ${children.map((c) => c.name).join(', ') || 'aucun'}`);
          const events = children.find((c) => c.name === 'events' && c.mimeType === FOLDER_MIME);
          if (events) {
            const files = await this.drive.list(events.id);
            this.say(`events/ : ${files.length} fichier(s) visible(s)`);
            for (const f of files) await this.readOne(f, found);
          }
        } catch (e) {
          this.say(`Accès par le dossier impossible : ${e instanceof DriveError ? `HTTP ${e.status}` : e}`);
        }
      }

      // 2. Fichiers désignés individuellement via le sélecteur.
      for (const id of this.pickedIds()) {
        if (id === folder) continue;
        try {
          await this.readOne(await this.drive.get(id), found);
        } catch (e) {
          this.say(`Fichier ${id} illisible : ${e instanceof DriveError ? `HTTP ${e.status}` : e}`);
        }
      }

      // 3. Tout ce que drive.file laisse voir à l'app, quel que soit le dossier.
      const visible = await this.drive.search(`name contains '.enc' and trashed = false`);
      this.say(`Recherche globale : ${visible.length} fichier(s) .enc visible(s)`);
      for (const f of visible) if (f.name !== 'manifest.enc') await this.readOne(f, found);

      const list = [...found.values()].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
      this.decrypted.set(list);
      this.say(`✔ ${list.length} événement(s) déchiffré(s)`);
    });
  }

  private async readOne(f: DriveFile, found: Map<string, BookEvent>): Promise<void> {
    if (!this.key || f.mimeType === FOLDER_MIME || found.has(f.id)) return;
    try {
      const env = JSON.parse(await this.drive.readText(f.id)) as Envelope;
      const ev = await decryptEvent<BookEvent>(this.key, env);
      found.set(f.id, ev);
      this.say(`Déchiffré ${f.name} (auteur ${ev.authorId.slice(0, 8)}…)`);
    } catch (e) {
      this.say(`✖ ${f.name} : ${e instanceof DriveError ? `HTTP ${e.status}` : e}`);
    }
  }

  quota(): Promise<void> {
    return this.step('Quota Drive', async () => {
      const q = await this.drive.quota();
      const mo = (v?: string) => (v ? `${Math.round(Number(v) / 1e6)} Mo` : 'illimité');
      this.say(`Utilisé ${mo(q.usage)} sur ${mo(q.limit)}`);
    });
  }

  async copyLog(): Promise<void> {
    await navigator.clipboard.writeText([...this.log()].reverse().join('\n'));
    this.say('Journal copié');
  }
}
