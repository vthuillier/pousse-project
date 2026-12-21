// Le compagnon de Pousse : un petit kangourou qui garde le carnet dans sa poche.
// Usage : <app-compagnon pose="coucou" [width]="160" />  (décoratif : alt vide)
// Règle : le compagnon accueille, encourage la saisie et fête les moments de la famille.
// Il ne commente jamais une mesure ni une donnée de santé (afficher, jamais interpréter).
import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';

export type CompagnonPose =
  | 'coucou'
  | 'endormi'
  | 'fete'
  | 'photo'
  | 'attente'
  | 'lecture'
  | 'croissance'
  | 'calendrier'
  | 'nuage'
  | 'partage';

@Component({
  selector: 'app-compagnon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.idle]': 'idle()', '[class.enter]': 'enter()', '[class.sleepy]': "pose() === 'endormi'" },
  template: `
    @if (!missing()) {
      <img [src]="'compagnon/' + pose() + '.webp'" alt="" [style.width.px]="width()" (error)="missing.set(true)" />
    }
  `,
  styles: `
    :host { display: block; pointer-events: none; }
    img { display: block; height: auto; max-width: 100%; margin-inline: auto; }
    /* Arrivée : un petit bond. */
    :host(.enter) img { animation: compagnon-hop 760ms var(--ease-spring) var(--compagnon-delay, 120ms) backwards; }
    /* Au repos : il respire doucement (ou dort, plus lentement). */
    :host(.idle) { animation: compagnon-breathe 3.6s ease-in-out calc(var(--compagnon-delay, 120ms) + 800ms) infinite alternate; transform-origin: 50% 100%; }
    :host(.idle.sleepy) { animation-duration: 5.2s; }
    @keyframes compagnon-hop {
      0% { opacity: 0; transform: translateY(36px) scale(0.86); }
      55% { opacity: 1; transform: translateY(-10px) scale(1.02); }
      100% { transform: none; }
    }
    @keyframes compagnon-breathe { to { transform: translateY(-4px) scaleY(1.015); } }
    @media (prefers-reduced-motion: reduce) {
      :host(.idle), :host(.enter) img { animation: none; }
    }
  `,
})
export class CompagnonComponent {
  readonly pose = input<CompagnonPose>('coucou');
  readonly width = input(160);
  /** Petit bond à l'apparition. */
  readonly enter = input(true);
  /** Respiration lente au repos. */
  readonly idle = input(true);
  protected readonly missing = signal(false);
}
