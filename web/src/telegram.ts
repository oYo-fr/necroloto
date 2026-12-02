/** The parts of Telegram's Mini App SDK (telegram-web-app.js) the app uses. */
interface TelegramWebApp {
  initData: string;
  colorScheme: "light" | "dark";
  ready(): void;
  expand(): void;
  openLink(url: string): void;
  HapticFeedback?: { notificationOccurred(type: "error" | "success" | "warning"): void };
}

declare global {
  interface Window {
    Telegram?: { WebApp: TelegramWebApp };
  }
}

export const tg: TelegramWebApp | undefined = window.Telegram?.WebApp;

export function openLink(url: string) {
  if (tg?.initData) tg.openLink(url);
  else window.open(url, "_blank", "noopener");
}

export function haptic(type: "error" | "success") {
  tg?.HapticFeedback?.notificationOccurred(type);
}
