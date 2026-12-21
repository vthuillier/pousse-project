import { effect, inject, Injectable, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { CarnetService } from '../core/services';
import { RemindersService, UpcomingService } from './contracts';
import { DEFAULT_REMINDER_PREFS, planNotifications, ReminderPrefs } from './health-logic';

const TEXTES = {
  canalTitre: 'Rappels Pousse',
};

/** Réglages des rappels : préférence de l'appareil, sans donnée de l'enfant. */
const PREFS_KEY = 'pousse.rappels';

function loadPrefs(): ReminderPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw ? { ...DEFAULT_REMINDER_PREFS, ...JSON.parse(raw) } : DEFAULT_REMINDER_PREFS;
  } catch {
    return DEFAULT_REMINDER_PREFS;
  }
}

/** Notifications locales : aucune donnée ne quitte l'appareil. Texte sans donnée médicale.
 * Sur le web : no-op (permission « unavailable »). */
@Injectable()
export class RemindersServiceImpl extends RemindersService {
  private readonly carnet = inject(CarnetService);
  private readonly upcomingService = inject(UpcomingService);
  readonly permission = signal<'granted' | 'denied' | 'prompt' | 'unavailable'>('unavailable');
  readonly prefs = signal<ReminderPrefs>(loadPrefs());
  /** Signature du dernier plan envoyé : évite d'annuler et replanifier la même chose chaque minute. */
  private lastPlan = '';
  private readonly native = Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('LocalNotifications');
  private running: Promise<void> = Promise.resolve();
  private channelReady = false;
  /** Une seule demande d'autorisation par session : le plugin Android plante si une seconde arrive pendant que la première est affichée. */
  private permissionAsked = false;

  constructor() {
    super();
    if (!this.native) return;
    // Replanifie à chaque changement d'entrées ou d'échéances.
    effect(() => {
      this.upcomingService.forReminders();
      this.prefs();
      void this.resync();
    });
  }

  setPrefs(prefs: ReminderPrefs): void {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    this.prefs.set(prefs);
  }

  async requestPermission(): Promise<void> {
    if (!this.native) return;
    const r = await LocalNotifications.requestPermissions();
    this.permission.set(r.display === 'granted' ? 'granted' : r.display === 'denied' ? 'denied' : 'prompt');
    this.lastPlan = '';
    await this.resync();
  }

  resync(): Promise<void> {
    // Sérialise les appels : un seul replanning à la fois, le dernier gagne.
    this.running = this.running.then(() => this.doResync()).catch(() => undefined);
    return this.running;
  }

  private async doResync(): Promise<void> {
    if (!this.native) {
      this.permission.set('unavailable');
      return;
    }
    // Carnet verrouillé ou pas encore chargé : ne touche pas aux rappels déjà planifiés.
    if (!this.carnet.currentChild()) return;
    // Tous les enfants : changer d'enfant affiché ne doit jamais annuler les rappels des autres.
    const plan = planNotifications(this.upcomingService.forReminders(), new Date(), this.prefs());
    const signature = JSON.stringify(plan.map((p) => [p.id, p.at.getTime(), p.body]));
    if (signature === this.lastPlan) return;

    // Efface d'abord tout ce qui est planifié par Pousse : la source de vérité est le carnet.
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length > 0) await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
    if (plan.length === 0) {
      this.lastPlan = signature;
      await this.refreshPermission();
      return;
    }

    // Ne demande l'autorisation que s'il y a quelque chose à rappeler.
    let status = (await LocalNotifications.checkPermissions()).display;
    if ((status === 'prompt' || status === 'prompt-with-rationale') && !this.permissionAsked) {
      this.permissionAsked = true;
      // Délai de garde : une demande restée sans réponse ne doit pas bloquer les replanifications suivantes.
      const answer = await Promise.race([
        LocalNotifications.requestPermissions().then((r) => r.display),
        new Promise<'prompt'>((resolve) => setTimeout(() => resolve('prompt'), 120_000)),
      ]);
      status = answer;
    }
    this.permission.set(status === 'granted' ? 'granted' : status === 'denied' ? 'denied' : 'prompt');
    if (status !== 'granted') return;

    await this.ensureChannel();
    await LocalNotifications.schedule({
      notifications: plan.map((p) => ({
        id: p.id,
        title: p.title,
        body: p.body,
        channelId: 'rappels',
        // Alarme inexacte : un rappel à J-7 ou la veille n'a pas besoin de la minute près, et l'alarme
        // exacte ferait ouvrir à Android l'écran système « Alarmes et rappels ».
        isExactNotification: false,
        schedule: { at: p.at, allowWhileIdle: true },
      })),
    });
    this.lastPlan = signature;
  }

  private async refreshPermission(): Promise<void> {
    const status = (await LocalNotifications.checkPermissions()).display;
    this.permission.set(status === 'granted' ? 'granted' : status === 'denied' ? 'denied' : 'prompt');
  }

  private async ensureChannel(): Promise<void> {
    if (this.channelReady || Capacitor.getPlatform() !== 'android') return;
    await LocalNotifications.createChannel({ id: 'rappels', name: TEXTES.canalTitre, importance: 3, visibility: 0 });
    this.channelReady = true;
  }
}
