// Illustration locale (public/illustrations/*.webp), masquée proprement si le fichier manque.
// Usage : <app-illustration name="fil-vide" [width]="180" />  (décorative : alt vide)
import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';

@Component({
  selector: 'app-illustration',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!missing()) {
      <img [src]="'illustrations/' + name() + '.webp'" alt="" [style.width.px]="width()" (error)="missing.set(true)" />
    }
  `,
  styles: ':host { display: contents; } img { height: auto; max-width: 100%; display: block; }',
})
export class IllustrationComponent {
  readonly name = input.required<string>();
  readonly width = input(180);
  protected readonly missing = signal(false);
}
