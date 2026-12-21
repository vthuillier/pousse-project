// Icône Lucide (licence ISC). Usage : `import { Baby } from 'lucide';` puis `<app-icon [icon]="Baby" />`.
// Seules les icônes importées sont embarquées.
import { ChangeDetectionStrategy, Component, ElementRef, effect, inject, input } from '@angular/core';
import type { IconNode } from 'lucide';

const SVG_NS = 'http://www.w3.org/2000/svg';

@Component({
  selector: 'app-icon',
  template: '',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'app-icon', 'aria-hidden': 'true' },
  styles: [':host { display: inline-flex; width: 1em; height: 1em; flex: none; } :host svg { width: 100%; height: 100%; }'],
})
export class IconComponent {
  readonly icon = input.required<IconNode>();
  readonly strokeWidth = input(2);
  private readonly host = inject(ElementRef<HTMLElement>);

  constructor() {
    effect(() => {
      const el = this.host.nativeElement as HTMLElement;
      const svg = document.createElementNS(SVG_NS, 'svg');
      const attrs: Record<string, string> = {
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': String(this.strokeWidth()),
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      };
      for (const [k, v] of Object.entries(attrs)) svg.setAttribute(k, v);
      for (const [tag, a] of this.icon()) {
        const child = document.createElementNS(SVG_NS, tag);
        for (const [k, v] of Object.entries(a)) if (v != null) child.setAttribute(k, String(v));
        svg.appendChild(child);
      }
      el.replaceChildren(svg);
    });
  }
}
