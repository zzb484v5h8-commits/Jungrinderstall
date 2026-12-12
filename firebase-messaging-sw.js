/* Service Worker für die Erinnerungen des Jungrinderstalls (Firebase Cloud Messaging) */
importScripts('https://www.gstatic.com/firebasejs/13.5.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/13.5.0/firebase-messaging-compat.js');
firebase.initializeApp({
  apiKey: "AIzaSyDO33RDe_pvLImQqjwEd3G_udiWP3YBbzU",
  authDomain: "jungrinderstall.firebaseapp.com",
  projectId: "jungrinderstall",
  storageBucket: "jungrinderstall.firebasestorage.app",
  messagingSenderId: "97004943703",
  appId: "1:97004943703:web:4f23ff7084ba165c946612"
});
// Nachrichten mit "notification"-Teil zeigt das SDK selbst an; ein Tippen öffnet den Link aus fcmOptions.link.
firebase.messaging();
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
