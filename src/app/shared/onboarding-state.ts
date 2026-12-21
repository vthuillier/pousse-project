// État éphémère du premier lancement : transporte les 6 mots de la clé de secours entre
// « Bienvenue » et « Clé de secours » (en mémoire seulement, jamais stocké ni journalisé).
// API : state.words (signal) ; state.clear()
import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class OnboardingState {
  readonly words = signal<string[] | null>(null);
  clear(): void {
    this.words.set(null);
  }
}
