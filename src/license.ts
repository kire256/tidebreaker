// Full version (Android only): one non-consumable Google Play product unlocks every operation after the first.
// Web and Windows builds are the full game, except the demo editions (Steam / itch.io desktop demo, itch.io browser demo). No ads, no consumables.
import { Capacitor } from '@capacitor/core';
import { NativePurchases, PURCHASE_TYPE } from '@capgo/native-purchases';
import { store } from './util';
import { desktop } from './display';
import { openExternal } from './links';

export const FULL_PRODUCT_ID = 'tidebreaker_full';
const KEY = 'tidebreaker.full', DEBUG_KEY = 'tidebreaker.fullDebug', ACCESS_KEY = 'tidebreaker.access';
// SHA-256 of the access code for store reviewers (capital letters and digits only, no dashes). The code itself is never
// written in the source or the game. To change it, replace the hash: devices that used the old code lock again.
const ACCESS_HASH = '8c9b06a5402c03c62eabacf5bd628a6b8bd56c53a091fb0fa431f3be09915c56';
// Which edition this is. Desktop builds say so in edition.json; a web build can be made a demo at build time
// (VITE_TB_EDITION=demo, VITE_TB_STORE=itch, VITE_TB_STORE_URL=<full game page>), used for the itch.io browser demo.
const env = import.meta.env;
const edition: { edition: 'full' | 'demo'; store?: string; storeUrl?: string } | undefined = desktop?.edition
  ?? (env.VITE_TB_EDITION === 'demo' ? { edition: 'demo', store: env.VITE_TB_STORE || 'itch', storeUrl: env.VITE_TB_STORE_URL || '' } : undefined);

export type LicenseDebug = 'auto' | 'free' | 'full';

class License {
  /** true where purchases exist at all (the Android app) */
  readonly store = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  /** a free demo build (Steam or itch.io desktop demo, or the itch.io browser demo): operation 1 only, with a link to the full game */
  readonly demo = edition?.edition === 'demo';
  /** where the full game is sold, for the demo's call to action */
  readonly storeName = edition?.store === 'itch' ? 'itch.io' : 'Steam';
  private bought = store.get(KEY, '') === '1';
  price = '';
  busy = false;
  /** opened with the access code: every operation can be picked, also without winning the one before */
  access = this.store && store.get(ACCESS_KEY) === ACCESS_HASH;
  /** Debug panel override; only test builds have it, and public builds ignore a value left by an older version */
  debug: LicenseDebug = __TEST_BUILD__ ? (store.get(DEBUG_KEY, 'auto') as LicenseDebug) || 'auto' : 'auto';
  onChange: (() => void) | null = null;

  /** the whole game is available */
  get full() {
    if (this.debug !== 'auto') return this.debug === 'full';
    if (this.demo) return false;
    return !this.store || this.bought || this.access;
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
    if (this.demo) {
      if (desktop?.openStore) desktop.openStore(); else if (edition?.storeUrl) openExternal(edition.storeUrl);
      return `Opening the Tidebreaker page on ${this.storeName}.`;
    }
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
  /** try an access code (Android app only); true if it opened the full game */
  async enterCode(code: string): Promise<boolean> {
    if (!this.store) return false;
    const plain = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(plain));
    if (Array.from(new Uint8Array(sum), (b) => b.toString(16).padStart(2, '0')).join('') !== ACCESS_HASH) return false;
    this.access = true; store.set(ACCESS_KEY, ACCESS_HASH); this.onChange?.();
    return true;
  }
  setDebug(m: LicenseDebug) { this.debug = m; store.set(DEBUG_KEY, m); this.onChange?.(); }
}

export const license = new License();
