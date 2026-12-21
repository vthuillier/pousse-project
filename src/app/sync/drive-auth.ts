// Pont vers le plugin natif DriveAuth (connexion Google, scope drive.file, sélecteur natif) (android/app/src/main/java/org/pousse/app/DriveAuthPlugin.java).
import { registerPlugin } from '@capacitor/core';

export interface AuthResult {
  accessToken: string | null;
  grantedScopes: string[];
  pickedFileIds: string[];
  /** Paramètres bruts renvoyés par Google (diagnostic). */
  rawTokenResponseParams: string | null;
}

export interface DriveAuthPlugin {
  /** interactive: false pour la synchro automatique : échoue (code NEEDS_CONSENT) au lieu d'ouvrir une fenêtre. */
  authorize(options?: { selectAccount?: boolean; interactive?: boolean }): Promise<AuthResult>;
  pick(options: { allowFolders?: boolean; multiple?: boolean; mimeTypes?: string }): Promise<AuthResult>;
}

export const DriveAuth = registerPlugin<DriveAuthPlugin>('DriveAuth', {
  web: () => ({
    // Pas de connexion Google sur le web : la synchro est disponible sur Android.
    authorize: () => Promise.reject(new Error('DriveAuth : disponible uniquement sur Android')),
    pick: () => Promise.reject(new Error('DriveAuth : disponible uniquement sur Android')),
  }),
});
