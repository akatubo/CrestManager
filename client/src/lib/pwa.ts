import { useSyncExternalStore } from "react";
import { apiRequest, queryClient } from "@/lib/queryClient";

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
type State = { online: boolean; installed: boolean; canPrompt: boolean; updateReady: boolean };

const standalone = () =>
  matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

export const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const isPhone = isIos || /Android/.test(navigator.userAgent);

let state: State = { online: navigator.onLine, installed: standalone(), canPrompt: false, updateReady: false };
let installPrompt: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const update = (next: Partial<State>) => {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
};

export const useAppState = () =>
  useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => state);

/** Shows the browser's own install question. */
export async function install() {
  const prompt = installPrompt;
  if (!prompt) return;
  installPrompt = null; // a prompt can only be used once
  update({ canPrompt: false });
  await prompt.prompt();
  if ((await prompt.userChoice).outcome === "accepted") update({ installed: true });
}

/** Has a newer version been published since this page was opened? */
async function checkForUpdate() {
  const script = document.querySelector<HTMLScriptElement>('script[type="module"][src^="/assets/"]')?.getAttribute("src");
  if (!script) return;
  try {
    const page = await fetch("/", { cache: "no-store" });
    if (page.ok && !(await page.text()).includes(script)) update({ updateReady: true });
  } catch {
    // Offline: check again next time.
  }
}

const REFRESH_AFTER_MS = 60 * 1000;

/** Call once, before the app renders, so no browser event is missed. See also lib/freshness.ts. */
export function startPwa(openNotifications: () => void) {
  addEventListener("online", () => { update({ online: true }); void queryClient.invalidateQueries(); });
  addEventListener("offline", () => update({ online: false }));
  addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event as InstallPrompt;
    update({ canPrompt: true });
  });
  addEventListener("appinstalled", () => update({ installed: true, canPrompt: false }));

  // An installed app has no reload button, so refresh when someone comes back.
  let hiddenAt = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (!hiddenAt || Date.now() - hiddenAt < REFRESH_AFTER_MS) return;
    void queryClient.invalidateQueries();
    void checkForUpdate();
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch((error) => console.error("Offline support unavailable:", error));
    navigator.serviceWorker.addEventListener("message", (event) => {
      void queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
      if (event.data?.type === "open-notifications") openNotifications();
    });
  }
}

// ------------------------------------------------------------
// Phone notifications
// ------------------------------------------------------------

export const pushSupported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const currentSubscription = async () =>
  pushSupported ? (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()) ?? null : null;

const save = (subscription: PushSubscription) => {
  const { endpoint, keys } = subscription.toJSON();
  return apiRequest("POST", "/api/push/subscriptions", { endpoint, keys });
};

export const pushIsOn = async () => pushSupported && Notification.permission === "granted" && !!(await currentSubscription());

export async function turnOnPush(publicKey: string) {
  if ((await Notification.requestPermission()) !== "granted") {
    throw new Error("Notifications are blocked. Allow them for CrestManager in your phone or browser settings, then try again.");
  }
  const { pushManager } = await navigator.serviceWorker.ready;
  await (await pushManager.getSubscription())?.unsubscribe();
  const subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
  try {
    await save(subscription);
  } catch (error) {
    await subscription.unsubscribe();
    throw error;
  }
}

/** Also used when signing out, so the next person doesn't get these alerts. */
export async function turnOffPush() {
  const subscription = await currentSubscription();
  if (!subscription) return;
  try {
    await apiRequest("DELETE", "/api/push/subscriptions", { endpoint: subscription.endpoint });
  } finally {
    await subscription.unsubscribe();
  }
}

/** Keeps this device tied to whoever is signed in now. */
export async function syncPush() {
  const subscription = await currentSubscription();
  if (subscription) await save(subscription);
}
