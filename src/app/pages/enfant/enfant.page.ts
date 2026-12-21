// Profil de l'enfant : modifier (y compris informations d'urgence) et ajouter un enfant.
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Plus } from 'lucide';
import { CarnetService } from '../../core/services';
import { ChildFormComponent, ChildFormResult } from '../../shared/child-form';
import { IconComponent } from '../../shared/icon';
import { NavBack } from '../../shared/nav-back';
import { PageHeaderComponent } from '../../shared/page-header';
import { ToastService } from '../../shared/toast';

const TEXTES = {
  titre: (prenom: string) => `Profil de ${prenom}`,
  enfants: 'Enfants',
  enregistrer: 'Enregistrer',
  ajouter: 'Ajouter un enfant',
  confirmation: 'Profil enregistré',
  erreur: 'Impossible d’enregistrer le profil. Réessayez.',
};

@Component({
  selector: 'app-enfant-page',
  imports: [PageHeaderComponent, ChildFormComponent, RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page no-nav">
      <app-page-header [title]="T.titre(child()?.firstName ?? '')" backFallback="/reglages" />
      @if (children().length > 1) {
        <div class="chips" role="group" [attr.aria-label]="T.enfants">
          @for (c of children(); track c.id) {
            <button type="button" class="chip" [attr.aria-pressed]="c.id === child()?.id" (click)="choose(c.id)">{{ c.firstName }}</button>
          }
        </div>
      }
      @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }
      @if (child(); as c) {
        @for (k of [c.id]; track k) {
          <app-child-form [initial]="c" [extended]="true" [submitLabel]="T.enregistrer" [busy]="busy()" (submitted)="save($event)" />
        }
      }
      <a class="btn outline block" routerLink="/creer/profil"><app-icon [icon]="Plus" /> {{ T.ajouter }}</a>
    </main>
  `,
})
export class EnfantPage {
  protected readonly T = TEXTES;
  protected readonly Plus = Plus;
  private readonly carnet = inject(CarnetService);
  private readonly nav = inject(NavBack);
  private readonly toast = inject(ToastService);
  protected readonly child = this.carnet.currentChild;
  protected readonly children = this.carnet.children;
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly canSave = computed(() => !!this.child());

  protected choose(id: string): void {
    this.carnet.selectChild(id);
  }

  protected async save(r: ChildFormResult): Promise<void> {
    const c = this.child();
    if (!c) return;
    this.busy.set(true);
    this.error.set('');
    try {
      let photoMediaId = c.photoMediaId;
      if (r.photo) photoMediaId = (await this.carnet.addMedia(c.id, 'memories', r.photo)).id;
      else if (r.removePhoto) photoMediaId = undefined;
      await this.carnet.updateChild({
        ...c,
        firstName: r.firstName,
        birthDate: r.birthDate,
        sex: r.sex,
        gestationalWeeks: r.gestationalWeeks,
        bloodGroup: r.bloodGroup,
        doctor: r.doctor,
        emergencyContacts: r.emergencyContacts,
        emergencyNotes: r.emergencyNotes,
        photoMediaId,
        expected: r.expected,
      });
      this.toast.show(TEXTES.confirmation);
      this.nav.back('/reglages');
    } catch {
      this.error.set(TEXTES.erreur);
    } finally {
      this.busy.set(false);
    }
  }
}
