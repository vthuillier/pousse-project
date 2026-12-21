import { computed, inject, Injectable, signal } from '@angular/core';
import { CarnetService } from '../core/services';
import { ExamSchedule, PregnancySchedule, VaccineCalendar } from '../referentiels/types';
import { ReferentielsService, UpcomingService } from './contracts';
import { computeUpcoming, localDateTime, todayIso } from './health-logic';

/** Échéances à venir de l'enfant courant : rendez-vous planifiés, prochaines étapes vaccinales non
 * enregistrées (âge réel) et prochains examens obligatoires. Recalculé quand les entrées changent. */
@Injectable()
export class UpcomingServiceImpl extends UpcomingService {
  private readonly carnet = inject(CarnetService);
  private readonly referentiels = inject(ReferentielsService);
  private readonly calendar = signal<VaccineCalendar | null>(null);
  private readonly exams = signal<ExamSchedule | null>(null);
  private readonly pregnancy = signal<PregnancySchedule | null>(null);
  /** Change à chaque minute écoulée pour que « à venir » reste juste app ouverte. */
  private readonly clock = signal(new Date());

  readonly upcoming = computed(() => {
    const child = this.carnet.currentChild();
    if (!child) return [];
    const now = this.clock();
    return computeUpcoming({
      birthDate: child.birthDate,
      entries: this.carnet.entries(),
      calendar: this.calendar(),
      exams: this.exams(),
      pregnancy: child.expected ? { start: child.expected.pregnancyStart, schedule: this.pregnancy() } : null,
      today: todayIso(now),
      nowLocal: localDateTime(now),
    });
  });

  constructor() {
    super();
    this.referentiels.vaccineCalendar().then((c) => this.calendar.set(c), () => this.calendar.set(null));
    this.referentiels.examSchedule().then((e) => this.exams.set(e), () => this.exams.set(null));
    this.referentiels.pregnancySchedule().then((p) => this.pregnancy.set(p), () => this.pregnancy.set(null));
    setInterval(() => this.clock.set(new Date()), 60_000);
  }
}
