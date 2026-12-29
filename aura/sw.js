/*
 * Aura's service worker: shows call notifications from web push (Firebase Cloud Messaging; on
 * iPhone, Safari's web push for Aura added to the home screen) and opens Aura when one is tapped.
 * The push data is what the call functions send to Android too (type, callId, names).
 */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

const visibleClient = async () =>
  (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).find((c) => c.visibilityState === "visible");

self.addEventListener("push", (event) => {
  event.waitUntil((async () => {
    let msg = {};
    try { msg = event.data ? event.data.json() : {}; } catch { /* not JSON */ }
    const d = msg.data || {};
    const tag = d.callId || "aura";
    const video = d.callType === "VIDEO";
    if (d.type === "INCOMING_CALL" || d.type === "INCOMING_GROUP_CALL") {
      // The open app rings by itself.
      if (await visibleClient()) return;
      const who = d.callerDisplayName || "Someone";
      const title = d.type === "INCOMING_GROUP_CALL" ? `${d.groupName || who}: group ${video ? "video" : "audio"} call` : `${who} is calling`;
      const body = d.type === "INCOMING_GROUP_CALL" && d.others ? `With ${d.others}. Tap to answer in Aura.` : `${video ? "Video" : "Audio"} call · tap to answer in Aura`;
      await self.registration.showNotification(title, { body, tag, renotify: true, requireInteraction: true, icon: "icons/icon-192.png", data: { callId: d.callId } });
    } else if (d.type === "GROUP_CALL_MISSED") {
      await self.registration.showNotification(`Missed group call from ${d.callerDisplayName || "someone"}`, { body: "It's still going: tap to join.", tag, icon: "icons/icon-192.png" });
    } else if (d.type === "CALL_CANCELLED") {
      const ringing = await self.registration.getNotifications({ tag });
      ringing.forEach((n) => n.close());
      if (ringing.length && !(await visibleClient())) {
        await self.registration.showNotification("Missed call", { body: ringing[0].title.replace(" is calling", ""), tag, icon: "icons/icon-192.png" });
      }
    } else if (d.type === "NEW_DEVICE") {
      // Someone signed in on another device: shown even with Aura open (it may not be them).
      await self.registration.showNotification(d.title || "New device signed in to your Aura account",
        { body: d.body || d.name || "", tag: "new-device", renotify: true, icon: "icons/icon-192.png" });
    } else if (msg.notification) {
      await self.registration.showNotification(msg.notification.title || "Aura", { body: msg.notification.body || "", icon: "icons/icon-192.png" });
    }
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (all.length) return all[0].focus();
    return self.clients.openWindow(self.registration.scope);
  })());
});
