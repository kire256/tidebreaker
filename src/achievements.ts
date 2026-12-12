// Local achievements, saved on the device. Ids are stable so a later Google Play Games
// integration can map them one-to-one.
import { store } from './util';

export interface AchDef { id: string; name: string; desc: string; icon: string }

export const ACHIEVEMENTS: AchDef[] = [
  { id: 'first_strike', name: 'First Strike', desc: 'Destroy your first enemy target.', icon: '✦' },
  { id: 'furnace_out', name: 'Furnace Out', desc: 'Destroy a foundry.', icon: '♨' },
  { id: 'half_way', name: 'Halfway Home', desc: 'Destroy three foundries in one mission.', icon: '◐' },
  { id: 'tidebreaker', name: 'Tidebreaker', desc: 'Win Operation Cinder Reach: destroy all six foundries.', icon: '★' },
  { id: 'ember_tide', name: 'Ember Tide', desc: 'Win Operation Ember Tide: destroy all eight foundries.', icon: '☀' },
  { id: 'iron_crown', name: 'Iron Crown', desc: 'Win Operation Iron Crown: destroy all ten foundries.', icon: '♔' },
  { id: 'against_the_tide', name: 'Against the Tide', desc: 'Win an operation after the Meridian has been sunk.', icon: '🔥' },
  { id: 'veteran_win', name: 'Veteran of the Reach', desc: 'Win on Veteran or Ace.', icon: '✪' },
  { id: 'ace_win', name: 'Ace of the Reach', desc: 'Win on Ace.', icon: '♛' },
  { id: 'not_a_scratch', name: 'Not a Scratch', desc: 'Win without losing a gunship.', icon: '♥' },
  { id: 'clean_hands', name: 'Clean Hands', desc: 'Win without hitting a single civilian target.', icon: '☮' },
  { id: 'blitz', name: 'Blitz', desc: 'Win in under 20 minutes.', icon: 'ϟ' },
  { id: 'stillborn', name: 'Stillborn', desc: 'Win before the Leviathan ever leaves the drydock.', icon: '⚓' },
  { id: 'leviathan_down', name: 'Leviathan Down', desc: 'Sink the Leviathan.', icon: '☠' },
  { id: 'setback', name: 'Setback', desc: 'Bomb the Leviathan drydock.', icon: '⚒' },
  { id: 'convoy_hunter', name: 'Convoy Hunter', desc: 'Sink 5 convoy freighters in one mission.', icon: '≋' },
  { id: 'bullet_beats_rocket', name: 'Bullet Beats Rocket', desc: 'Shoot down a guided missile.', icon: '✸' },
  { id: 'smoke_mirrors', name: 'Smoke and Mirrors', desc: 'Decoy a missile with flares.', icon: '✺' },
  { id: 'bomber_bane', name: 'Bomber Bane', desc: 'Shoot down a heavy bomber.', icon: '✈' },
  { id: 'sky_sweeper', name: 'Sky Sweeper', desc: 'Shoot down 25 aircraft in total.', icon: '☄' },
  { id: 'safe_passage', name: 'Safe Passage', desc: 'Rescue every civilian from the compounds in one mission.', icon: '⛑' },
  { id: 'grounded', name: 'Grounded', desc: 'Destroy Gullrest Airbase.', icon: '⊘' },
  { id: 'lights_out', name: 'Lights Out', desc: 'Destroy Tern Rock Radar.', icon: '◎' },
  { id: 'storm_rider', name: 'Storm Rider', desc: 'Destroy a foundry in the rain.', icon: '☂' },
  { id: 'night_owl', name: 'Night Owl', desc: 'Destroy a foundry at night.', icon: '☾' },
  { id: 'close_call', name: 'Close Call', desc: 'Land on the Meridian with under 15% hull.', icon: '✚' },
  { id: 'high_roller', name: 'High Roller', desc: 'Score 30,000 points in one mission.', icon: '◆' },
  { id: 'demolition', name: 'Demolition Crew', desc: 'Destroy 500 ground and naval targets in total.', icon: '✹' },
];

interface Saved { unlocked: Record<string, number>; counters: Record<string, number> }

export class Achievements {
  data: Saved;
  /** called when something unlocks (toast, sound) */
  onUnlock: ((a: AchDef) => void) | null = null;
  /** set while debug tools are in use this mission */
  blocked = false;
  constructor() {
    let d: Partial<Saved> = {};
    try { d = JSON.parse(store.get('tidebreaker.achievements', '{}') || '{}'); } catch { d = {}; }
    this.data = { unlocked: d.unlocked ?? {}, counters: d.counters ?? {} };
  }
  private save() { store.set('tidebreaker.achievements', JSON.stringify(this.data)); }
  has(id: string) { return !!this.data.unlocked[id]; }
  unlock(id: string) {
    if (this.blocked || this.has(id)) return;
    const def = ACHIEVEMENTS.find((a) => a.id === id);
    if (!def) return;
    this.data.unlocked[id] = Date.now();
    this.save();
    this.onUnlock?.(def);
  }
  /** lifetime counter; unlocks `id` when it reaches `goal` */
  count(key: string, by = 1, goal?: number, id?: string) {
    const v = (this.data.counters[key] ?? 0) + by;
    this.data.counters[key] = v;
    this.save();
    if (goal && id && v >= goal) this.unlock(id);
    return v;
  }
  get unlockedCount() { return ACHIEVEMENTS.filter((a) => this.has(a.id)).length; }
}
