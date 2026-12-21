// Coffre de l'appareil : une clé aléatoire de 256 bits protège tout ce qui est stocké localement.
//
// Cette clé n'est jamais écrite en clair. Elle existe sous deux enveloppes :
//   - clé de secours : 6 mots -> Argon2id -> XChaCha20-Poly1305 (Preferences, données chiffrées seulement) ;
//   - biométrie : Keystore Android via @capgo/capacitor-native-biometric (setCredentials).
// En mémoire, elle n'existe que déverrouillée ; `lock()` l'efface.
import { Injectable, signal } from '@angular/core';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { AccessControl, NativeBiometric } from '@capgo/capacitor-native-biometric';
import { randomKey, toBase64, fromBase64, wipe } from './crypto';
import { generateRecoveryWords, RecoveryEnvelope, unwrapWithRecovery, wrapWithRecovery } from './recovery';
import { VaultService, VaultState } from './services';

const KEY_RECOVERY = 'pousse.vault.recovery';
const KEY_BIOMETRIC = 'pousse.vault.biometric';
const BIO_SERVER = 'org.pousse.app.vault';
/** Verrouillage automatique après ce délai passé en arrière-plan. */
export const AUTO_LOCK_MS = 5 * 60 * 1000;

/** Code d'erreur du plugin : aucun secret protégé (supprimé ou invalidé par un changement de biométrie). */
const BIO_NO_PROTECTED = 21;

/** Vrai si le temps passé en arrière-plan impose de verrouiller. Pure, testée. */
export function shouldAutoLock(backgroundedAt: number | null, now: number, limitMs = AUTO_LOCK_MS): boolean {
  return backgroundedAt !== null && now - backgroundedAt >= limitMs;
}

/** Ce que le carnet fait à l'ouverture / fermeture du coffre. Le coffre n'est « déverrouillé » qu'une fois `open` terminé. */
export interface VaultSession {
  open(vaultKey: Uint8Array, fresh: boolean): Promise<void>;
  close(): Promise<void>;
  /** Efface les données locales (base, médias). */
  wipe(): Promise<void>;
}

type BiometricMode = 'secure' | 'gated';

@Injectable()
export class SecureVaultService extends VaultService {
  readonly state = signal<VaultState>('loading');
  readonly biometricEnabled = signal(false);
  /** Vrai si l'appareil propose une biométrie utilisable (toujours faux sur le web). */
  readonly biometricAvailable = signal(false);

  private vaultKey: Uint8Array | null = null;
  private session: VaultSession | null = null;
  private backgroundedAt: number | null = null;
  private lockTimer: ReturnType<typeof setTimeout> | null = null;
  private initPromise: Promise<void> | null = null;

  /** À appeler une fois au démarrage (provideAppInitializer). */
  init(): Promise<void> {
    this.initPromise ??= this.doInit();
    return this.initPromise;
  }

  /** Le carnet s'inscrit ici pour ouvrir sa base avec la clé du coffre. */
  attachSession(session: VaultSession): void {
    this.session = session;
  }

  private async doInit(): Promise<void> {
    const rec = await Preferences.get({ key: KEY_RECOVERY });
    const bio = await Preferences.get({ key: KEY_BIOMETRIC });
    this.biometricEnabled.set(!!bio.value);
    this.state.set(rec.value ? 'locked' : 'new');
    this.biometricAvailable.set(await this.checkBiometricAvailable());
    this.watchAppState();
  }

  private async checkBiometricAvailable(): Promise<boolean> {
    if (!Capacitor.isNativePlatform()) return false;
    try {
      return (await NativeBiometric.isAvailable({ useFallback: true })).isAvailable;
    } catch {
      return false;
    }
  }

  private watchAppState(): void {
    void App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) {
        this.backgroundedAt = Date.now();
        // Minuterie de confort : certains systèmes la gèlent en arrière-plan, d'où le contrôle à la reprise.
        this.lockTimer ??= setTimeout(() => this.lock(), AUTO_LOCK_MS);
      } else {
        if (this.lockTimer) clearTimeout(this.lockTimer);
        this.lockTimer = null;
        if (shouldAutoLock(this.backgroundedAt, Date.now())) this.lock();
        this.backgroundedAt = null;
      }
    }).catch(() => undefined);
  }

  async create(): Promise<string[]> {
    await this.init();
    if (this.state() === 'unlocked' || this.state() === 'locked') throw new Error('Un coffre existe déjà sur cet appareil');
    const key = await randomKey();
    try {
      const words = await generateRecoveryWords();
      const env = await wrapWithRecovery(key, words);
      await this.openSession(key, true);
      await Preferences.set({ key: KEY_RECOVERY, value: JSON.stringify(env) });
      this.vaultKey = key;
      this.state.set('unlocked');
      return words;
    } catch (e) {
      wipe(key);
      this.vaultKey = null;
      throw e;
    }
  }

  async unlockWithRecoveryWords(words: string[]): Promise<void> {
    await this.init();
    const rec = await Preferences.get({ key: KEY_RECOVERY });
    if (!rec.value) throw new Error('Aucun coffre sur cet appareil');
    const key = await unwrapWithRecovery(JSON.parse(rec.value) as RecoveryEnvelope, words);
    await this.finishUnlock(key);
  }

  async unlockWithBiometric(): Promise<void> {
    await this.init();
    const mode = (await Preferences.get({ key: KEY_BIOMETRIC })).value as BiometricMode | null;
    if (!mode) throw new Error('Le déverrouillage biométrique n’est pas activé');
    let password: string;
    try {
      if (mode === 'secure') {
        password = (
          await NativeBiometric.getSecureCredentials({
            server: BIO_SERVER,
            title: 'Déverrouiller Pousse',
            negativeButtonText: 'Annuler',
          })
        ).password;
      } else {
        await NativeBiometric.verifyIdentity({
          reason: 'Déverrouiller Pousse',
          title: 'Déverrouiller Pousse',
          negativeButtonText: 'Annuler',
          useFallback: true,
        });
        password = (await NativeBiometric.getCredentials({ server: BIO_SERVER })).password;
      }
    } catch (e) {
      if ((e as { code?: number | string }).code == BIO_NO_PROTECTED) {
        // Biométrie modifiée ou secret supprimé par le système : il faut repasser par la clé de secours.
        await this.disableBiometric();
        throw new Error('La biométrie a changé : utilisez la clé de secours, puis réactivez-la.');
      }
      throw new Error('Authentification biométrique refusée ou annulée');
    }
    await this.finishUnlock(await fromBase64(password));
  }

  private async finishUnlock(key: Uint8Array): Promise<void> {
    try {
      await this.openSession(key, false);
    } catch (e) {
      wipe(key);
      throw e;
    }
    this.vaultKey = key;
    this.state.set('unlocked');
  }

  private async openSession(key: Uint8Array, fresh: boolean): Promise<void> {
    if (!this.session) throw new Error('Carnet non initialisé');
    await this.session.open(key, fresh);
  }

  async enableBiometric(): Promise<void> {
    if (!this.vaultKey) throw new Error('Déverrouillez d’abord le coffre');
    if (!Capacitor.isNativePlatform()) throw new Error('Biométrie indisponible sur le web');
    const avail = await NativeBiometric.isAvailable({ useFallback: true });
    if (!avail.isAvailable) throw new Error('Aucune biométrie ni code d’appareil configuré sur ce téléphone');
    const password = await toBase64(this.vaultKey);
    let mode: BiometricMode = 'gated';
    // Voie forte si l'appareil a une biométrie « forte » : le Keystore lie la clé à l'empreinte/au visage.
    if (avail.strongBiometryIsAvailable) {
      try {
        await NativeBiometric.setCredentials({
          username: 'vault',
          password,
          server: BIO_SERVER,
          accessControl: AccessControl.BIOMETRY_ANY,
          title: 'Activer le déverrouillage biométrique',
          negativeButtonText: 'Annuler',
        });
        mode = 'secure';
      } catch {
        mode = 'gated';
      }
    }
    if (mode === 'gated') {
      // Repli : clé dans le Keystore, protégée par une vérification d'identité avant lecture.
      await NativeBiometric.verifyIdentity({ reason: 'Activer le déverrouillage biométrique', useFallback: true });
      await NativeBiometric.setCredentials({ username: 'vault', password, server: BIO_SERVER });
    }
    await Preferences.set({ key: KEY_BIOMETRIC, value: mode });
    this.biometricEnabled.set(true);
  }

  async disableBiometric(): Promise<void> {
    await NativeBiometric.deleteCredentials({ server: BIO_SERVER }).catch(() => undefined);
    await Preferences.remove({ key: KEY_BIOMETRIC });
    this.biometricEnabled.set(false);
  }

  lock(): void {
    if (this.state() !== 'unlocked') return;
    wipe(this.vaultKey);
    this.vaultKey = null;
    this.state.set('locked'); // les écrans repassent aussitôt par le verrou
    void this.session?.close();
  }

  async wipeThisDevice(): Promise<void> {
    wipe(this.vaultKey);
    this.vaultKey = null;
    await this.session?.wipe().catch(() => undefined);
    await this.disableBiometric();
    await Preferences.remove({ key: KEY_RECOVERY });
    this.state.set('new');
  }
}
