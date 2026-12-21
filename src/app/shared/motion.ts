// Mouvements de l'app : écran d'ouverture, sens des transitions entre écrans, transitions manuelles.
// Les animations elles-mêmes sont en CSS (src/styles.css, section « Mouvement », et src/index.html pour l'ouverture).
import { Injectable } from '@angular/core';
import type { ActivatedRouteSnapshot } from '@angular/router';

/** Nom de la transition, lu par le CSS via `html[data-vt]`. */
export type TransitionKind = 'forward' | 'back' | 'tab-next' | 'tab-prev' | 'reveal' | 'child' | 'swipe-next' | 'swipe-prev';

/** Ordre des onglets, pour faire glisser l'écran du bon côté. */
const TABS = ['accueil', 'croissance', 'sante', 'souvenirs'];
/** Écrans après lesquels on « ouvre » le carnet (zoom doux plutôt que glissement). */
const REVEAL_FROM = new Set(['deverrouiller', 'creer/profil', 'rejoindre', 'choisir', 'naissance']);
/** Durée minimale de l'écran d'ouverture, pour que la pousse ait le temps de sortir. */
const SPLASH_MIN_MS = 1900;
const SPLASH_OUT_MS = 520;

type DocWithVT = Document & {
  startViewTransition?: (update: () => void | Promise<void>) => { finished: Promise<void>; skipTransition(): void };
};

@Injectable({ providedIn: 'root' })
export class Motion {
  readonly reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private backHint = false;
  private token = 0;
  private splashGone!: () => void;
  /** Résolu quand l'écran d'ouverture a disparu (ou immédiatement s'il n'y en a pas). */
  readonly afterSplash = new Promise<void>((resolve) => (this.splashGone = resolve));

  /** À appeler juste avant un retour programmatique (NavBack) pour que l'écran glisse vers la droite. */
  markBack(): void {
    this.backHint = true;
  }

  /** Choisit l'animation d'une navigation du routeur. */
  kindFor(from: ActivatedRouteSnapshot, to: ActivatedRouteSnapshot, popstate: boolean): TransitionKind {
    const back = popstate || this.backHint;
    this.backHint = false;
    const a = leaf(from);
    const b = leaf(to);
    if (REVEAL_FROM.has(a.routeConfig?.path ?? '') && !back) return 'reveal';
    const ta = TABS.indexOf(a.data['nav'] ?? '');
    const tb = TABS.indexOf(b.data['nav'] ?? '');
    if (ta >= 0 && tb >= 0 && a.routeConfig?.path !== 'fil' && b.routeConfig?.path !== 'fil' && ta !== tb) {
      return tb > ta ? 'tab-next' : 'tab-prev';
    }
    return back ? 'back' : 'forward';
  }

  /** Pose le type de transition sur <html> le temps de l'animation. */
  tag(kind: TransitionKind, finished: Promise<unknown>): void {
    const id = ++this.token;
    document.documentElement.dataset['vt'] = kind;
    const clear = () => {
      if (id === this.token) delete document.documentElement.dataset['vt'];
    };
    finished.then(clear, clear);
  }

  /**
   * Transition manuelle (hors routeur) : `update` modifie l'écran, le navigateur anime entre l'avant et l'après.
   * Sans prise en charge ou en mouvement réduit, `update` s'exécute simplement.
   */
  async swap(kind: TransitionKind, update: () => void | Promise<void>): Promise<void> {
    const doc = document as DocWithVT;
    if (!doc.startViewTransition || this.reduced) return void (await update());
    const t = doc.startViewTransition(update);
    this.tag(kind, t.finished);
    await t.finished.catch(() => undefined);
  }

  /** Fait disparaître l'écran d'ouverture (src/index.html) une fois l'app prête. */
  dismissSplash(): void {
    const el = document.getElementById('splash');
    const root = document.documentElement;
    if (!el) {
      root.classList.remove('booting');
      return this.splashGone();
    }
    const started = Number(el.dataset['t'] ?? 0);
    const wait = this.reduced ? 0 : Math.max(0, SPLASH_MIN_MS - (performance.now() - started));
    setTimeout(() => {
      el.classList.add('out');
      // Le contenu commence à monter pendant que l'écran d'ouverture s'efface.
      setTimeout(() => root.classList.remove('booting'), this.reduced ? 0 : 140);
      setTimeout(
        () => {
          el.remove();
          this.splashGone();
        },
        this.reduced ? 120 : SPLASH_OUT_MS,
      );
    }, wait);
  }
}

function leaf(s: ActivatedRouteSnapshot): ActivatedRouteSnapshot {
  while (s.firstChild) s = s.firstChild;
  return s;
}
