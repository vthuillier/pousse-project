// Retour à l'écran précédent, avec repli si l'écran a été ouvert directement.
// API : inject(NavBack).back('/accueil')
import { Location } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { NavigationEnd, NavigationStart, Router, RoutesRecognized } from '@angular/router';
import { Motion } from './motion';

/**
 * Tient une pile des écrans visités dans l'application. `location.back()` n'est utilisé que si
 * l'écran précédent appartient à cette pile : sinon on sortirait du document (rechargement complet,
 * donc carnet reverrouillé). Instancié au démarrage par le composant racine.
 */
@Injectable({ providedIn: 'root' })
export class NavBack {
  private readonly location = inject(Location);
  private readonly router = inject(Router);
  private readonly motion = inject(Motion);
  private readonly stack: string[] = [];
  private popstate = false;
  private replace = false;

  constructor() {
    this.router.events.subscribe((e) => {
      if (e instanceof NavigationStart) this.popstate = e.navigationTrigger === 'popstate';
      // Les options de navigation ne sont lisibles que pendant la navigation.
      if (e instanceof RoutesRecognized) this.replace = this.router.currentNavigation()?.extras.replaceUrl ?? false;
      if (!(e instanceof NavigationEnd)) return;
      const replace = this.replace;
      if (this.popstate) {
        this.stack.pop();
        if (this.stack[this.stack.length - 1] !== e.urlAfterRedirects) this.stack.push(e.urlAfterRedirects);
      } else if (replace && this.stack.length) this.stack[this.stack.length - 1] = e.urlAfterRedirects;
      else this.stack.push(e.urlAfterRedirects);
    });
  }

  back(fallback = '/accueil'): void {
    this.motion.markBack();
    if (this.stack.length > 1) this.location.back();
    else void this.router.navigateByUrl(fallback, { replaceUrl: true });
  }
}
