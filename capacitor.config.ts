import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'org.pousse.app',
  appName: 'Pousse',
  webDir: 'dist/pousse/browser',
  plugins: {
    // Base locale chiffrée avec SQLCipher. Le secret est fourni par l'app (dérivé de la clé du coffre) via
    // setEncryptionSecret ; le plugin le garde dans EncryptedSharedPreferences (Keystore Android).
    CapacitorSQLite: {
      androidIsEncryption: true,
      iosIsEncryption: true,
    },
  },
};

export default config;
