export const apiVersion = 1;
function packageExports(host) {
"use strict";
var behavior = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/lte/eventClass/zombie-outbreak/index.ts
  var index_exports = {};
  __export(index_exports, {
    createEvent: () => createEvent,
    validateConfig: () => validateConfig
  });
  var cureIcon = [
    { color: 2442808, points: [5, 10, 13, 5, 35, 5, 43, 10, 43, 38, 36, 43, 12, 43, 5, 38] },
    { color: 15267290, points: [8, 12, 15, 8, 33, 8, 40, 12, 40, 36, 34, 40, 14, 40, 8, 36] },
    { color: 2916947, points: [19, 13, 29, 13, 29, 19, 35, 19, 35, 29, 29, 29, 29, 35, 19, 35, 19, 29, 13, 29, 13, 19, 19, 19] }
  ];
  function validateConfig(value) {
    if (!value || typeof value !== "object") throw Error("Missing Zombie Outbreak settings");
    const config = value;
    for (const key of ["intervalSeconds", "maxIntervalSeconds", "biteIntervalSeconds", "biteRadius", "maxBitesPerTick"]) {
      const n = config[key];
      if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) throw Error("Invalid Zombie Outbreak " + key);
    }
    if (!Number.isSafeInteger(config.intervalSeconds) || !Number.isSafeInteger(config.maxIntervalSeconds) || config.maxIntervalSeconds < config.intervalSeconds || !Number.isSafeInteger(config.maxBitesPerTick) || typeof config.infectedColor !== "string" || !/^#[0-9a-f]{6}$/i.test(config.infectedColor))
      throw Error("Invalid Zombie Outbreak interval, bite limit or tint");
  }
  function createEvent({ skin, gameplay }) {
    const config = skin.behaviorConfig;
    validateConfig(config);
    const { intervalSeconds, maxIntervalSeconds, biteIntervalSeconds, biteRadius, maxBitesPerTick } = config;
    const color = Number.parseInt(config.infectedColor.slice(1), 16);
    const { state, passengers } = gameplay;
    passengers.setEffects({
      contactColor: 16777099,
      contactMix: 0.55,
      contactSeconds: 0.26,
      releaseColor: 14090224,
      releaseSeconds: 0.72
    });
    let restoring = 0;
    function nextInterval() {
      return intervalSeconds + Math.floor(Math.random() * (maxIntervalSeconds - intervalSeconds + 1));
    }
    function reset() {
      passengers.release();
      restoring = 0;
      state.active = state.infected = state.biteTime = 0;
      state.wait = nextInterval();
      gameplay.offer();
    }
    function infectedArrival() {
      if (state.wait > 0) return null;
      state.wait = nextInterval();
      if (!state.active) {
        state.active = 1;
        state.round++;
        state.biteTime = 0;
      }
      state.infected++;
      return color;
    }
    let offeredRound = 0;
    function update(seconds) {
      if (state.active && gameplay.takeAction()) {
        passengers.highlightRelease();
        reset();
        return;
      }
      state.wait = Math.max(0, state.wait - seconds);
      if (!state.active) return;
      if (restoring) {
        restoring = Math.min(restoring, Math.max(0, passengers.available - passengers.count));
        const available = Math.min(restoring, maxBitesPerTick);
        for (let i = 0; i < available && passengers.restoreNext(color); i++) restoring--;
      }
      if (!passengers.count) {
        if (!restoring) {
          state.active = state.infected = state.biteTime = 0;
          gameplay.offer();
        }
        return;
      }
      if (offeredRound !== state.round) {
        const action = {
          title: "Cure the outbreak",
          description: "Cure every infected survivor.",
          icon: cureIcon,
          gemPrice: "19",
          instance: state.round,
          header: "event",
          hitTestScreen: passengers.hits,
          count: {
            singular: "Cure {count} infected survivor.",
            other: "Cure {count} infected survivors.",
            value: () => state.infected,
            color: 2454586,
            bold: true
          }
        };
        gameplay.offer(action);
        offeredRound = state.round;
      }
      const elapsed = state.biteTime + seconds;
      const ticks = Math.floor(elapsed / biteIntervalSeconds);
      state.biteTime = elapsed % biteIntervalSeconds;
      for (let tick = 0; tick < ticks; tick++) passengers.divertNearby(biteRadius, maxBitesPerTick);
      state.infected = passengers.count + restoring;
    }
    return {
      onStart() {
        state.round = 0;
        reset();
        passengers.onArrival(infectedArrival);
      },
      onResume() {
        if (!Number.isSafeInteger(state.round)) {
          state.round = 0;
          reset();
        }
        restoring = state.active ? passengers.restore(state.infected) : 0;
        state.infected = restoring;
        passengers.onArrival(infectedArrival);
        update(0);
      },
      onEnd() {
        passengers.onArrival(null);
        reset();
      },
      update,
      dispose() {
        passengers.onArrival(null);
        passengers.release();
      }
    };
  }
  return __toCommonJS(index_exports);
})();

return behavior;
}
export function bind(host) { return packageExports(host).createEvent; }