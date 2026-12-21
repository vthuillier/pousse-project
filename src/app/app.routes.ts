import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { toObservable } from '@angular/core/rxjs-interop';
import { filter, map, take } from 'rxjs';
import { CarnetService, VaultService } from './core/services';

/** Attend que le coffre ait fini de charger, puis oriente selon son état. */
function vaultGuard(expect: 'unlocked' | 'new' | 'locked', needsChild = false): CanActivateFn {
  return (_route, routerState) => {
    const vault = inject(VaultService);
    const carnet = inject(CarnetService);
    const router = inject(Router);
    return toObservable(vault.state).pipe(
      filter((s) => s !== 'loading'),
      take(1),
      map((state) => {
        if (state === 'new') return expect === 'new' ? true : router.parseUrl('/bienvenue');
        if (state === 'locked') {
          if (expect === 'locked') return true;
          return router.createUrlTree(['/deverrouiller'], { queryParams: { retour: routerState.url } });
        }
        // Déverrouillé.
        if (expect !== 'unlocked') return router.parseUrl('/accueil');
        if (needsChild && carnet.children().length === 0) return router.parseUrl('/creer/profil');
        return true;
      }),
    );
  };
}

const unlocked = vaultGuard('unlocked', true);

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'accueil' },

  // Premier lancement
  { path: 'bienvenue', canActivate: [vaultGuard('new')], loadComponent: () => import('./pages/bienvenue/bienvenue.page').then((m) => m.BienvenuePage) },
  { path: 'stockage', canActivate: [vaultGuard('new')], loadComponent: () => import('./pages/stockage/stockage.page').then((m) => m.StockagePage) },
  { path: 'connexion', canActivate: [vaultGuard('new')], loadComponent: () => import('./pages/connexion/connexion.page').then((m) => m.ConnexionPage) },
  { path: 'creer/cle', loadComponent: () => import('./pages/cle-secours/cle-secours.page').then((m) => m.CleSecoursPage) },
  { path: 'creer/profil', canActivate: [vaultGuard('unlocked')], loadComponent: () => import('./pages/creer-profil/creer-profil.page').then((m) => m.CreerProfilPage) },
  { path: 'deverrouiller', canActivate: [vaultGuard('locked')], loadComponent: () => import('./pages/deverrouiller/deverrouiller.page').then((m) => m.DeverrouillerPage) },

  // App (barre de navigation visible)
  { path: 'accueil', canActivate: [unlocked], data: { nav: 'accueil' }, loadComponent: () => import('./pages/accueil/accueil.page').then((m) => m.AccueilPage) },
  { path: 'fil', canActivate: [unlocked], data: { nav: 'accueil' }, loadComponent: () => import('./pages/fil/fil.page').then((m) => m.FilPage) },
  { path: 'croissance', canActivate: [unlocked], data: { nav: 'croissance' }, loadComponent: () => import('./pages/croissance/croissance.page').then((m) => m.CroissancePage) },
  { path: 'sante', canActivate: [unlocked], data: { nav: 'sante' }, loadComponent: () => import('./pages/sante/sante.page').then((m) => m.SantePage) },
  { path: 'souvenirs', canActivate: [unlocked], data: { nav: 'souvenirs' }, loadComponent: () => import('./pages/souvenirs/souvenirs.page').then((m) => m.SouvenirsPage) },

  // Écrans secondaires (sans barre)
  { path: 'ajouter', canActivate: [unlocked], loadComponent: () => import('./pages/ajouter/ajouter.page').then((m) => m.AjouterPage) },
  { path: 'entree/:id', canActivate: [unlocked], loadComponent: () => import('./pages/entree/entree.page').then((m) => m.EntreePage) },
  { path: 'enfant', canActivate: [unlocked], loadComponent: () => import('./pages/enfant/enfant.page').then((m) => m.EnfantPage) },
  { path: 'reglages', canActivate: [unlocked], loadComponent: () => import('./pages/reglages/reglages.page').then((m) => m.ReglagesPage) },
  { path: 'synchro', canActivate: [unlocked], loadComponent: () => import('./pages/synchro/synchro.page').then((m) => m.SynchroPage) },
  // Accessible sans enfant : le second parent rejoint un carnet au lieu d'en créer un.
  { path: 'rejoindre', canActivate: [vaultGuard('unlocked')], loadComponent: () => import('./pages/rejoindre/rejoindre.page').then((m) => m.RejoindrePage) },
  { path: 'administration', canActivate: [unlocked], loadComponent: () => import('./pages/administration/administration.page').then((m) => m.AdministrationPage) },
  { path: 'rappels', canActivate: [unlocked], loadComponent: () => import('./pages/rappels/rappels.page').then((m) => m.RappelsPage) },
  { path: 'choisir', canActivate: [unlocked], loadComponent: () => import('./pages/choisir/choisir.page').then((m) => m.ChoisirPage) },
  { path: 'grossesse', canActivate: [unlocked], loadComponent: () => import('./pages/grossesse/grossesse.page').then((m) => m.GrossessePage) },
  { path: 'naissance', canActivate: [unlocked], loadComponent: () => import('./pages/naissance/naissance.page').then((m) => m.NaissancePage) },
  { path: 'urgence', canActivate: [unlocked], loadComponent: () => import('./pages/urgence/urgence.page').then((m) => m.UrgencePage) },

  { path: '**', redirectTo: 'accueil' },
];
