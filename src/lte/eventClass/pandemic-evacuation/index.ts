import type { EventClassContext } from '../EventClass';
import { MedicalScene, impact, takeoff, sprayStart } from './MedicalScene';

interface Settings {
  intervalSeconds: number;
  maxIntervalSeconds: number;
  contactSeconds: number;
  contactRadius: number;
  maxContacts: number;
  sickColor: string;
}

export function validateConfig(value: unknown): asserts value is Settings {
  const config = value as Settings;
  if (!Number.isSafeInteger(config?.intervalSeconds) || config.intervalSeconds < 1
    || !Number.isSafeInteger(config.maxIntervalSeconds) || config.maxIntervalSeconds < config.intervalSeconds
    || !Number.isFinite(config.contactSeconds) || config.contactSeconds <= 0
    || !Number.isFinite(config.contactRadius) || config.contactRadius <= 0
    || !Number.isSafeInteger(config.maxContacts) || config.maxContacts < 1
    || typeof config.sickColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(config.sickColor))
    throw Error('Invalid Pandemic Evacuation timing, spread or passenger color');
}

// A soft burst of air as both spray pods open.
const spray = [
  { waveform: 'sine', noise: true, fromHz: 2400, toHz: 1550, attackMs: 110, decayMs: 1930, gain: .021, delayMs: 0 },
  { waveform: 'sine', noise: true, fromHz: 3100, toHz: 1250, attackMs: 320, decayMs: 1260, gain: .016, delayMs: 720 },
] as const;

// PackageActionCount fills three localized labels after reading the count.
// Measure them together just before Pixi draws the 340-wide event dialog.
function cureCaption({ layer, gameplay }: EventClassContext) {
  let line: typeof layer | undefined;
  let fitted = -1;
  if (layer) layer.onRender = () => {
    if (!line?.parent || fitted === gameplay.state.sick) return;
    const bounds = line.getLocalBounds();
    const scale = Math.min(1, 266 / Math.max(1, bounds.width)); // 286-wide card, 10 per side
    line.scale.set(scale);
    line.x = 170 - (bounds.x + bounds.width / 2) * scale;
    fitted = gameplay.state.sick;
  };
  return () => {
    // A language change or reopening the dialog replaces the caption.
    if (!line?.parent) {
      const panel = layer?.parent?.parent?.getChildByLabel('Package action', true);
      line = panel?.getChildByLabel('Package action count', true) ?? undefined;
      fitted = -1;
    }
    return gameplay.state.sick;
  };
}

export function createEvent(ctx: EventClassContext) {
  const { skin, gameplay, audio } = ctx;
  const config = skin.behaviorConfig;
  validateConfig(config);
  const { intervalSeconds, maxIntervalSeconds, contactSeconds, contactRadius, maxContacts } = config;
  const color = Number.parseInt(config.sickColor.slice(1), 16);
  const { state, passengers } = gameplay;
  const scene = new MedicalScene(ctx);
  const caption = cureCaption(ctx);
  passengers.setEffects({ contactColor: 0xfff6a5, contactMix: .55, contactSeconds: .26,
    releaseColor: 0x76ffdf, releaseSeconds: 1.2 });
  let restoring = 0;
  let offeredRound = 0;
  let ended = false;

  function nextInterval() {
    return intervalSeconds + Math.floor(Math.random() * (maxIntervalSeconds - intervalSeconds + 1));
  }

  function clear() {
    passengers.release();
    restoring = state.sick = state.contactTime = 0;
    gameplay.offer();
  }

  // As in Zombie Outbreak, one timer is shared by all stations. Only a new arrival
  // can start an outbreak. A diverted passenger keeps their station and fare.
  function arrival() {
    if (state.wait > 0 || state.flight >= 0) return null;
    state.wait = nextInterval();
    if (!state.sick) state.round++;
    state.sick++;
    return color;
  }

  function offer() {
    gameplay.offer({
      instance: state.round, gemPrice: '19', useActionArt: true, icon: [],
      title: 'Send the helicopter', description: 'Cure all sick passengers.',
      videoDismissed: 'Finish the video to send the helicopter.',
      hitTestScreen: passengers.hits,
      count: {
        singular: 'Cure {count} sick passenger.', other: 'Cure {count} sick passengers.',
        value: caption, color: 0x13705f, bold: true,
      },
    });
    offeredRound = state.round;
  }

  function update(seconds: number) {
    if (ended) return;
    if (restoring) {
      restoring = Math.min(restoring, Math.max(0, passengers.available - passengers.count));
      const batch = Math.min(restoring, maxContacts);
      for (let i = 0; i < batch && passengers.restoreNext(color); i++) restoring--;
    }

    if (state.flight < 0 && gameplay.takeAction()) {
      gameplay.offer();
      state.flight = 0;
      state.wait = nextInterval();
      scene.aim();
    }
    state.wait = Math.max(0, state.wait - seconds);
    if (state.flight >= 0) {
      // Stop transmission on checkout. The saved flight clock makes the cure a
      // single transition even if the player leaves during the medicine drop.
      const before = state.flight;
      state.flight += seconds;
      if (before < sprayStart && state.flight >= sprayStart) audio.play(spray);
      if (before < impact && state.flight >= impact) {
        passengers.highlightRelease();
        clear();
        audio.cheer();
      }
      if (state.flight >= takeoff) state.flight = -1;
    } else {
      if (passengers.count) {
        if (offeredRound !== state.round) offer();
        const elapsed = state.contactTime + seconds;
        const ticks = Math.floor(elapsed / contactSeconds);
        state.contactTime = elapsed % contactSeconds;
        for (let i = 0; i < ticks; i++) passengers.divertNearby(contactRadius, maxContacts);
      } else if (!restoring && state.sick) clear();
    }
    state.sick = passengers.count + restoring;
    scene.draw();
  }

  function leave() {
    if (ended) return;
    ended = true;
    if (ctx.layer) ctx.layer.onRender = null;
    passengers.onArrival(null);
    passengers.release();
    scene.dispose();
  }

  return {
    ready: scene.ready,
    onStart() {
      state.round = 0;
      state.flight = -1;
      clear();
      state.wait = nextInterval();
      passengers.onArrival(arrival);
    },
    onResume() {
      restoring = passengers.restore(state.sick);
      passengers.onArrival(arrival);
      update(0);
    },
    onEnd() { gameplay.offer(); leave(); },
    update,
    dispose: leave,
  };
}
