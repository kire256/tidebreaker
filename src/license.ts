// Full version (Android only): one non-consumable Google Play product unlocks every operation after the first.
// Web and Windows builds are always the full game. No ads, no consumables.
import { Capacitor } from '@capacitor/core';
import { NativePurchases, PURCHASE_TYPE } from '@capgo/native-purchases';
import { store } from './util';
import { desktop } from './display';

export const FULL_PRODUCT_ID = 'tidebreaker_full';
const KEY = 'tidebreaker.full', DEBUG_KEY = 'tidebreaker.fullDebug';
export type LicenseDebug = 'auto' | 'free' | 'full';

class License {
  /** true where purchases exist at all (the Android app) */
  readonly store = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  /** the free Steam demo: operation 1 only, with a link to the full game's store page */
  readonly steamDemo = desktop?.edition?.edition === 'demo';
  private bought = store.get(KEY, '') === '1';
  price = '';
  busy = false;
  debug: LicenseDebug = (store.get(DEBUG_KEY, 'auto') as LicenseDebug) || 'auto';
  onChange: (() => void) | null = null;

  /** the whole game is available */
  get full() {
    if (this.debug !== 'auto') return this.debug === 'full';
    if (this.steamDemo) return false;
    return !this.store || this.bought;
  }
  /** operation 1 is free; the rest need the full version */
  opAllowed(id: number) { return id === 1 || this.full; }
  /** Recruit and Veteran are free; Ace needs the full version */
  diffAllowed(d: string) { return d !== 'ace' || this.full; }

  async init() {
    if (!this.store) return;
    try {
      const { isBillingSupported } = await NativePurchases.isBillingSupported();
      if (!isBillingSupported) return;
      await this.refresh();
      const { product } = await NativePurchases.getProduct({ productIdentifier: FULL_PRODUCT_ID, productType: PURCHASE_TYPE.INAPP });
      this.price = product?.priceString ?? '';
      this.onChange?.();
    } catch (e) { console.warn('billing unavailable', e); }
  }
  /** re-read what Google Play says this account owns (also catches refunds) */
  async refresh() {
    const { purchases } = await NativePurchases.getPurchases({ productType: PURCHASE_TYPE.INAPP });
    this.set(purchases.some((p) => p.productIdentifier === FULL_PRODUCT_ID && (p.purchaseState === undefined || p.purchaseState === '1')));
  }
  private set(v: boolean) { this.bought = v; store.set(KEY, v ? '1' : ''); this.onChange?.(); }

  /** returns a message for the player */
  async buy(): Promise<string> {
    if (this.steamDemo) { desktop?.openStore?.(); return 'Opening the Tidebreaker store page on Steam.'; }
    if (!this.store) return 'This build already has the full game.';
    if (this.busy) return '';
    this.busy = true;
    try {
      const t = await NativePurchases.purchaseProduct({ productIdentifier: FULL_PRODUCT_ID, productType: PURCHASE_TYPE.INAPP, quantity: 1 });
      if (t.purchaseState === '0') return 'Payment pending. The full version unlocks as soon as Google Play confirms it.';
      this.set(true);
      return 'Thank you! Every operation is unlocked.';
    } catch (e: any) {
      const msg = String(e?.message ?? e);
      if (/cancel/i.test(msg)) return '';
      if (/already own/i.test(msg)) { await this.refresh().catch(() => {}); return this.bought ? 'You already own the full version. Unlocked.' : 'Google Play says you own it already. Try Restore purchase.'; }
      return 'The purchase did not go through. Please try again.';
    } finally { this.busy = false; }
  }
  async restore(): Promise<string> {
    if (!this.store) return 'This build already has the full game.';
    try {
      await NativePurchases.restorePurchases();
      await this.refresh();
      return this.bought ? 'Full version restored.' : 'No full version purchase found on this Google account.';
    } catch { return 'Could not reach Google Play. Check your connection and try again.'; }
  }
  setDebug(m: LicenseDebug) { this.debug = m; store.set(DEBUG_KEY, m); this.onChange?.(); }
}

export const license = new License();
