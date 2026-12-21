// Écran 3 : Clé de secours (Cle.dc.html). Dans le flux réel, la clé vient avant le profil (étape 1 sur 2).
import { ChangeDetectionStrategy, Component, OnDestroy, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Check, Copy, Fingerprint, KeyRound, Printer, TriangleAlert } from 'lucide';
import { CarnetService, VaultService } from '../../core/services';
import { IconComponent } from '../../shared/icon';
import { OnboardingState } from '../../shared/onboarding-state';

const TEXTES = {
  etape: 'Étape 1 sur 2',
  titre: 'Votre clé de secours',
  intro: 'Elle permet de retrouver le carnet si vous perdez votre téléphone. Imprimez-la ou recopiez-la, puis rangez-la avec vos papiers importants.',
  imprimer: 'Imprimer',
  copier: 'Copier',
  copie: 'Copié',
  copieImpossible: 'Copie impossible : recopiez les mots à la main.',
  avertissement: 'Sans cette clé et sans autre appareil, personne ne peut récupérer le carnet. Pas même nous : c’est le prix de la confidentialité.',
  coffre: 'Les mots ne sont affichés qu’une fois. Ils ne sont enregistrés nulle part sur ce téléphone.',
  confirmation: 'J’ai rangé ma clé en lieu sûr',
  continuer: 'Continuer',
  bioTitre: 'Déverrouiller avec la biométrie ?',
  bioTexte: 'Vous pourrez ouvrir le carnet avec votre empreinte ou votre visage. La clé de secours reste utile si vous changez de téléphone.',
  bioActiver: 'Activer la biométrie',
  bioPlusTard: 'Plus tard',
  bioIndispo: 'La biométrie n’est pas disponible sur ce téléphone. Vous pourrez réessayer dans les réglages.',
  imprimeTitre: 'Pousse – clé de secours',
  imprimeTexte: 'Gardez cette feuille en lieu sûr. Elle permet de retrouver le carnet de votre enfant.',
};

@Component({
  selector: 'app-cle-secours-page',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page no-nav rise">
      @if (words(); as w) {
        <div class="steps no-print">
          <p class="small muted label">{{ T.etape }}</p>
          <div class="bar"><span class="on"></span><span></span></div>
        </div>
        <div class="head no-print">
          <span class="icon-badge reminder big"><app-icon [icon]="KeyRound" /></span>
          <h1>{{ T.titre }}</h1>
        </div>
        <p class="muted no-print">{{ T.intro }}</p>

        <section class="card words-card" aria-label="Les 6 mots de la clé de secours">
          <h2 class="print-only">{{ T.imprimeTitre }}</h2>
          <p class="print-only">{{ T.imprimeTexte }}</p>
          <ol class="words">
            @for (word of w; track $index) {
              <li><span class="n">{{ $index + 1 }}</span><span class="w">{{ word }}</span></li>
            }
          </ol>
          <div class="actions no-print">
            <button type="button" class="btn outline small" (click)="print()"><app-icon [icon]="Printer" /> {{ T.imprimer }}</button>
            <button type="button" class="btn outline small" (click)="copy()"><app-icon [icon]="Copy" /> {{ copied() ? T.copie : T.copier }}</button>
          </div>
          @if (copyError()) { <p class="small muted no-print" role="status">{{ T.copieImpossible }}</p> }
        </section>

        <p class="notice danger no-print"><app-icon [icon]="TriangleAlert" /><span>{{ T.avertissement }}</span></p>
        <p class="notice no-print"><span>{{ T.coffre }}</span></p>

        @if (!bioStep()) {
          <label class="check no-print">
            <input type="checkbox" [checked]="confirmed()" (change)="confirmed.set($any($event.target).checked)" />
            <span class="box" aria-hidden="true">@if (confirmed()) { <app-icon [icon]="Check" [strokeWidth]="3" /> }</span>
            <span>{{ T.confirmation }}</span>
          </label>
          <button type="button" class="btn block no-print" [disabled]="!confirmed()" (click)="confirm()">{{ T.continuer }}</button>
        } @else {
          <section class="card tint-action no-print" aria-labelledby="bio-t">
            <h2 id="bio-t"><app-icon [icon]="Fingerprint" /> {{ T.bioTitre }}</h2>
            <p class="small">{{ T.bioTexte }}</p>
            @if (bioError()) { <p class="small label" role="alert">{{ T.bioIndispo }}</p> }
            <div class="bio-actions">
              <button type="button" class="btn" [disabled]="busy()" (click)="enableBio()">{{ T.bioActiver }}</button>
              <button type="button" class="btn outline" (click)="next()">{{ bioError() ? T.continuer : T.bioPlusTard }}</button>
            </div>
          </section>
        }
      }
    </main>
  `,
  styles: `
    .bar { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-top: 6px; }
    .bar span { height: 6px; border-radius: 3px; background: var(--border-soft); }
    .bar span.on { background: var(--action); }
    .head { display: flex; align-items: center; gap: var(--s-md); }
    .icon-badge.big { width: 52px; height: 52px; font-size: 26px; border-radius: 16px; }
    .words { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(2, 1fr); gap: var(--s-sm); }
    .words li { display: flex; align-items: center; gap: var(--s-sm); min-height: 48px; padding: 0 var(--s-md); border-radius: 12px; background: var(--action-tint); color: var(--action-on-tint); }
    .words .n { font-size: var(--fs-small); opacity: 0.8; min-width: 1.2em; }
    .words .w { font-weight: 800; font-size: 18px; letter-spacing: 0.04em; text-transform: uppercase; }
    .actions { display: grid; grid-template-columns: 1fr 1fr; gap: var(--s-sm); margin-top: var(--s-md); }
    .notice app-icon { font-size: 20px; flex: none; }
    .check { display: flex; align-items: center; gap: var(--s-md); min-height: var(--touch-min); font-weight: 800; cursor: pointer; position: relative; }
    .check input { position: absolute; opacity: 0; width: 44px; height: 44px; left: 0; margin: 0; cursor: pointer; }
    .check .box { width: 26px; height: 26px; border-radius: 8px; border: 2px solid var(--border); display: inline-flex; align-items: center; justify-content: center; background: var(--surface); color: #fff; font-size: 18px; flex: none; }
    .check input:checked + .box { background: var(--action); border-color: var(--action); }
    .check input:focus-visible + .box { outline: 3px solid var(--action); outline-offset: 2px; }
    .card h2 { display: flex; align-items: center; gap: var(--s-sm); margin-bottom: var(--s-sm); }
    .bio-actions { display: grid; gap: var(--s-sm); margin-top: var(--s-md); }
    .print-only { display: none; }
    @media print {
      .no-print { display: none !important; }
      .print-only { display: block; }
      .words li { border: 1px solid #000; background: #fff; color: #000; }
    }
  `,
})
export class CleSecoursPage implements OnDestroy {
  protected readonly T = TEXTES;
  protected readonly KeyRound = KeyRound;
  protected readonly Printer = Printer;
  protected readonly Copy = Copy;
  protected readonly Check = Check;
  protected readonly TriangleAlert = TriangleAlert;
  protected readonly Fingerprint = Fingerprint;

  private readonly onboarding = inject(OnboardingState);
  private readonly vault = inject(VaultService);
  private readonly carnet = inject(CarnetService);
  private readonly router = inject(Router);

  protected readonly words = this.onboarding.words;
  protected readonly confirmed = signal(false);
  protected readonly copied = signal(false);
  protected readonly copyError = signal(false);
  protected readonly bioStep = signal(false);
  protected readonly bioError = signal(false);
  protected readonly busy = signal(false);

  constructor() {
    // Rechargement de la page : les mots ne sont plus en mémoire, on repart du début.
    if (!this.words()) void this.router.navigateByUrl('/accueil', { replaceUrl: true });
  }

  protected print(): void {
    window.print();
  }

  protected async copy(): Promise<void> {
    const w = this.words();
    if (!w) return;
    try {
      await navigator.clipboard.writeText(w.join(' '));
      this.copied.set(true);
      this.copyError.set(false);
      setTimeout(() => this.copied.set(false), 2500);
    } catch {
      this.copyError.set(true);
    }
  }

  protected confirm(): void {
    if (!this.confirmed()) return;
    // Pas de biométrie sur l'appareil (ou sur le web) : on passe directement au profil.
    if (!this.vault.biometricAvailable()) {
      void this.next();
      return;
    }
    this.bioStep.set(true);
  }

  protected async enableBio(): Promise<void> {
    this.busy.set(true);
    try {
      await this.vault.enableBiometric();
      await this.next();
    } catch {
      this.bioError.set(true);
    } finally {
      this.busy.set(false);
    }
  }

  protected async next(): Promise<void> {
    this.onboarding.clear();
    // Carnets retrouvés sur le serveur après une réinstallation : directement à l'accueil.
    await this.router.navigateByUrl(this.carnet.children().length > 0 ? '/accueil' : '/creer/profil', { replaceUrl: true });
  }

  ngOnDestroy(): void {
    this.onboarding.clear();
  }
}
