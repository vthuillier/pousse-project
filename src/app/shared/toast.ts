// Petit message de confirmation (« Enregistré »), affiché au-dessus de la barre de navigation.
// Usage : inject(ToastService).show('Enregistré'). Aucun composant hôte requis : l'élément est ajouté au <body>.
import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class ToastService {
  private el: HTMLElement | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  show(message: string, ms = 3200): void {
    if (typeof document === 'undefined') return;
    if (!this.el) {
      const el = document.createElement('div');
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      Object.assign(el.style, {
        position: 'fixed',
        left: '50%',
        transform: 'translateX(-50%)',
        bottom: 'calc(var(--nav-h) + var(--safe-bottom) + 16px)',
        zIndex: '100',
        maxWidth: 'calc(100% - 32px)',
        padding: '12px 20px',
        borderRadius: '16px',
        background: 'var(--ink)',
        color: '#fff',
        fontWeight: '700',
        fontSize: 'var(--fs-body)',
        boxShadow: '0 8px 24px rgb(30 34 53 / 30%)',
      } as Partial<CSSStyleDeclaration>);
      document.body.appendChild(el);
      this.el = el;
    }
    this.el.textContent = message;
    this.el.style.display = 'block';
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.el) this.el.style.display = 'none';
    }, ms);
  }
}
