// Opens a web link outside the game: system browser on Android, Steam overlay or browser on desktop, new tab on the web.
import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';

export const BOOK_URL = 'https://www.amazon.com/Couch-Potato-Chaos-Erik-Rounds-ebook/dp/B07FDTPN2R';

export function openExternal(url: string) {
  if (Capacitor.isNativePlatform()) { Browser.open({ url }).catch(() => window.open(url, '_system')); return; }
  window.open(url, '_blank', 'noopener'); // the desktop app hands this to Steam's overlay or the default browser
}
