export const apiVersion = 1;
export function bind(host) {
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
    createEvent: () => createEvent
  });
  var cureIcon = [
    { color: 2442808, points: [5, 10, 13, 5, 35, 5, 43, 10, 43, 38, 36, 43, 12, 43, 5, 38] },
    { color: 15267290, points: [8, 12, 15, 8, 33, 8, 40, 12, 40, 36, 34, 40, 14, 40, 8, 36] },
    { color: 2916947, points: [19, 13, 29, 13, 29, 19, 35, 19, 35, 29, 29, 29, 29, 35, 19, 35, 19, 29, 13, 29, 13, 19, 19, 19] }
  ];
  function createEvent({ skin, gameplay }) {
    const config = skin.outbreak;
    if (!config) throw Error("Missing Zombie Outbreak settings");
    const { intervalSeconds, biteIntervalSeconds, biteRadius, maxBitesPerTick } = config;
    const color = Number.parseInt(config.infectedColor.slice(1), 16);
    const { state, infection } = gameplay;
    let restoring = 0;
    let offer;
    function reset() {
      infection.clear();
      restoring = 0;
      state.active = state.infected = state.biteTime = 0;
      state.wait = intervalSeconds;
      offer = void 0;
      gameplay.offer();
    }
    function update(seconds) {
      if (state.active && gameplay.takeAction()) {
        reset();
        return;
      }
      if (!state.active) {
        state.wait -= seconds;
        if (state.wait > 0) return;
        seconds = -state.wait;
        state.wait = 0;
        if (!infection.seed(color)) return;
        state.round++;
        state.active = 1;
      }
      if (restoring) {
        restoring = Math.min(restoring, Math.max(0, infection.savedWalkers - infection.count));
        const available = Math.min(restoring, maxBitesPerTick);
        for (let i = 0; i < available && infection.seed(color); i++) restoring--;
      }
      if (!infection.count) {
        if (!restoring) reset();
        return;
      }
      if (!offer) {
        offer = { title: "Cure the outbreak", description: "Cure every infected survivor.", icon: cureIcon, rewardedRound: state.round };
        gameplay.offer(offer);
      }
      const elapsed = state.biteTime + seconds;
      const ticks = Math.floor(elapsed / biteIntervalSeconds);
      state.biteTime = elapsed % biteIntervalSeconds;
      for (let tick = 0; tick < ticks; tick++) infection.spread(biteRadius, maxBitesPerTick);
      state.infected = infection.count + restoring;
    }
    return {
      onStart() {
        state.round = 0;
        reset();
      },
      onResume() {
        if (!Number.isSafeInteger(state.round)) {
          state.round = 0;
          reset();
          return;
        }
        restoring = state.infected;
        update(0);
      },
      onEnd() {
        reset();
      },
      update,
      dispose() {
        infection.clear();
      }
    };
  }
  return __toCommonJS(index_exports);
})();

return behavior.createEvent;
}