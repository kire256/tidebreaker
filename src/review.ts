// Asks for a Google Play review once, right after the player's first operation victory (Android app only).
// Google decides whether the card actually appears and throttles it; we never ask mid-mission or after a defeat.
import { Capacitor } from '@capacitor/core';
import { CapgoInAppReview } from '@capgo/capacitor-in-app-review';
import { store } from './util';

const KEY = 'tidebreaker.reviewAsked';
export function maybeAskForReview() {
  if (!(Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android')) return;
  if (store.get(KEY, '') === '1') return;
  store.set(KEY, '1');
  // let the debrief settle first
  setTimeout(() => { CapgoInAppReview.requestReview().catch(() => { /* not available: fine */ }); }, 2500);
}
