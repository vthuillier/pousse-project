import { ApplicationConfig, provideAppInitializer, inject, provideBrowserGlobalErrorListeners, LOCALE_ID } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localeFr from '@angular/common/locales/fr';
import { Router, provideRouter, withComponentInputBinding, withViewTransitions } from '@angular/router';
import { Motion } from './shared/motion';
import { SyncService } from './sync/sync.service';
import { routes } from './app.routes';
import { CarnetService, VaultService } from './core/services';
import { SecureVaultService } from './core/vault.service';
import { SecureCarnetService } from './core/secure-carnet.service';
import { PousseExportService } from './features/export.service';
import { HttpReferentielsService } from './referentiels/referentiels.service';
import { ExportService, PdfService, ReferentielsService, RemindersService, UpcomingService } from './features/contracts';
import { PdfServiceImpl } from './features/pdf.service';
import { RemindersServiceImpl } from './features/reminders.service';
import { UpcomingServiceImpl } from './features/upcoming.service';

registerLocaleData(localeFr);

// Fournisseurs des services (implémentations en mémoire : tests seulement, voir core/memory-services.ts).
export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      withComponentInputBinding(),
      // Transitions entre écrans : le sens (avant, retour, onglet, ouverture) est posé sur <html data-vt>,
      // les animations sont dans styles.css. La première navigation est couverte par l'écran d'ouverture.
      withViewTransitions({
        skipInitialTransition: true,
        onViewTransitionCreated: ({ transition, from, to }) => {
          const motion = inject(Motion);
          if (motion.reduced) return transition.skipTransition();
          const popstate = inject(Router).currentNavigation()?.trigger === 'popstate';
          motion.tag(motion.kindFor(from, to, popstate), transition.finished);
        },
      }),
    ),
    { provide: LOCALE_ID, useValue: 'fr' },
    // Cœur : coffre et carnet chiffrés
    SecureVaultService,
    SecureCarnetService,
    { provide: VaultService, useExisting: SecureVaultService },
    { provide: CarnetService, useExisting: SecureCarnetService },
    // Le carnet doit être instancié (il s'inscrit auprès du coffre) avant la lecture de l'état du coffre.
    provideAppInitializer(() => {
      inject(SecureCarnetService);
      return inject(SecureVaultService).init();
    }),
    { provide: ExportService, useClass: PousseExportService },
    // Référentiels, échéances, rappels, PDF
    { provide: ReferentielsService, useClass: HttpReferentielsService },
    { provide: UpcomingService, useClass: UpcomingServiceImpl },
    { provide: RemindersService, useClass: RemindersServiceImpl },
    { provide: PdfService, useClass: PdfServiceImpl },
    // Instancie les rappels pour qu'ils se replanifient à chaque changement du carnet,
    // et la synchro pour qu'elle démarre au déverrouillage.
    provideAppInitializer(() => {
      inject(RemindersService);
      inject(SyncService);
    }),
  ],
};
