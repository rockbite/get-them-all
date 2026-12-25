// Measurements are in the 390-unit Pixi viewport, shared by controls and reward flights.
// Figma "Event HUD" (933:99813, 933:100397) and docs/hud-widget-rules.md: two tile columns grow up from the
// wheel dock. The left one holds the Shop, the undocked boost, the timed offers and above them the event
// action offer (Strike, Cure or Pump); the right one holds Managers and Stations.
import { tileSize } from '../hud/HudTile';
import { hudColumns, lowestSlotTop } from '../hud/hudColumns';
import { doorDockTop } from '../hud/doorDockArt';
import { balloonTileBounds } from '../BalloonOfferTile';

export const offerWidth = tileSize;
/** An offer tile with its timer status pill. */
export const offerHeight = 55;
export const offersPerPage = 3;
const pitch = hudColumns.pitch;
/** The undocked boost's offer tile is 62 wide and keeps the slot's centre line. */
const boostTile = 62;
/** From the top band down to the foot of the balloon offer's timer pill, plus the 3 that stacked tiles keep clear. */
const balloonReach = 60 + balloonTileBounds.bottom - balloonTileBounds.top + 3;

/**
 * How the timed offers share `room` slots: how many show per page, and whether the closing sale takes a page of
 * its own. The pager takes a slot when the offers need more than one page; an unpaged closing sale takes another.
 */
export function offerPages(room: number, offers: number, closing: boolean) {
  for (let size = offersPerPage; size >= 1; size--) {
    if (Math.min(offers, size) + (offers > size ? 1 : 0) + (closing ? 1 : 0) <= room) return { size, closingPaged: false };
  }
  // Not even one offer fits beside the pager and the closing sale, so the sale becomes the last page.
  return { size: 1, closingPaged: closing && offers > 0 };
}

/** The top-left of the offer slot `index`, counted up from `offerTop`. */
export function offerSlot(index: number) {
  return { x: hudColumns.left, y: -index * pitch };
}

export class EventDockLayout {
  /** Top of the lowest offer slot in the left column. */
  offerTop = 0;
  boostX: number = hudColumns.left;
  boostBottom = 0;
  /** Top-left of the Shop tile. */
  shopX: number = hudColumns.left;
  shopY = 0;
  /** Top-left of the event action tile, the slot above the left column's offers. */
  actionX: number = hudColumns.left;
  actionY = 0;
  /** Whether the action is in the left column. When the offers leave no room it falls back above Stations. */
  actionLeft = true;
  /** Top of the left column's next free slot, above the offers and the action: the Mini offer's place. */
  leftTop = 0;
  /** The highest a stacked left tile's top may go: just under the balloon offer. */
  ceiling = 0;
  /** How many offer slots fit between `offerTop` and the ceiling. */
  offerRoom = 0;
  /** Whether the Mini offer's slot at `leftTop` clears the balloon. Without room it waits. */
  miniFits = true;
  /** Centres of the Managers and Stations tiles, also the targets of reward flights. */
  managerX = hudColumns.right + tileSize / 2;
  managerY = 0;
  stationX = hudColumns.right + tileSize / 2;
  stationY = 0;
  /** The top band, one tile per side, 8 under the event task cards. */
  band = 0;
  /** Kept for callers; the columns no longer fold toward the playfield. */
  compactNavigation = false;

  place(height: number, top: number, bottom: number, slots: number, wheel: boolean, boosted: boolean, dockedBoost = false) {
    const edge = height - bottom;
    // The wheel dock's painted top edge. Without it the columns rest on the safe area.
    const dockTop = wheel ? doorDockTop(height, bottom) : edge;
    const lowest = lowestSlotTop(dockTop);
    this.band = top + 96 + 54 + hudColumns.bandGap;
    this.shopX = hudColumns.left;
    this.shopY = lowest;
    let next = lowest - pitch;
    if (dockedBoost) {
      // The docked boost's bottom lines up with the lowest tiles.
      this.boostX = hudColumns.left;
      this.boostBottom = dockTop - 3;
    } else {
      this.boostX = hudColumns.left + tileSize / 2 - boostTile / 2;
      this.boostBottom = next + tileSize / 2 + boostTile / 2;
      // Its larger tile and countdown reach above the slot; the offer above moves up by the overlap plus 3.
      const reach = (boostTile - tileSize) / 2 + (boosted ? 22 : 0);
      const above = next - pitch;
      const overlap = above + offerHeight - (next - reach);
      next = overlap > 0 ? above - overlap - 3 : above;
    }
    this.offerTop = next;
    this.ceiling = this.band + balloonReach;
    this.offerRoom = Math.max(0, Math.floor((next - this.ceiling) / pitch) + 1);
    this.managerX = this.stationX = hudColumns.right + tileSize / 2;
    this.managerY = lowest + tileSize / 2;
    this.stationY = this.managerY - pitch;
    this.placeAction(slots);
    this.compactNavigation = false;
  }

  /**
   * Puts the event action offer in the left column, in the slot above the `slots` offer tiles. When that slot
   * would reach the balloon offer, the action takes its old place above Stations.
   */
  placeAction(slots: number, shown = true) {
    const above = this.offerTop - slots * pitch;
    this.actionLeft = above >= this.ceiling;
    this.actionX = this.actionLeft ? hudColumns.left : hudColumns.right;
    this.actionY = this.actionLeft ? above : this.stationY - tileSize / 2 - pitch;
    this.leftTop = above - (shown && this.actionLeft ? pitch : 0);
    this.miniFits = this.leftTop >= this.ceiling;
  }
}
