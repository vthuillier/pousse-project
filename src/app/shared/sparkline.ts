// Mini courbe (tendance) sans axes. Usage : <app-sparkline [values]="[70, 71.5, 72]" /> ; couleur = currentColor.
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

@Component({
  selector: 'app-sparkline',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (points()) {
      <svg viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
        <polyline [attr.points]="points()" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
      </svg>
    }
  `,
  styles: ':host { display: block; height: 28px; } svg { width: 100%; height: 100%; display: block; }',
})
export class SparklineComponent {
  /** Valeurs dans l'ordre chronologique. */
  readonly values = input.required<number[]>();
  protected readonly points = computed(() => {
    const v = this.values();
    if (v.length < 2) return '';
    const min = Math.min(...v);
    const max = Math.max(...v);
    const span = max - min || 1;
    return v.map((x, i) => `${((i / (v.length - 1)) * 100).toFixed(1)},${(25 - ((x - min) / span) * 22).toFixed(1)}`).join(' ');
  });
}
