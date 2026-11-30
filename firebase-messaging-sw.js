importScripts('https://www.gstatic.com/firebasejs/11.6.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/11.6.1/firebase-messaging-compat.js');

firebase.initializeApp({
    apiKey: "AIzaSyDoqNZRmnhlobhz2bS0bj0FLPJMD1Po094",
    authDomain: "golf-schedule-35a65.firebaseapp.com",
    projectId: "golf-schedule-35a65",
    storageBucket: "golf-schedule-35a65.firebasestorage.app",
    messagingSenderId: "131717536313",
    appId: "1:131717536313:web:9be040468bd1bf961b4be8"
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
    const title = payload.notification?.title || 'ゴルフ部 義務日のお知らせ';
    const options = {
        body: payload.notification?.body || '明日は義務日です。',
        icon: './icon.png'
    };
    self.registration.showNotification(title, options);
});
