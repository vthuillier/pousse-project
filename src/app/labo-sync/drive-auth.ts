// Pont vers le plugin natif DriveAuth (android/app/src/main/java/org/pousse/app/DriveAuthPlugin.java).
import { registerPlugin } from '@capacitor/core';

export interface AuthResult {
  accessToken: string | null;
  grantedScopes: string[];
  pickedFileIds: string[];
  /** Paramètres bruts renvoyés par Google, gardés pour le compte rendu du prototype. */
  rawTokenResponseParams: string | null;
}

export interface DriveAuthPlugin {
  authorize(options?: { selectAccount?: boolean }): Promise<AuthResult>;
  pick(options: { allowFolders?: boolean; multiple?: boolean; mimeTypes?: string }): Promise<AuthResult>;
}

export const DriveAuth = registerPlugin<DriveAuthPlugin>('DriveAuth', {
  web: () => ({
    // Pas d'implémentation web dans le prototype : le test porte sur Android.
    authorize: () => Promise.reject(new Error('DriveAuth : disponible uniquement sur Android')),
    pick: () => Promise.reject(new Error('DriveAuth : disponible uniquement sur Android')),
  }),
});
