// Desktop notifications for direct messages, @mentions and waves that arrive
// while the office is in a background tab. Off until you turn them on.

const KEY = "cw.notify";

export const notifySupported = () => typeof window !== "undefined" && "Notification" in window;

export function notifyOn(): boolean {
  return notifySupported() && Notification.permission === "granted" && localStorage.getItem(KEY) === "1";
}

/** Turns notifications on (asking the browser if needed) or off. Returns the new state. */
export async function setNotify(on: boolean): Promise<boolean> {
  if (!notifySupported()) return false;
  if (on && Notification.permission !== "granted") {
    if ((await Notification.requestPermission()) !== "granted") return false;
  }
  localStorage.setItem(KEY, on ? "1" : "0");
  return on;
}

/** Shows a notification if they're on and the office isn't the tab in front. */
export function desktopNotify(title: string, body: string, onClick?: () => void) {
  if (!notifyOn() || !document.hidden) return;
  try {
    const n = new Notification(title, { body, icon: "/favicon.ico", tag: "cw:" + title });
    n.onclick = () => {
      window.focus();
      onClick?.();
      n.close();
    };
  } catch {
    // some browsers only allow notifications from a service worker
  }
}
