/*
 * Aura's service worker: shows call notifications from web push (Firebase Cloud Messaging; on
 * iPhone, Safari's web push for Aura added to the home screen) and opens Aura when one is tapped.
 * The push data is what the call functions send to Android too (type, callId, names).
 */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

const visibleClient = async () =>
  (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).find((c) => c.visibilityState === "visible");

/**
 * iPhone (and Chrome) require every push to show a notification: a web app that receives pushes
 * without showing one is soon cut off from them by iOS, and then calls stop arriving at all
 * (also on a locked phone). So a push with nothing to show (Aura is open and rings by itself, a
 * call that ended with nothing ringing) still shows one, closed again at once.
 */
async function nothingToShow() {
  const tag = "aura-quiet";
  await self.registration.showNotification("Aura", { body: "", tag, silent: true });
  (await self.registration.getNotifications({ tag })).forEach((n) => n.close());
}

self.addEventListener("push", (event) => {
  event.waitUntil((async () => {
    let msg = {};
    try { msg = event.data ? event.data.json() : {}; } catch { /* not JSON */ }
    const d = msg.data || {};
    const tag = d.callId || "aura";
    const video = d.callType === "VIDEO";
    if (d.type === "INCOMING_CALL" || d.type === "INCOMING_GROUP_CALL") {
      // The open app rings by itself.
      if (await visibleClient()) return nothingToShow();
      const who = d.callerDisplayName || "Someone";
      const title = d.type === "INCOMING_GROUP_CALL" ? `${d.groupName || who}: group ${video ? "video" : "audio"} call` : `${who} is calling`;
      const body = d.type === "INCOMING_GROUP_CALL" && d.others ? `With ${d.others}. Tap to answer in Aura.` : `${video ? "Video" : "Audio"} call · tap to answer in Aura`;
      // The call goes with the notification: tapping it shows the call at once, before Aura
      // has reconnected (that took seconds on iPhone, with only the contacts list on screen).
      const ring = { type: d.type, callId: d.callId, caller: d.callerUsername, name: who, callType: d.callType,
                     groupName: d.groupName || "", others: d.others || "", ring: Number(d.ring || 0), at: Date.now() };
      // Shown again every few seconds while it rings (data.repeat, web devices only): each one
      // under a new tag, replacing the last, so the phone plays its sound and vibrates again
      // (a website can't play a ringtone).
      const shown = await self.registration.getNotifications();
      shown.filter((n) => n.data && n.data.callId === d.callId).forEach((n) => n.close());
      await self.registration.showNotification(title, { body, tag: `${tag}#${d.repeat || 0}`, renotify: true, silent: false,
        requireInteraction: true, vibrate: [400, 200, 400, 200, 400], icon: "icons/icon-192.png", data: { callId: d.callId, ring } });
    } else if (d.type === "GROUP_CALL_MISSED") {
      await self.registration.showNotification(`Missed group call from ${d.callerDisplayName || "someone"}`, { body: "It's still going: tap to join.", tag, icon: "icons/icon-192.png" });
    } else if (d.type === "CALL_CANCELLED") {
      const ringing = (await self.registration.getNotifications()).filter((n) => n.data && n.data.callId === d.callId);
      ringing.forEach((n) => n.close());
      if (ringing.length && !(await visibleClient())) {
        await self.registration.showNotification("Missed call", { body: ringing[0].title.replace(" is calling", ""), tag, icon: "icons/icon-192.png" });
      } else await nothingToShow();
    } else if (d.type === "NEW_DEVICE") {
      // Someone signed in on another device: shown even with Aura open (it may not be them).
      await self.registration.showNotification(d.title || "New device signed in to your Aura account",
        { body: d.body || d.name || "", tag: "new-device", renotify: true, icon: "icons/icon-192.png" });
    } else if (msg.notification) {
      await self.registration.showNotification(msg.notification.title || "Aura", { body: msg.notification.body || "", icon: "icons/icon-192.png" });
    } else await nothingToShow();
  })());
});

/** A ringing call's notification is only worth showing as a call for a minute (callers give up then). */
const RING_FOR_MS = 60 * 1000;

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const ring = event.notification.data && event.notification.data.ring;
  const fresh = ring && Date.now() - ring.at < RING_FOR_MS ? ring : null;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (all.length) {
      if (fresh) all[0].postMessage({ auraRing: fresh });
      return all[0].focus();
    }
    // Not open: the call goes in the address (Aura reads and removes it at start).
    const url = new URL(self.registration.scope);
    if (fresh) url.searchParams.set("ring", JSON.stringify(fresh));
    return self.clients.openWindow(url.href);
  })());
});
