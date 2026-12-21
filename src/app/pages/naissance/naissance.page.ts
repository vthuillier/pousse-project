// « Bébé est né ! » : le carnet de grossesse devient le carnet de l'enfant. Les souvenirs et les étapes
// du suivi restent dans son fil ; seuls la date de naissance, le sexe et le terme sont demandés.
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { ChildProfile } from '../../core/model';
import { CarnetService } from '../../core/services';
import { ChildAvatarComponent } from '../../shared/child-avatar';
import { ChildFormComponent, ChildFormResult } from '../../shared/child-form';
import { CompagnonComponent } from '../../shared/compagnon';
import { PageHeaderComponent } from '../../shared/page-header';

const TEXTES = {
  titre: 'Bébé est né !',
  intro: 'Félicitations ! Indiquez sa date de naissance : son carnet garde tout ce que vous avez noté pendant la grossesse.',
  valider: 'Ouvrir son carnet',
  erreur: 'Impossible d’enregistrer. Réessayez.',
  bienvenue: (prenom: string) => `Bienvenue, ${prenom} !`,
  texte: 'Le carnet commence pour de bon. Il grandira avec toi.',
  ouvrir: 'Ouvrir le carnet',
};

const CELEBRATION_MS = 3200;

@Component({
  selector: 'app-naissance-page',
  imports: [PageHeaderComponent, ChildFormComponent, ChildAvatarComponent, CompagnonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page no-nav rise">
      <app-page-header [title]="T.titre" backFallback="/accueil" />
      <app-compagnon pose="fete" [width]="150" />
      <p class="muted">{{ T.intro }}</p>
      @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }
      @if (child(); as c) {
        @for (k of [c.id]; track k) {
          <app-child-form [initial]="c" mode="born" [submitLabel]="T.valider" [busy]="busy()" (submitted)="save(c, $event)" />
        }
      }
    </main>

    @if (born(); as c) {
      <div class="celebrate" role="status" aria-live="polite">
        @for (i of sparks; track i) { <span class="spark" [style.--i]="i"></span> }
        <app-compagnon pose="fete" [width]="210" [enter]="false" class="art" />
        <app-child-avatar class="cel-avatar" [child]="c" [size]="96" />
        <h1>{{ T.bienvenue(c.firstName) }}</h1>
        <p class="muted">{{ T.texte }}</p>
        <button type="button" class="btn" (click)="open()">{{ T.ouvrir }}</button>
      </div>
    }
  `,
  styles: `
    app-compagnon { align-self: center; }
    .celebrate {
      position: fixed; inset: 0; z-index: 60;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--s-md);
      padding: calc(var(--safe-top) + var(--s-xl)) var(--s-xl) calc(var(--safe-bottom) + var(--s-xl));
      text-align: center; overflow: hidden;
      background: radial-gradient(110% 65% at 50% 38%, var(--memory-tint) 0%, var(--bg) 72%);
      animation: fade-in 360ms var(--ease-out) both;
    }
    .art { margin-bottom: -14px; animation: grow 900ms var(--ease-spring) 80ms backwards; }
    .cel-avatar { border: 4px solid var(--surface); box-shadow: 0 10px 30px rgb(232 74 138 / 22%); animation: pop 640ms var(--ease-spring) 420ms backwards; }
    .celebrate h1 { font-size: var(--fs-display); margin-top: var(--s-sm); animation: rise 640ms var(--ease-out) 560ms backwards; }
    .celebrate p { max-width: 280px; font-size: 16px; animation: rise 640ms var(--ease-out) 660ms backwards; }
    .celebrate .btn { margin-top: var(--s-lg); min-width: 220px; animation: rise 640ms var(--ease-out) 780ms backwards; }
    /* Confettis : couleurs et trajectoires dérivées de l'indice. */
    .spark {
      position: absolute; top: -12px; left: calc(var(--i) * 8.3% + 2%);
      width: 9px; height: 14px; border-radius: 3px;
      background: var(--memory);
      animation: confetti calc(2.4s + var(--i) * 0.13s) linear calc(var(--i) * 0.11s) infinite;
    }
    .spark:nth-child(3n) { background: var(--reminder); }
    .spark:nth-child(3n + 1) { background: #2bb3a3; }
    .spark:nth-child(4n) { background: var(--action); width: 8px; height: 8px; border-radius: 50%; }
    :host-context(html[data-vt='reveal']) .cel-avatar { view-transition-name: child-avatar; }
    @keyframes grow { from { opacity: 0; transform: scale(0.7) translateY(24px); } }
    @keyframes confetti {
      0% { transform: translateY(0) rotate(0); opacity: 0; }
      10% { opacity: 1; }
      100% { transform: translateY(105dvh) rotate(540deg); opacity: 0.8; }
    }
    @media (prefers-reduced-motion: reduce) { .spark { display: none; } }
  `,
})
export class NaissancePage {
  protected readonly T = TEXTES;
  protected readonly sparks = Array.from({ length: 12 }, (_, i) => i);
  private readonly carnet = inject(CarnetService);
  private readonly router = inject(Router);
  protected readonly child = this.carnet.currentChild;
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly born = signal<ChildProfile | null>(null);
  private release: (() => void) | null = null;

  protected async save(c: ChildProfile, r: ChildFormResult): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      let photoMediaId = c.photoMediaId;
      if (r.photo) photoMediaId = (await this.carnet.addMedia(c.id, 'memories', r.photo)).id;
      else if (r.removePhoto) photoMediaId = undefined;
      const updated: ChildProfile = {
        ...c,
        firstName: r.firstName,
        birthDate: r.birthDate,
        sex: r.sex,
        gestationalWeeks: r.gestationalWeeks,
        photoMediaId,
        expected: undefined,
      };
      await this.carnet.updateChild(updated);
      this.born.set(this.carnet.children().find((k) => k.id === c.id) ?? updated);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, CELEBRATION_MS);
        this.release = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      await this.router.navigateByUrl('/accueil', { replaceUrl: true });
    } catch {
      this.error.set(TEXTES.erreur);
    } finally {
      this.busy.set(false);
    }
  }

  protected open(): void {
    this.release?.();
    this.release = null;
  }
}
