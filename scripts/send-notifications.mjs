import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

const serviceAccountRaw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
if (!serviceAccountRaw) {
  throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not set');
}

const serviceAccount = JSON.parse(serviceAccountRaw);
const appId = process.env.APP_ID || 'golf-schedule-app';

initializeApp({
  credential: cert(serviceAccount),
});

const db = getFirestore();
const messaging = getMessaging();

const DEFAULT_DAY_TYPES = [
  { id: 'mon1', label: '月曜日 17:00-18:30', dayOfWeek: 1, isVoteable: true },
  { id: 'mon2', label: '月曜日 20:00-21:30', dayOfWeek: 1, isVoteable: true },
  { id: 'tue1', label: '火曜日 17:00-18:30', dayOfWeek: 2, isVoteable: true },
  { id: 'thu_short', label: '木曜日 17:30- ショートコース', dayOfWeek: 4, isVoteable: false },
  { id: 'thu1', label: '木曜日 20:00-21:30', dayOfWeek: 4, isVoteable: true },
  { id: 'fri1', label: '金曜日 17:00-18:30', dayOfWeek: 5, isVoteable: true },
  { id: 'sat1', label: '土曜日 9:30-11:00', dayOfWeek: 6, isVoteable: true },
  { id: 'sat2', label: '土曜日 18:30-20:00', dayOfWeek: 6, isVoteable: true },
];

// 日本時間（JST）で「翌日」の日付情報を取得
function getTomorrowJstInfo() {
  const nowJst = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Tokyo' }));
  const tomorrow = new Date(nowJst.getFullYear(), nowJst.getMonth(), nowJst.getDate() + 1);

  const yyyy = tomorrow.getFullYear();
  const mm = String(tomorrow.getMonth() + 1).padStart(2, '0');
  const dd = String(tomorrow.getDate()).padStart(2, '0');

  return {
    dateStr: `${yyyy}-${mm}-${dd}`,
    monthStr: `${yyyy}-${mm}`,
    dayOfWeek: tomorrow.getDay(),
  };
}

async function run() {
  const baseColPath = `artifacts/${appId}/public/data`;
  const { dateStr: tomorrowStr, monthStr: tomorrowMonthStr, dayOfWeek: tomorrowDayOfWeek } = getTomorrowJstInfo();

  // 1. 定期練習枠（dayTypes）の取得
  const dayTypesSnap = await db.doc(`artifacts/${appId}/public/data/settings/dayTypes`).get();
  const dayTypes = dayTypesSnap.exists && Array.isArray(dayTypesSnap.data()?.list)
    ? dayTypesSnap.data().list
    : DEFAULT_DAY_TYPES;

  // 翌日の曜日に該当する投票対象枠
  const matchingDayTypes = dayTypes.filter(
    (dt) => dt.dayOfWeek === tomorrowDayOfWeek && dt.isVoteable
  );
  if (matchingDayTypes.length === 0) {
    console.log(`No voteable dayTypes for ${tomorrowStr} (dow=${tomorrowDayOfWeek}).`);
    return;
  }

  // 2. 長期休み（holidays）の確認
  const holidaysSnap = await db.collection(`${baseColPath}/holidays`).get();
  const isHoliday = holidaysSnap.docs.some((doc) => {
    const h = doc.data();
    return h.start && h.end && tomorrowStr >= h.start && tomorrowStr <= h.end;
  });
  if (isHoliday) {
    console.log(`${tomorrowStr} is inside a holiday period. Skipping mandatory notifications.`);
    return;
  }

  // 3. ユーザー（fcmToken保持者）と義務日投票（votes）の取得
  const [usersSnap, votesSnap] = await Promise.all([
    db.collection(`${baseColPath}/users`).get(),
    db.collection(`${baseColPath}/votes`).get(),
  ]);

  const votesByUserId = {};
  votesSnap.forEach((doc) => {
    votesByUserId[doc.id] = doc.data();
  });

  const matchingTypeIds = new Set(matchingDayTypes.map((dt) => dt.id));
  const typeLabelById = Object.fromEntries(matchingDayTypes.map((dt) => [dt.id, dt.label]));

  for (const userDoc of usersSnap.docs) {
    const user = userDoc.data();
    if (user.role === 'admin' || !user.fcmToken) continue;

    const userVotes = votesByUserId[user.id] || {};
    const votedTypeId = userVotes[tomorrowMonthStr];

    if (votedTypeId && matchingTypeIds.has(votedTypeId)) {
      const slotLabel = typeLabelById[votedTypeId] || '練習枠';
      try {
        await messaging.send({
          token: user.fcmToken,
          notification: {
            title: 'ゴルフ部 義務日のお知らせ',
            body: `明日（${tomorrowStr}）はあなたの義務日（${slotLabel}）です。`,
          },
          webpush: {
            notification: {
              icon: './icon.png',
            },
          },
        });
        console.log(`Sent notification to ${user.id} (${tomorrowStr}, ${slotLabel})`);
      } catch (err) {
        console.error(`Failed to send notification to ${user.id}:`, err.message);
      }
    }
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
