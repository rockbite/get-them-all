import type { Vector3 } from 'three/webgpu';
import type { Gate } from '../../game/Gate';
import type { PlayerData } from '../../storage/PlayerSave';
import { haykBalloonEnabled } from './HaykBalloonExperiment';

type Campaign = { readonly data: Pick<PlayerData, 'haykBalloonTestMode' | 'earlyGameEnabled'>; readonly suspended: boolean };
// Bind at campaign startup. The shared world temporarily hosts events while the campaign is suspended.
const campaigns = new WeakMap<Gate, Campaign>();

export function bindHaykBalloonDock(gate: Gate, campaign: Campaign) {
  if (haykBalloonEnabled(campaign.data)) campaigns.set(gate, campaign);
}

/** The treatment stays in world space beside the wheel as the camera pans and zooms. */
export function placeHaykBalloonDock(gate: Gate, out: Vector3) {
  const campaign = campaigns.get(gate);
  if (!campaign || campaign.suspended) return;
  // Park beyond the left wall, on its clear rear side rather than in the incoming crowd.
  out.x = -gate.radius - .35 * gate.height;
  out.z = -.55 * gate.radius - .6 * gate.height;
}
