/**
 * Ari Delivery – גיבוי הזמנות לטבלה + מייל + סטטוס משלוח
 *
 * מדביקים את הקוד הזה ב-Apps Script של גיליון Google Sheets
 * (בגיליון: תוספים ← Apps Script), ופורסים כ-Web App.
 *  - כל הזמנה מהאתר נוספת כשורה בגיליון ונשלחת למייל של בעל הגיליון.
 *  - דף המנהל (admin.html) מציג את ההזמנות ומעדכן סטטוס (נאסף / נמסר).
 *  - הלקוח רואה את הסטטוס תחת "ההזמנות שלי".
 */

// לאן לשלוח את המייל. ריק = לחשבון הגוגל שפרס את הסקריפט.
const NOTIFY_EMAIL = "";

// גרסת הקוד – מופיעה בבדיקת הכתובת, כדי לדעת שהפריסה באמת עודכנה
const CODE_VERSION = "2026-12-23a";

// התראות לאייפון דרך אפליקציית Pushover (הכי אמין – עם צלצול חירום ו"קיבלתי" ישר מההתראה).
// מדביקים כאן את שני המפתחות מ-pushover.net. לא לשמור אותם באתר (הקוד באתר גלוי לכולם).
const PUSHOVER_TOKEN = "";   // API Token של האפליקציה "Ari Delivery" (מתחיל ב-a)
const PUSHOVER_USER = "";    // Your User Key – מופיע בעמוד הראשי אחרי התחברות (מתחיל ב-u)

// גיבוי ישן: ntfy בחינם. משמש רק אם אין מפתחות Pushover. (בחינם הוא נחסם הרבה פעמים מגוגל)
const NTFY_TOPIC = "";   // כבוי: לא בשימוש. (היה נושא ציבורי באינטרנט שבו נשלחו פרטי הזמנות)

// סיסמה לדף המנהל – עדיף לשמור ב"מאפייני סקריפט" (ראו למעלה) כדי שלא תימחק בהדבקת קוד.
// בחרו סיסמה משלכם (אותיות ומספרים, לפחות 6 תווים).
// אותה סיסמה מקלידים פעם אחת בדף המנהל.
const ADMIN_PASSWORD = "";

// סודות: עדיף לשמור ב"מאפייני סקריפט" (הגדרות פרויקט) – הם לא נמחקים כשמדביקים קוד חדש.
// אם יש שם ערך (ADMIN_PASSWORD / NOTIFY_EMAIL / PUSHOVER_TOKEN / PUSHOVER_USER) הוא גובר על הקבוע שלמעלה.
function secret(k, fb) { return String(PropertiesService.getScriptProperties().getProperty(k) || fb || "").trim(); }
function pushTok() { return secret("PUSHOVER_TOKEN", PUSHOVER_TOKEN); }
function pushUsr() { return secret("PUSHOVER_USER", PUSHOVER_USER); }

const STATUSES = ["חדשה", "נאסף", "נמסר", "לא פנוי", "אושרה", "בוטלה"];   // "אושרה" = ארי לחץ "קיבלתי" · "בוטלה" = הלקוח ביטל
const CLOSED = ["נמסר", "לא פנוי", "בוטלה"];      // הזמנות סגורות – מוצגות בדף המנהל עד CLOSED_DAYS ימים אחורה
const CLOSED_DAYS = 180;
const HEADERS = [
  "תאריך", "שעה", "מס' הזמנה", "לקוח", "מקבל", "יעד", "כתובת מסירה",
  "טלפון מקבל", "מה", "מתי", "תשלום", "מחיר", "הערות", "כתובת איסוף", "טלפון איסוף", "סטטוס", "קוד לקוח", "שולם",
  "זמן הגעה", "זמני סטטוס", "קבלה", "מייל",
];
const COL = { date: 1, time: 2, no: 3, customer: 4, recipient: 5, dest: 6, address: 7, phone: 8,
  item: 9, when: 10, pay: 11, price: 12, notes: 13, pickup: 14, pickupPhone: 15, status: 16, code: 17, paid: 18, eta: 19, steps: 20, receipt: 21, email: 22 };
const okEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || "").trim()) ? String(e).trim().slice(0, 120) : "";

/* ---------- קבלת הזמנה חדשה / עדכון סטטוס ---------- */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try { lock.waitLock(15000); } catch (lockErr) { return json({ ok: false, busy: true, error: "השרת עסוק, נסו שוב" }); }   // במקום דף שגיאה של גוגל – תשובה מסודרת (הלקוח עובר לגיבוי)
  try {
    const q = (e && e.parameter) || {};
    if (q.action === "ack") return json(ackOrder(q));               // אישור התראת חירום ב-Pushover
    if (q.action === "mpaid") return json(onlinePaid(q, e.postData && e.postData.contents));   // מורנינג: התשלום עבר
    const o = JSON.parse(e.postData.contents);
    if (o && o.action === "setStatus") return setStatus(o);
    if (o && o.action === "cancelOrder") return cancelOrder(o);
    if (o && o.action === "customerEdit") return customerEdit(o);
    if (o && o.action === "setNear") return setNear(o);
    if (o && o.action === "setMsg") return setMsg(o);
    if (o && o.action === "setDoneTime") return setDoneTime(o);
    if (o && o.action === "setAvailability") return setAvailability(o);
    if (o && o.action === "setNotice") return setNotice(o);
    if (o && o.action === "setPaid") return setPaid(o);
    if (o && o.action === "editOrder") return editOrder(o);
    if (o && o.action === "receipt") return makeReceipt(o);
    if (o && o.action === "groupReceipt") return makeGroupReceipt(o);
    if (o && o.action === "deleteOrder") return deleteOrder(o);
    if (o && o.action === "saveCustomer") return saveCustomer(o);
    if (o && o.action === "deleteCustomer") return deleteCustomer(o);
    if (!o || !o.no || !o.message) return json({ ok: false, error: "bad request" });

    const sheet = getSheet();
    // אותו מספר כבר קיים: אם זו אותה הזמנה (שליחה חוזרת) – לא לשמור פעמיים.
    // אם זו הזמנה אחרת שנשלחה באותה שנייה בדיוק – נותנים לה מספר חדש, כדי ששום הזמנה לא תלך לאיבוד.
    let hit = findRow(sheet, o.no);
    if (hit) {
      const r = sheet.getRange(hit, 1, 1, HEADERS.length).getDisplayValues()[0];
      const same = r[COL.phone - 1] === clean(o.recipientPhone) && r[COL.recipient - 1] === clean(o.recipient);
      if (same && o.payOnline && r[COL.status - 1] === PENDING_PAY) {    // ניסיון תשלום נוסף לאותה הזמנה
        try { return json({ ok: true, no: o.no, ct: cancelToken(o.no), payUrl: createPayForm(o) }); }
        catch (payErr) { return json({ ok: false, payError: true, error: "התשלום באתר לא זמין כרגע: " + payErr.message }); }
      }
      if (same) return json({ ok: true, duplicate: true, no: o.no, ct: cancelToken(o.no) });
      const base = o.no;
      for (let k = 0; hit && k < 26; k++) { o.no = base + "abcdefghijklmnopqrstuvwxyz"[k]; hit = findRow(sheet, o.no); }
      o.message = String(o.message).split(base).join(o.no);
    }
    if (isDeleted(o.no)) return json({ ok: true, deleted: true });       // הזמנה שנמחקה – לא להחזיר אותה
    if (tooMany()) return json({ ok: false, error: "יותר מדי הזמנות בזמן קצר" });   // הגנה מהצפה – הלקוח עובר לווצאפ

    const online = !!o.payOnline;                 // לקוח מזדמן שמשלם באתר: נשמר "ממתין לתשלום", בלי התראה לארי
    const t = o.time ? new Date(o.time) : new Date();
    const tz = Session.getScriptTimeZone();
    sheet.appendRow([
      Utilities.formatDate(t, tz, "dd/MM/yyyy"), Utilities.formatDate(t, tz, "HH:mm"),
      "'" + o.no, clean(o.customer), clean(o.recipient), clean(o.dest), clean(o.address),
      "'" + clean(o.recipientPhone), clean(o.item), clean(o.when), clean(o.pay),
      typeof o.price === "number" ? o.price : clean(o.price), clean(o.notes),
      clean(o.pickup), "'" + clean(o.pickupPhone), online ? PENDING_PAY : STATUSES[0], clean(o.code), "לא",
      "", "", "", okEmail(o.email),          // זמן הגעה | זמני סטטוס | קבלה | מייל – בשורה אחת, בלי קריאה נוספת לגיליון
    ]);
    try { if (o.recip && !online) upsertRecipient(clean(o.code), o.recip); } catch (rErr) {}   // תקלה בשמירת המקבל לא מבטלת את ההזמנה
    if (online) {
      try {
        const url = createPayForm(o);
        PropertiesService.getScriptProperties().setProperty("PEND_" + o.no, JSON.stringify(o).slice(0, 8500));
        return json({ ok: true, no: o.no, ct: cancelToken(o.no), payUrl: url });
      } catch (payErr) {
        const r = findRow(sheet, o.no); if (r) sheet.deleteRow(r);
        return json({ ok: false, payError: true, error: "התשלום באתר לא זמין כרגע: " + payErr.message });
      }
    }
    const newRow = sheet.getLastRow();
    SpreadsheetApp.flush();
    bumpOrd();                   // הלקוח והמנהל רואים את ההזמנה מיד (מנקה מטמון קריאה)
    lock.releaseLock();          // ההזמנה שמורה – משחררים את הנעילה לפני ההתראות כדי שלא יחסמו הזמנות ופעולות אחרות
    try { addStatusDropdown(sheet, newRow); } catch (dErr) {}   // תפריט הסטטוס בגיליון – קוסמטי, לא עוצר את ההזמנה ולא מחזיק את הנעילה

    // התראה לאייפון – תקלה בהתראה לא מבטלת את ההזמנה
    try { notifyPhone(o); } catch (nErr) {}

    // ההזמנה כבר שמורה בטבלה – תקלה במייל לא מבטלת אותה
    try {
      const to = secret("NOTIFY_EMAIL", NOTIFY_EMAIL) || Session.getEffectiveUser().getEmail();
      MailApp.sendEmail({
        to: to,
        subject: (o.resync ? "🔁 הזמנה שלא נקלטה (נשלחה שוב) #" : "🚙 הזמנה חדשה #") + o.no + " – " + clean(o.customer) + " ← " + clean(o.dest),
        body: String(o.message).replace(/\*/g, ""),
      });
    } catch (mailErr) {
      return json({ ok: true, saved: true, mailError: String(mailErr), no: o.no, ct: cancelToken(o.no) });
    }
    return json({ ok: true, no: o.no, ct: cancelToken(o.no) });
  } catch (err) {
    return json({ ok: false, error: String(err) });
  } finally {
    bumpOrd();
    lock.releaseLock();
  }
}

// הגנה מהצפה (הכתובת של גוגל ציבורית): עד 40 הזמנות חדשות ב-10 דקות מכל המקורות ביחד
function tooMany() {
  try {
    const c = CacheService.getScriptCache(), n = Number(c.get("ordersBurst") || 0);
    if (n >= 40) return true;
    c.put("ordersBurst", String(n + 1), 600);
  } catch (e) {}
  return false;
}

/* ---------- ביטול הזמנה על ידי הלקוח – רק לפני שארי אישר ----------
   כל הזמנה מקבלת "קוד ביטול" סודי שנשמר רק בטלפון של מי ששלח אותה, כך שאי אפשר לבטל הזמנה של מישהו אחר. */
function cancelToken(no) {
  try {                                   // תקלה כאן לא תפיל הזמנה – פשוט לא יהיה כפתור ביטול
    const sig = Utilities.computeHmacSha256Signature("cancel:" + String(no), ackSecret());
    return Utilities.base64EncodeWebSafe(sig).replace(/=+$/, "").slice(0, 20);
  } catch (e) { return ""; }
}
function cancelOrder(o) {
  const no = str(o.no, 30);
  const tok = cancelToken(no);
  if (!no || !tok || String(o.t || "") !== tok) return json({ ok: false, error: "קוד ביטול לא תקין" });
  const sheet = getSheet();
  const row = findRow(sheet, no);
  if (!row) return json({ ok: false, error: "ההזמנה לא נמצאה" });
  const cur = sheet.getRange(row, COL.status).getDisplayValue();
  if (cur === "בוטלה") return json({ ok: true, already: true });
  if (cur !== STATUSES[0]) return json({ ok: false, error: "כבר בטיפול", status: cur });
  sheet.getRange(row, COL.status).setValue("בוטלה");
  addStatusDropdown(sheet, row);
  const g = c => sheet.getRange(row, c).getDisplayValue();
  const what = g(COL.recipient) + " ← " + g(COL.address) + " · #" + no;
  pushNote("❌ הזמנה בוטלה – " + g(COL.customer), what + "\nהלקוח ביטל לפני שאישרת – לא צריך לצאת.");
  try {
    MailApp.sendEmail({ to: secret("NOTIFY_EMAIL", NOTIFY_EMAIL) || Session.getEffectiveUser().getEmail(),
      subject: "❌ הזמנה בוטלה #" + no + " – " + g(COL.customer), body: what + "\nהלקוח ביטל את ההזמנה לפני שאישרת." });
  } catch (e) {}
  return json({ ok: true });
}

function setStatus(o) {
  if (!checkPassword(o.key)) return json({ ok: false, error: "סיסמה שגויה" });
  if (STATUSES.indexOf(o.status) === -1) return json({ ok: false, error: "סטטוס לא חוקי" });
  const sheet = getSheet();
  const row = findRow(sheet, o.no);
  if (!row) return json({ ok: false, error: "הזמנה לא נמצאה" });
  sheet.getRange(row, COL.status).setValue(o.status);
  addStatusDropdown(sheet, row);            // שורות ישנות – מעדכנים את הרשימה הנפתחת לסטטוסים החדשים
  // שעה משוערת ("16:30"): ב"קיבלתי" = מתי ארי יאסוף, ב"נאסף" = מתי יגיע. שינוי סטטוס בלי שעה מוחק אותה
  if (o.eta !== undefined) sheet.getRange(row, COL.eta).setValue(/^\d{1,2}:\d{2}$/.test(String(o.eta)) ? "'" + o.eta : "");
  else if (o.status !== "נמסר") sheet.getRange(row, COL.eta).setValue("");
  stampStep(sheet, row, o.status);
  // "איך נמסר" (הושאר ליד הדלת / נמסר לשכן…) – נשמר בזמני הסטטוס כ"מסירה …"; חזרה אחורה מוחקת אותו
  const how = o.status === "נמסר" ? str(o.handoff, 40).replace(/\|/g, " ") : "";
  if (how) {
    const cell = sheet.getRange(row, COL.steps), cur = String(cell.getDisplayValue() || "");
    cell.setValue(cur ? cur + "|מסירה " + how : "מסירה " + how);
  }
  return json({ ok: true });
}

// שעה של כל שלב ("אושרה 15:34|נאסף 16:01|נמסר 16:22") – כדי שהלקוח יראה מתי כל דבר קרה.
// חזרה אחורה מוחקת את השלבים שאחרי.
const STEPS = ["אושרה", "נאסף", "נמסר"];
function stampStep(sheet, row, status) {
  try {
    const i = STEPS.indexOf(status);
    const all = String(sheet.getRange(row, COL.steps).getDisplayValue() || "").split("|");
    const keep = all.filter(p => {
      const j = STEPS.indexOf(p.split(" ")[0]);
      return j !== -1 && (i === -1 ? false : j < i);
    });
    if (i !== -1) keep.push(status + " " + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "HH:mm"));
    all.filter(p => p.split(" ")[0] === "הודעה").forEach(p => keep.push(p));   // הודעה מארי נשארת גם אחרי שינוי סטטוס / מסירה
    sheet.getRange(row, COL.steps).setValue(keep.join("|"));
  } catch (e) {}
}

// הודעה מארי ללקוח על הזמנה אחת ("ניסיתי למסור ואין כניסה…") – נשמרת בזמני הסטטוס כ"הודעה …" והלקוח רואה אותה בהזמנה.
// ריקה = מחיקה. היא נשארת גם אחרי שינוי סטטוס ומסירה – מוחקים אותה ידנית (הודעה ריקה).
function setMsg(o) {
  if (!checkPassword(o.key)) return json({ ok: false, error: "סיסמה שגויה" });
  const sheet = getSheet();
  const row = findRow(sheet, o.no);
  if (!row) return json({ ok: false, error: "הזמנה לא נמצאה" });
  const msg = str(o.msg, 200).replace(/[|\r\n]+/g, " ").trim();
  const keep = String(sheet.getRange(row, COL.steps).getDisplayValue() || "").split("|").filter(p => p && p.split(" ")[0] !== "הודעה");
  if (msg) keep.push("הודעה " + msg);
  sheet.getRange(row, COL.steps).setValue(keep.join("|"));
  return json({ ok: true });
}

// שעת המסירה – ארי מתקן ידנית: "16:55" = להציג את השעה הזו, "-" = רק "נמסרה" בלי שעה.
// נשמר בזמני הסטטוס כ"נמסר 16:55*" (כוכבית = נקבע ידנית, מוצג גם ללקוח שמסתירים לו שעות) או "נמסר -"
function setDoneTime(o) {
  if (!checkPassword(o.key)) return json({ ok: false, error: "סיסמה שגויה" });
  const t = String(o.time || "");
  if (t !== "-" && !/^\d{1,2}:\d{2}$/.test(t)) return json({ ok: false, error: "שעה לא תקינה" });
  const sheet = getSheet();
  const row = findRow(sheet, o.no);
  if (!row) return json({ ok: false, error: "הזמנה לא נמצאה" });
  const keep = String(sheet.getRange(row, COL.steps).getDisplayValue() || "").split("|").filter(p => p && p.split(" ")[0] !== "נמסר");
  keep.push("נמסר " + (t === "-" ? "-" : t + "*"));
  sheet.getRange(row, COL.steps).setValue(keep.join("|"));
  return json({ ok: true });
}

// "עוד 5 דק'" – מסמן שארי ממש קרוב (ואם נשלחה שעה – מעדכן גם אותה)
function setNear(o) {
  if (!checkPassword(o.key)) return json({ ok: false, error: "סיסמה שגויה" });
  const sheet = getSheet();
  const row = findRow(sheet, o.no);
  if (!row) return json({ ok: false, error: "הזמנה לא נמצאה" });
  const cur = /^\d{1,2}:\d{2}$/.test(String(o.eta || "")) ? o.eta : sheet.getRange(row, COL.eta).getDisplayValue().replace(/\|.*$/, "");
  sheet.getRange(row, COL.eta).setValue((cur ? "'" + cur : "") + "|קרוב");
  return json({ ok: true });
}

/* ---------- קבלות במורנינג (חשבונית ירוקה) ----------
   המפתחות נשמרים במאפייני הסקריפט (לא בקוד): MORNING_ID, MORNING_SECRET.
   מצב בדיקה (ברירת מחדל): רק תצוגה מקדימה של הקבלה – בלי מספר, בלי דיווח, בלי שליחה ללקוח.
   מעבר לקבלות אמיתיות: מריצים פעם אחת את morningGoLive מהעורך (וחזרה: morningTestMode). */
const MORNING_API = "https://api.greeninvoice.co.il/api/v1";
// בדיקת תשלום באשראי: להריץ מהעורך (▶ testPayment) – יוצר דף תשלום של ₪1 ומדפיס את הקישור או את השגיאה המדויקת
function testPayment() {
  try {
    const url = createPayForm({ no: "TEST-" + Date.now(), price: 1, customer: "בדיקה", pickupPhone: "0500000000", dest: "בדיקה",
      returnUrl: "https://ariadic.github.io/Ariadelivery/" });
    Logger.log("✅ דף התשלום נוצר. לפתוח בטלפון (אפשר לשלם ₪1 לבדיקה):\n" + url);
  } catch (e) { Logger.log("❌ " + e.message); }
}
// אבחון חיבור למורנינג: להריץ מהעורך (▶ morningDiag). מדפיס את התשובה של מורנינג – בלי להדפיס את המפתחות עצמם
function morningDiag() {
  const p = PropertiesService.getScriptProperties();
  const id = String(p.getProperty("MORNING_ID") || ""), sec = String(p.getProperty("MORNING_SECRET") || "");
  const odd = t => /^\s|\s$/.test(t) ? "יש רווח בהתחלה/בסוף" : /^["']|["']$/.test(t) ? "יש מרכאות" : /\n/.test(t) ? "יש ירידת שורה" : "תקין";
  Logger.log("MORNING_ID: " + id.length + " תווים · " + odd(id) + (/^[0-9a-f-]{36}$/i.test(id.trim()) ? " · פורמט נראה נכון" : " · ⚠️ פורמט לא רגיל"));
  Logger.log("MORNING_SECRET: " + sec.length + " תווים · " + odd(sec));
  CacheService.getScriptCache().remove("MORNING_TOKEN");
  [["שרת הזהות החדש (2026)", MORNING_IDP], ["הכתובת הישנה", MORNING_API + "/account/token"]].forEach(([name, url]) => {
    try {
      const t = morningTokenFetch(url, id.trim(), sec.trim());
      Logger.log(name + ": קוד " + t.code + " · " + (t.token ? "✅ התקבל אישור – החיבור עובד" : (t.msg || "(בלי פירוט)")));
    } catch (e) { Logger.log(name + ": " + e.message); }
  });
}
function morningStatus() {
  const p = PropertiesService.getScriptProperties();
  return { keys: !!(p.getProperty("MORNING_ID") && p.getProperty("MORNING_SECRET")), live: p.getProperty("MORNING_LIVE") === "1" };
}
function morningGoLive() { PropertiesService.getScriptProperties().setProperty("MORNING_LIVE", "1"); Logger.log("✅ מעכשיו יוצאות קבלות אמיתיות במורנינג"); }
function morningTestMode() { PropertiesService.getScriptProperties().deleteProperty("MORNING_LIVE"); Logger.log("ℹ️ חזרה למצב בדיקה – רק תצוגה מקדימה"); }
// מאז עדכון התשתית של מורנינג (2026) הטוקן מתקבל משרת הזהות החדש; הכתובת הישנה /account/token מחזירה 404
const MORNING_IDP = "https://api.morning.co/idp/v1/oauth/token";
function morningTokenFetch(url, id, secret) {
  const r = UrlFetchApp.fetch(url, { method: "post", contentType: "application/json", muteHttpExceptions: true, headers: { Accept: "application/json" },
    payload: JSON.stringify({ grant_type: "client_credentials", client_id: id, client_secret: secret, id: id, secret: secret }) });
  let d = {}; try { d = JSON.parse(r.getContentText() || "{}"); } catch (e) {}
  const token = d.accessToken || d.access_token || d.token || "";
  const exp = Number(d.expiresAt || d.expires), ttl = Number(d.expires_in);
  const secs = ttl > 0 ? ttl : exp > 0 ? exp - Date.now() / 1000 : 3000;
  return { code: r.getResponseCode(), token: token, secs: secs, msg: d.errorMessage || d.error_description || d.message || d.error || "" };
}
function morningToken() {
  const cache = CacheService.getScriptCache(), hit = cache.get("MORNING_TOKEN");
  if (hit) return hit;
  const p = PropertiesService.getScriptProperties();
  const id = String(p.getProperty("MORNING_ID") || "").trim(), secret = String(p.getProperty("MORNING_SECRET") || "").trim();
  let t = morningTokenFetch(MORNING_IDP, id, secret);
  if (!t.token) { const old = morningTokenFetch(MORNING_API + "/account/token", id, secret); if (old.token) t = old; }   // גיבוי: הכתובת הישנה
  if (!t.token) throw new Error("ההתחברות למורנינג נכשלה (קוד " + t.code + ") – לבדוק את MORNING_ID / MORNING_SECRET" + (t.msg ? " · " + t.msg : ""));
  cache.put("MORNING_TOKEN", t.token, Math.max(60, Math.min(21600, Math.floor(t.secs - 60))));
  return t.token;
}
function morningCall(path, body) {
  const r = UrlFetchApp.fetch(MORNING_API + path, { method: "post", contentType: "application/json", muteHttpExceptions: true,
    headers: { Authorization: "Bearer " + morningToken() }, payload: JSON.stringify(body) });
  const d = JSON.parse(r.getContentText() || "{}");
  if (r.getResponseCode() >= 300) { Logger.log("מורנינג " + path + " → " + r.getResponseCode() + ": " + r.getContentText().slice(0, 500));
    throw new Error("מורנינג: " + (d.errorMessage || ("שגיאה " + r.getResponseCode()))); }
  return d;
}
// אמצעי תשלום לקבלה: 1 מזומן · 4 העברה בנקאית · 10 אפליקציית תשלום (ביט / פייבוקס)
const PAY_TYPES = { "מזומן": { type: 1 }, "העברה": { type: 4 }, "ביט": { type: 10, appType: 1 }, "פייבוקס": { type: 10, appType: 3 } };
/* ---------- תשלום באתר (לקוחות מזדמנים) – דף התשלום של מורנינג ----------
   1. ההזמנה נשמרת "ממתין לתשלום" (לא מופיעה לארי, בלי התראה)
   2. הלקוח עובר לדף התשלום של מורנינג; הקבלה יוצאת שם אוטומטית
   3. מורנינג מודיעה לנו (notifyUrl) → ההזמנה הופכת "חדשה · שולם" ורק אז ארי מקבל התראה */
const PENDING_PAY = "ממתין לתשלום";
function payToken(no) {
  const sig = Utilities.computeHmacSha256Signature("paid:" + String(no), ackSecret());
  return Utilities.base64EncodeWebSafe(sig).replace(/=+$/, "").slice(0, 24);
}
function createPayForm(o) {
  if (!morningStatus().keys) throw new Error("מורנינג לא מחובר");
  const price = typeof o.price === "number" ? o.price : Number(o.price);
  if (!price) throw new Error("אין מחיר");
  const back = String(o.returnUrl || "").replace(/[?#].*$/, "");
  if (!/^https:\/\//.test(back)) throw new Error("כתובת חזרה לא תקינה");
  const self = ScriptApp.getService().getUrl();
  const name = clean(o.customer).replace(/^לקוח מזדמן – /, "") || "לקוח";
  const d = morningCall("/payments/form", {
    description: "משלוח #" + o.no, type: 400, lang: "he", currency: "ILS", vatType: 0, amount: price, maxPayments: 1,
    client: { name: name, phone: clean(o.pickupPhone), add: false },
    income: [{ description: "משלוח " + clean(o.dest) + " · #" + o.no, quantity: 1, price: price, currency: "ILS", vatType: 0 }],
    successUrl: back + "?paid=" + encodeURIComponent(o.no),
    failureUrl: back + "?payfail=" + encodeURIComponent(o.no),
    notifyUrl: self + "?action=mpaid&no=" + encodeURIComponent(o.no) + "&t=" + payToken(o.no),
    custom: String(o.no),
  });
  if (!d.url) throw new Error("לא התקבל דף תשלום" + (d.errorMessage ? " (" + d.errorMessage + ")" : ""));
  return d.url;
}
function onlinePaid(q, body) {
  const no = str(q.no, 30);
  if (!no || String(q.t || "") !== payToken(no)) return { ok: false, error: "קישור לא תקין" };
  const sheet = getSheet();
  const row = findRow(sheet, no);
  if (!row) return { ok: false, error: "ההזמנה לא נמצאה" };
  if (sheet.getRange(row, COL.status).getDisplayValue() !== PENDING_PAY) return { ok: true, already: true };
  sheet.getRange(row, COL.status).setValue(STATUSES[0]);
  addStatusDropdown(sheet, row);
  sheet.getRange(row, COL.paid).setValue("כן");
  sheet.getRange(row, COL.pay).setValue("שולם באתר ✓");
  // הקבלה שמורנינג הוציאה (אם הגיעה בהודעה)
  try {
    const p = JSON.parse(body || "{}"), doc = p.document || (p.data && p.data.document) || {};
    const num = doc.number || p.documentNumber || "", url = (doc.url && (doc.url.he || doc.url.origin)) || doc.url || "";
    if (num) sheet.getRange(row, COL.receipt).setValue(num + "|" + (typeof url === "string" ? url : ""));
  } catch (e) {}
  // עכשיו – ורק עכשיו – ארי מקבל את ההזמנה
  const props = PropertiesService.getScriptProperties();
  let o = {};
  try { o = JSON.parse(props.getProperty("PEND_" + no) || "{}"); } catch (e) {}
  props.deleteProperty("PEND_" + no);
  o.no = no; o.pay = "שולם באתר ✓";
  try { notifyPhone(o); } catch (e) {}
  try {
    MailApp.sendEmail({ to: secret("NOTIFY_EMAIL", NOTIFY_EMAIL) || Session.getEffectiveUser().getEmail(),
      subject: "🚙 הזמנה חדשה · שולם באתר #" + no + " – " + clean(o.customer) + " ← " + clean(o.dest),
      body: String(o.message || "").replace(/\*/g, "") });
  } catch (e) {}
  return { ok: true };
}

// שם על הקבלה + ח.פ / ע.מ של כל לקוח – נשמרים בשרת (לא רק בדפדפן), כדי שלא ייעלמו בין מכשירים / אחרי ניקוי זיכרון בטלפון
function rcptInfoRead() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty("RCPT_INFO") || "{}"); } catch (e) { return {}; } }
function rcptInfoSave(cust, name, tax) {
  try {
    const key = String(cust || "").slice(0, 80); if (!key) return;
    const t = /^\d{9}$/.test(String(tax || "")) ? String(tax) : "", n = String(name || "").trim().slice(0, 80);
    const m = rcptInfoRead(); delete m[key];
    if (t || n) m[key] = { n: n, t: t };
    let ks = Object.keys(m); while (ks.length > 120 || JSON.stringify(m).length > 8000) { delete m[ks.shift()]; }   // מגבלת גודל של מאפייני סקריפט
    PropertiesService.getScriptProperties().setProperty("RCPT_INFO", JSON.stringify(m));
  } catch (e) {}
}
function makeReceipt(o) {
  if (!checkPassword(o.key)) return json({ ok: false, error: "סיסמה שגויה" });
  const ms = morningStatus();
  if (!ms.keys) return json({ ok: false, error: "מורנינג לא מחובר – חסרים MORNING_ID / MORNING_SECRET במאפייני הסקריפט" });
  const sheet = getSheet();
  const row = findRow(sheet, o.no);
  if (!row) return json({ ok: false, error: "הזמנה לא נמצאה" });
  const g = c => sheet.getRange(row, c).getDisplayValue();
  rcptInfoSave(g(COL.customer), o.name, o.taxId);
  if (ms.live && g(COL.receipt)) return json({ ok: false, error: "כבר יצאה קבלה להזמנה הזו: " + g(COL.receipt).split("|")[0] });
  const price = Number(String(g(COL.price)).replace(/[^\d.]/g, ""));
  if (!price) return json({ ok: false, error: "אין מחיר בהזמנה – אי אפשר להוציא קבלה" });
  const pm = PAY_TYPES[o.method] || PAY_TYPES["מזומן"];
  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");
  const email = okEmail(o.email) || okEmail(g(COL.email));   // מהחלון "שולם", ואם אין – מהמייל שהלקוח מילא בהזמנה
  const payment = Object.assign({ date: today, price: price, currency: "ILS" }, pm);
  const doc = {
    description: "משלוח #" + o.no, type: 400, date: today, lang: "he", currency: "ILS", vatType: 0,
    client: Object.assign({ name: String(o.name || "").trim().slice(0, 80) || g(COL.customer).replace(/^לקוח מזדמן – /, "") || "לקוח" },
      email ? { emails: [email] } : {}, /^\d{9}$/.test(String(o.taxId || "")) ? { taxId: String(o.taxId) } : {}),   // עוסק פטור: קבלה בלבד
    income: [{ description: "משלוח " + g(COL.dest) + " · " + g(COL.recipient) + " · #" + o.no, quantity: 1, price: price, currency: "ILS", vatType: 0 }],
    payment: [payment],
  };
  try {
    if (!ms.live) {                                        // מצב בדיקה – קובץ לתצוגה בלבד
      const pv = morningCall("/documents/preview", doc);
      return json({ ok: true, preview: true, file: pv.file || "" });
    }
    const d = morningCall("/documents", doc);
    const url = (d.url && (d.url.he || d.url.origin)) || "";
    sheet.getRange(row, COL.receipt).setValue((d.number || "") + "|" + url);
    sheet.getRange(row, COL.paid).setValue("כן");
    return json({ ok: true, number: d.number, url: url, emailed: !!email });
  } catch (e) {
    return json({ ok: false, error: e.message });
  }
}

// קבלה אחת לכמה משלוחים של אותו לקוח (מדף הניהול: "לתשלום" ← "שולם הכול"). בשורה לכל משלוח; כל ההזמנות מסומנות שולם ומקבלות את אותו מספר קבלה.
// מצב בדיקה: תצוגה מקדימה בלבד (בלי מספר ובלי שינוי בטבלה). קבלה אמיתית – אחרי morningGoLive.
function makeGroupReceipt(o) {
  if (!checkPassword(o.key)) return json({ ok: false, error: "סיסמה שגויה" });
  const ms = morningStatus();
  if (!ms.keys) return json({ ok: false, error: "מורנינג לא מחובר – חסרים MORNING_ID / MORNING_SECRET במאפייני הסקריפט" });
  const nos = (Array.isArray(o.nos) ? o.nos : []).map(String).filter((v, i, a) => v && a.indexOf(v) === i).slice(0, 100);
  if (!nos.length) return json({ ok: false, error: "לא נבחרו משלוחים" });
  const sheet = getSheet();
  const items = [];
  for (let i = 0; i < nos.length; i++) {
    const row = findRow(sheet, nos[i]);
    if (!row) return json({ ok: false, error: "הזמנה לא נמצאה: #" + nos[i] });
    const g = c => sheet.getRange(row, c).getDisplayValue();
    if (ms.live && g(COL.receipt)) return json({ ok: false, error: "כבר יצאה קבלה להזמנה #" + nos[i] + ": " + g(COL.receipt).split("|")[0] });
    const price = Number(String(g(COL.price)).replace(/[^\d.]/g, ""));
    if (!price) return json({ ok: false, error: "אין מחיר בהזמנה #" + nos[i] + " – אי אפשר להוציא קבלה" });
    items.push({ no: nos[i], row: row, price: price, dest: g(COL.dest), recipient: g(COL.recipient), customer: g(COL.customer), email: g(COL.email) });
  }
  rcptInfoSave(items[0].customer, o.name, o.taxId);
  const total = items.reduce((t, x) => t + x.price, 0);
  const pm = PAY_TYPES[o.method] || PAY_TYPES["מזומן"];
  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");
  const email = okEmail(o.email) || okEmail(items[0].email);
  const doc = {
    description: "משלוחים (" + items.length + ")", type: 400, date: today, lang: "he", currency: "ILS", vatType: 0,
    client: Object.assign({ name: String(o.name || "").trim().slice(0, 80) || items[0].customer.replace(/^לקוח מזדמן – /, "") || "לקוח" },
      email ? { emails: [email] } : {}, /^\d{9}$/.test(String(o.taxId || "")) ? { taxId: String(o.taxId) } : {}),
    income: items.map(x => ({ description: "משלוח " + x.dest + " · " + x.recipient + " · #" + x.no, quantity: 1, price: x.price, currency: "ILS", vatType: 0 })),
    payment: [Object.assign({ date: today, price: total, currency: "ILS" }, pm)],
  };
  try {
    if (!ms.live) {
      const pv = morningCall("/documents/preview", doc);
      return json({ ok: true, preview: true, file: pv.file || "", count: items.length, total: total });
    }
    const d = morningCall("/documents", doc);
    const url = (d.url && (d.url.he || d.url.origin)) || "";
    items.forEach(x => { sheet.getRange(x.row, COL.receipt).setValue((d.number || "") + "|" + url); sheet.getRange(x.row, COL.paid).setValue("כן"); });
    return json({ ok: true, number: d.number, url: url, emailed: !!email, count: items.length, total: total });
  } catch (e) {
    return json({ ok: false, error: e.message });
  }
}

function setPaid(o) {
  if (!checkPassword(o.key)) return json({ ok: false, error: "סיסמה שגויה" });
  const sheet = getSheet();
  const row = findRow(sheet, o.no);
  if (!row) return json({ ok: false, error: "הזמנה לא נמצאה" });
  sheet.getRange(row, COL.paid).setValue(o.paid ? "כן" : "לא");
  return json({ ok: true });
}

// תיקון יעד / מחיר להזמנה (מדף הניהול). לא נוגעים בהזמנה ששולמה באתר.
function editOrder(o) {
  if (!checkPassword(o.key)) return json({ ok: false, error: "סיסמה שגויה" });
  const sheet = getSheet();
  const row = findRow(sheet, o.no);
  if (!row) return json({ ok: false, error: "הזמנה לא נמצאה" });
  if (o.whenOnly) { sheet.getRange(row, COL.when).setValue(clean(o.when)); return json({ ok: true, when: clean(o.when) }); }   // שינוי "מתי" בלבד
  const g = c => sheet.getRange(row, c).getDisplayValue();
  if (/שולם באתר/.test(g(COL.pay))) return json({ ok: false, error: "ההזמנה שולמה באתר – אי אפשר לשנות את המחיר" });
  const price = Number(String(o.price).replace(/[^\d.]/g, ""));
  if (!(price >= 0) || String(o.price).trim() === "") return json({ ok: false, error: "מחיר לא תקין" });
  const dest = clean(o.dest || g(COL.dest));
  const street = o.street !== undefined ? clean(o.street) : g(COL.address).split(",")[0].trim();
  if (dest !== g(COL.dest) || o.street !== undefined) {           // כתובת = "רחוב מספר, יעד"
    sheet.getRange(row, COL.dest).setValue(dest);
    sheet.getRange(row, COL.address).setValue(street ? street + ", " + dest : dest);
  }
  sheet.getRange(row, COL.price).setValue(price);
  setRecipientFields(sheet, row, o);
  markFixed(sheet, row, g);
  return json({ ok: true, price: price, dest: dest, address: g(COL.address) });
}
// שם / טלפון / הערות של המקבל, ואיסוף – רק שדות שנשלחו
function setRecipientFields(sheet, row, o) {
  if (o.recipient !== undefined) sheet.getRange(row, COL.recipient).setValue(clean(o.recipient));
  if (o.phone !== undefined) sheet.getRange(row, COL.phone).setValue("'" + clean(o.phone));
  if (o.notes !== undefined) sheet.getRange(row, COL.notes).setValue(clean(o.notes));
  if (o.item !== undefined) sheet.getRange(row, COL.item).setValue(clean(o.item));
  if (o.pickup !== undefined) sheet.getRange(row, COL.pickup).setValue(clean(o.pickup));
  if (o.pickupPhone !== undefined) sheet.getRange(row, COL.pickupPhone).setValue("'" + clean(o.pickupPhone));
}
function markFixed(sheet, row, g) {
  const t = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "HH:mm");
  const steps = g(COL.steps).split("|").filter(x => x && !/^תוקן /.test(x));
  sheet.getRange(row, COL.steps).setValue(steps.concat("תוקן " + t).join("|"));
}
// הלקוח מתקן פרטים בעצמו – רק כל עוד ההזמנה "חדשה" (לפני שארי אישר), עם קוד הביטול שנשמר בטלפון שלו.
// יעד ומחיר לא משתנים מכאן.
function customerEdit(o) {
  const no = str(o.no, 30);
  const tok = cancelToken(no);
  if (!no || !tok || String(o.t || "") !== tok) return json({ ok: false, error: "קוד לא תקין" });
  const sheet = getSheet();
  const row = findRow(sheet, no);
  if (!row) return json({ ok: false, error: "ההזמנה לא נמצאה" });
  const g = c => sheet.getRange(row, c).getDisplayValue();
  if (g(COL.status) !== STATUSES[0]) return json({ ok: false, error: "כבר בטיפול", status: g(COL.status) });
  const phoneOk = v => v === undefined || /^0\d{8,9}$/.test(String(v).replace(/\D/g, "").replace(/^972/, "0"));
  if (!phoneOk(o.phone) || !phoneOk(o.pickupPhone)) return json({ ok: false, error: "מספר טלפון לא תקין" });
  if (o.street !== undefined && clean(o.street)) {
    const dest = g(COL.dest);
    sheet.getRange(row, COL.address).setValue(clean(o.street) + ", " + dest);
  }
  setRecipientFields(sheet, row, o);
  markFixed(sheet, row, g);
  const what = g(COL.recipient) + " · " + g(COL.phone) + "\n" + g(COL.address) + (g(COL.notes) ? "\n📝 " + g(COL.notes) : "") + "\n#" + no;
  pushNote("✏️ הלקוח תיקן פרטים – " + g(COL.customer), what);
  try {
    MailApp.sendEmail({ to: secret("NOTIFY_EMAIL", NOTIFY_EMAIL) || Session.getEffectiveUser().getEmail(),
      subject: "✏️ תיקון פרטים בהזמנה #" + no + " – " + g(COL.customer), body: "הלקוח תיקן את פרטי ההזמנה:\n" + what });
  } catch (e) {}
  return json({ ok: true, address: g(COL.address) });
}

/* ---------- לקוחות ומחירונים ----------
   שתי לשוניות בטבלה, שאפשר לערוך גם ידנית וגם מדף הניהול:
   "לקוחות"   – שורה לכל לקוח (קוד, שם, כתובת, טלפון, הגדרות)
   "מחירונים" – שורה לכל יעד: קוד לקוח | לקוח | יעד | מחיר | כתובת לווייז | רחובות (לקוח שכותב אחד מהם עובר ליעד הזה)
   הקוד "מזדמנים" (או "כללי", השם הישן) הוא המחירון של לקוחות מזדמנים – הדף בלי לינק אישי. */
const CUST_SHEET = "לקוחות";
const PRICE_SHEET = "מחירונים";
const DEFAULT_CODE = "_default";
const DEFAULT_LABEL = "מזדמנים";
const DEFAULT_ALIASES = ["מזדמנים", "כללי", "לקוחות מזדמנים"];   // "כללי" – השם הקודם, עדיין נקרא
const DEFAULT_NAME = "לקוחות מזדמנים";
const CUST_HEADERS = ["קוד", "שם העסק", "כתובת איסוף", "טלפון", "כותרת בדף", "איסוף קבוע", "אמצעי תשלום קבוע",
  "בלי \"מי משלם\"", "ברכה לכרטיס", "תוספת דחוף", "מה שולחים (מופרד בפסיקים)", "עודכן",
  "שם מקבל לא חובה", "קומה ודירה", "בלי שעת מסירה", "בלי דחוף", "כמות פריטים", "הסבר מתחת ל\"היום\"", "לא פעיל", "דף מצומצם (גבייה במזומן)", "כתובות איסוף (שורה לכל כתובת: שם | כתובת)", "טווח שעות בלבד", "סגירת יום עסקים (שעה)", "שעת חסימה (משלוח עובר למחר)"];
const PRICE_HEADERS = ["קוד לקוח", "לקוח", "יעד", "מחיר", "כתובת לווייז (לא חובה)", "רחובות ששייכים ליעד (מופרד בפסיקים)", "רק לכתובת איסוף (שם, ריק = לכולן)"];

function getTab(name, headers) {
  const ss = getSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    getSheet();                                   // לוודא שגיליון ההזמנות נשאר ראשון
    sh = ss.insertSheet(name, ss.getSheets().length);     // תמיד בסוף – גיליון ההזמנות נשאר ראשון
    sh.appendRow(headers);
    sh.getRange(1, 1, 1, headers.length).setFontWeight("bold");
    sh.setFrozenRows(1);
    sh.setRightToLeft(true);
  }
  // לשונית עם פחות עמודות ממה שצריך (נמחקו עמודות ריקות) – מוסיפים בחזרה
  const max = sh.getMaxColumns();
  if (max < headers.length) sh.insertColumnsAfter(max, headers.length - max);
  return sh;
}
function getCustSheet() {
  const sh = getTab(CUST_SHEET, CUST_HEADERS);
  migrateJsonCustomers(sh);
  // עמודות שנוספו אחר כך (שם מקבל לא חובה, קומה ודירה) – משלימים את הכותרת
  const top = sh.getRange(1, 1, 1, CUST_HEADERS.length).getDisplayValues()[0];
  top.forEach((v, i) => { if (v === "") sh.getRange(1, i + 1).setValue(CUST_HEADERS[i]).setFontWeight("bold"); });
  return sh;
}

// גרסה קודמת שמרה כל לקוח כ-JSON בעמודה אחת – ממירים פעם אחת לטבלה קריאה
function migrateJsonCustomers(sh) {
  if (sh.getRange(1, 3).getDisplayValue() !== "הגדרות (לא לערוך ידנית)") return;
  const old = body(sh, 3).map(r => { try { return { code: String(r[0]), c: JSON.parse(r[2]) }; } catch (e) { return null; } }).filter(Boolean);
  const n = sh.getLastRow();
  sh.getRange(1, 1, Math.max(n, 1), CUST_HEADERS.length).clearContent();
  sh.getRange(1, 1, 1, CUST_HEADERS.length).setValues([CUST_HEADERS]).setFontWeight("bold");
  old.forEach(x => saveCustomerData(x.code, x.c));
}
function getPriceSheet() {
  const sh = getTab(PRICE_SHEET, PRICE_HEADERS);
  const top = sh.getRange(1, 1, 1, PRICE_HEADERS.length).getDisplayValues()[0];      // עמודת "רחובות" נוספה אחר כך
  top.forEach((v, i) => { if (v === "") sh.getRange(1, i + 1).setValue(PRICE_HEADERS[i]).setFontWeight("bold"); });
  return sh;
}
const streetsOf = v => String(v || "").split(/[,،\n]/).map(x => x.trim()).filter(String).slice(0, 100).map(x => x.slice(0, 40));

// קורא את השורות מתחת לכותרת. עובד גם אם בלשונית יש פחות עמודות ממה שהקוד מצפה
// (למשל אחרי מחיקת עמודות ריקות) – חסרים מושלמים כריקים.
function body(sh, cols) {
  const n = sh.getLastRow();
  if (n < 2) return [];
  const have = Math.min(cols, Math.max(sh.getMaxColumns ? sh.getMaxColumns() : cols, 1));
  return sh.getRange(2, 1, n - 1, have).getValues().map(r => r.length < cols ? r.concat(new Array(cols - r.length).fill("")) : r);
}
const toCode = v => { const s = String(v === undefined || v === null ? "" : v).trim(); return DEFAULT_ALIASES.indexOf(s) !== -1 ? DEFAULT_CODE : s; };
const fromCode = c => c === DEFAULT_CODE ? DEFAULT_LABEL : c;
const yes = v => v === true || /^(כן|v|✓|✔|true|1|x)$/i.test(String(v).trim());

function readCustomers() {
  const map = {};
  body(getCustSheet(), CUST_HEADERS.length).forEach(r => {
    const code = toCode(r[0]);
    if (!code) return;
    map[code] = sanitizeCustomer({
      name: code === DEFAULT_CODE ? DEFAULT_NAME : r[1], addr: r[2], phone: r[3], title: r[4], fixedPickup: yes(r[5]),
      pay: r[6], hidePayer: yes(r[7]), greeting: yes(r[8]), urgentExtra: r[9],
      sizes: String(r[10] || "").split(",").map(s => s.trim()).filter(String), prices: [],
      nameOptional: yes(r[12]), floorApt: yes(r[13]), hideDoneTime: yes(r[14]), noUrgent: yes(r[15]), qty: yes(r[16]), todayNote: r[17], inactive: yes(r[18]), lite: yes(r[19]), pickups: parsePickups(r[20]), rangeOnly: yes(r[21]), eodTime: String(r[22] || ""), eodCut: String(r[23] || ""),
    });
    map[code].code = code;
  });
  body(getPriceSheet(), PRICE_HEADERS.length).forEach(r => {
    const code = toCode(r[0]), label = str(r[2], 60), price = Number(r[3]);
    if (!code || !label || String(r[3]).trim() === "" || !isFinite(price)) return;
    if (!map[code] && code === DEFAULT_CODE) map[code] = Object.assign(sanitizeCustomer({ name: DEFAULT_NAME }), { code: code });
    if (!map[code] || map[code].prices.length >= 150) return;
    const p = { label: label, price: num(price, 10000), city: str(r[4], 80) || label };
    const st = streetsOf(r[5]); if (st.length) p.streets = st;
    const pk = str(r[6], 40); if (pk) p.pk = pk;
    map[code].prices.push(p);
  });
  return Object.keys(map).map(k => map[k]);
}

// כתובות איסוף מרובות: בגיליון שורה לכל כתובת "שם | כתובת"; בדף נשלח [{name, addr}]
function cleanPickups(a) {
  return (Array.isArray(a) ? a : []).map(x => ({ name: str(x && x.name, 40), addr: str(x && x.addr, 150) })).filter(x => x.name && x.addr).slice(0, 6);
}
function parsePickups(v) {
  return cleanPickups(String(v || "").split("\n").map(l => { const i = l.indexOf("|"); return i < 0 ? null : { name: l.slice(0, i), addr: l.slice(i + 1) }; }).filter(Boolean));
}
function pickupsText(a) { return (a || []).map(x => x.name + " | " + x.addr).join("\n"); }

function str(v, max) { return v === undefined || v === null ? "" : String(v).trim().slice(0, max); }
function num(v, max) { const n = Number(v); return isFinite(n) && n >= 0 ? Math.min(Math.round(n * 100) / 100, max) : 0; }

// מנקה ומגביל את מה שנשמר, כדי שהדף של הלקוח יקבל רק נתונים תקינים
function sanitizeCustomer(c) {
  return {
    name: str(c.name, 80), addr: str(c.addr, 150), phone: str(c.phone, 20), title: str(c.title, 80),
    fixedPickup: !!c.fixedPickup, pay: str(c.pay, 30), hidePayer: !!c.hidePayer, greeting: !!c.greeting,
    urgentExtra: num(c.urgentExtra, 1000), nameOptional: !!c.nameOptional, floorApt: !!c.floorApt,
    hideDoneTime: !!c.hideDoneTime, noUrgent: !!c.noUrgent, qty: !!c.qty, todayNote: str(c.todayNote, 60), inactive: !!c.inactive, lite: !!c.lite, rangeOnly: !!c.rangeOnly, eodCut: /^\d{1,2}:\d{2}$/.test(String(c.eodCut || "")) ? String(c.eodCut) : "", eodTime: /^\d{1,2}:\d{2}$/.test(String(c.eodTime || "")) ? String(c.eodTime) : "", pickups: cleanPickups(c.pickups),
    sizes: (Array.isArray(c.sizes) ? c.sizes : []).map(s => str(s, 30)).filter(String).slice(0, 10),
    prices: (Array.isArray(c.prices) ? c.prices : []).map(p => ({
      label: str(p.label, 60), city: str(p.city, 80) || str(p.label, 60), price: num(p.price, 10000),
      streets: streetsOf(Array.isArray(p.streets) ? p.streets.join(",") : p.streets), pk: str(p.pk, 40),
    })).filter(p => p.label).slice(0, 150),
  };
}

// כותב מחדש את כל לשונית המחירונים: מוריד את השורות של הקוד, ומוסיף את החדשות (אם יש)
function writePrices(code, name, prices) {
  const sh = getPriceSheet();
  const keep = body(sh, PRICE_HEADERS.length).filter(r => toCode(r[0]) && toCode(r[0]) !== code);
  const add = (prices || []).map(p => [fromCode(code), name, p.label, p.price, p.city && p.city !== p.label ? p.city : "", (p.streets || []).join(", "), p.pk || ""]);
  const all = keep.concat(add);
  const n = sh.getLastRow();
  if (n > 1) sh.getRange(2, 1, n - 1, PRICE_HEADERS.length).clearContent();
  if (all.length) sh.getRange(2, 1, all.length, PRICE_HEADERS.length).setValues(all);
}

function findCustRow(sh, code) {
  const rows = body(sh, 1).map(r => toCode(r[0]));
  const i = rows.indexOf(code);
  return i === -1 ? 0 : i + 2;
}

function saveCustomer(o) {
  if (!checkPassword(o.key)) return json({ ok: false, error: "סיסמה שגויה" });
  const code = str(o.code, 20);
  if (!/^[A-Za-z0-9_]{3,20}$/.test(code)) return json({ ok: false, error: "קוד לא תקין" });
  if (code !== DEFAULT_CODE && !str((o.customer || {}).name, 80)) return json({ ok: false, error: "חסר שם לקוח" });
  saveCustomerData(code, o.customer || {});
  bumpCfgVer();
  return json({ ok: true, code: code });
}

function saveCustomerData(code, c) {
  const d = sanitizeCustomer(c);
  const isDef = code === DEFAULT_CODE;
  const name = isDef ? DEFAULT_NAME : d.name;
  const yn = b => b ? "כן" : "לא";
  const row = [fromCode(code), name, d.addr, "'" + d.phone, d.title, yn(d.fixedPickup), d.pay, yn(d.hidePayer),
    yn(d.greeting), d.urgentExtra, d.sizes.join(", "), new Date(), yn(d.nameOptional), yn(d.floorApt), yn(d.hideDoneTime), yn(d.noUrgent), yn(d.qty), d.todayNote, d.inactive ? "כן" : "", yn(d.lite), pickupsText(d.pickups), yn(d.rangeOnly), d.eodTime || "", d.eodCut || ""];
  if (d.phone === "") row[3] = "";
  const sh = getTab(CUST_SHEET, CUST_HEADERS);
  const r = findCustRow(sh, code);
  if (r) sh.getRange(r, 1, 1, row.length).setValues([row]); else sh.appendRow(row);
  writePrices(code, name, d.prices);
}

function deleteCustomer(o) {
  if (!checkPassword(o.key)) return json({ ok: false, error: "סיסמה שגויה" });
  const code = str(o.code, 20);
  const sh = getCustSheet();
  const r = findCustRow(sh, code);
  if (!r) return json({ ok: false, error: "לקוח לא נמצא" });
  sh.deleteRow(r);
  writePrices(code, "", []);
  bumpCfgVer();
  return json({ ok: true });
}

/* ---------- מקבלים חוזרים של לקוח "דף מצומצם" (נשמרים בטבלה, כדי שיישארו גם במכשיר אחר) ---------- */
const RECIP_SHEET = "לקוחות ארז קבועים";
const RECIP_SHEET_OLD = "מקבלים";     // השם הקודם – מוחלף אוטומטית
function getRecipSheet() {
  const ss = getSpreadsheet();
  const old = ss.getSheetByName(RECIP_SHEET_OLD);
  if (old && !ss.getSheetByName(RECIP_SHEET)) old.setName(RECIP_SHEET);
  return getTab(RECIP_SHEET, RECIP_HEADERS);
}
const RECIP_HEADERS = ["קוד לקוח", "שם", "טלפון", "יעד", "רחוב ומספר", "סוג מקום", "מקום", "קומה", "דירה", "כניסה", "קוד כניסה", "הוראות", "עודכן"];
function phoneKey(v) { return String(v || "").replace(/\D/g, "").replace(/^972/, "0"); }
function upsertRecipient(code, r) {
  const phone = phoneKey(r.phone);
  if (!code || !/^0\d{8,9}$/.test(phone)) return;
  const sh = getRecipSheet();
  const row = [fromCode(code), str(r.name, 80), "'" + phone, str(r.label, 80), str(r.street, 120), str(r.type, 20), str(r.place, 60),
    str(r.floor, 10), str(r.apt, 10), str(r.ent, 20), str(r.code, 20), str(r.note, 300), new Date()];
  const n = sh.getLastRow() - 1;
  let at = 0;
  if (n > 0) {
    const vals = sh.getRange(2, 1, n, 3).getDisplayValues();
    for (let i = 0; i < n; i++) if (toCode(vals[i][0]) === code && phoneKey(vals[i][2]) === phone) { at = i + 2; break; }
  }
  if (at) sh.getRange(at, 1, 1, row.length).setValues([row]); else sh.appendRow(row);
}
// עובר על כל ההזמנות של לקוחות "דף מצומצם" (הלשונית הראשית וגם "ארכיון <שנה>") ומשלים את לשונית "מקבלים".
// לכל טלפון נשמרת ההזמנה האחרונה שלו. מקבל שכבר קיים בלשונית לא נדרס (מה שנשלח דרך הדף עדכני יותר).
function importRecipients(codeOnly) {
  const codes = readCustomers().filter(c => c.lite && (!codeOnly || c.code === codeOnly)).map(c => c.code);
  if (!codes.length) return { imported: 0, found: 0, note: "אין לקוח שמסומן דף מצומצם" };
  const ss = getSpreadsheet();
  const tabs = [getSheet()].concat(ss.getSheets().filter(t => t.getName().indexOf(ARCHIVE_PREFIX) === 0));
  const latest = {};
  tabs.forEach(sh => {
    const n = sh.getLastRow() - 1;
    if (n < 1) return;
    sh.getRange(2, 1, n, HEADERS.length).getDisplayValues().forEach(r => {
      const code = toCode(r[COL.code - 1]);
      if (codes.indexOf(code) === -1) return;
      if (["בוטלה", DELETED].indexOf(r[COL.status - 1]) !== -1) return;
      const phone = phoneKey(r[COL.phone - 1]);
      if (!/^0\d{8,9}$/.test(phone)) return;
      const t = parseDate(r[COL.date - 1], r[COL.time - 1]), k = code + "|" + phone;
      if (latest[k] && latest[k].t > t) return;
      const addr = String(r[COL.address - 1] || ""), cut = addr.lastIndexOf(", ");
      const notes = String(r[COL.notes - 1] || ""), unknown = /לא צוינו/.test(notes);
      const grab = re => { const m = re.exec(notes); return m ? m[1] : ""; };
      latest[k] = { t: t, code: code, rec: {
        name: r[COL.recipient - 1], phone: phone, label: r[COL.dest - 1], street: cut > 0 ? addr.slice(0, cut) : addr,
        type: /בית פרטי/.test(notes) ? "house" : "building",
        floor: unknown ? "" : grab(/קומה ([^\s·]+)/), apt: unknown ? "" : grab(/דירה ([^\s·]+)/),
        ent: grab(/כניסה ([^\s·]+)/), code: grab(/קוד ([^\s·]+)/), note: "" } };
    });
  });
  const sh = getRecipSheet(), have = {};
  const m = sh.getLastRow() - 1;
  if (m > 0) sh.getRange(2, 1, m, 3).getDisplayValues().forEach(r => { have[toCode(r[0]) + "|" + phoneKey(r[2])] = true; });
  const add = [];
  Object.keys(latest).forEach(k => {
    if (have[k]) return;
    const x = latest[k], r = x.rec;
    add.push([fromCode(x.code), str(r.name, 80), "'" + r.phone, str(r.label, 80), str(r.street, 120), r.type, "", str(r.floor, 10), str(r.apt, 10), str(r.ent, 20), str(r.code, 20), "", new Date(x.t || Date.now())]);
  });
  if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, RECIP_HEADERS.length).setValues(add);
  return { imported: add.length, found: Object.keys(latest).length };
}
function importRecipientsNow() { Logger.log(JSON.stringify(importRecipients(""))); }   // להרצה ידנית מהעורך

function listRecipients(code) {
  const sh = getRecipSheet(), n = sh.getLastRow() - 1;
  if (n < 1) return [];
  const out = [];
  sh.getRange(2, 1, n, RECIP_HEADERS.length).getDisplayValues().forEach(r => {
    if (toCode(r[0]) !== code) return;
    out.push({ name: r[1], phone: phoneKey(r[2]), label: r[3], street: r[4], type: r[5], place: r[6], floor: r[7], apt: r[8], ent: r[9], code: r[10], note: r[11], t: r[12] });
  });
  return out.reverse().slice(0, 2000);      // הכי חדשים קודם
}

function bumpCfgVer() {
  try { CacheService.getScriptCache().put("cfgVer", String(Date.now()), 21600); } catch (e) {}
}

/* ---------- מחיקת הזמנה ----------
   השורה נמחקת מהטבלה, ומספר ההזמנה נרשם בלשונית "נמחקו" – כדי שהאתר של הלקוח
   לא ישלח אותה שוב (הגיבוי האוטומטי) ושהיא תיעלם גם מ"ההזמנות שלי" שלו. */
const DELETED = "נמחקה";
const DELETED_SHEET = "נמחקו";
function getDeletedSheet() { return getTab(DELETED_SHEET, ["מס' הזמנה", "נמחקה ב", "לקוח", "מקבל", "כתובת", "מחיר"]); }
let deletedCache = null;
function isDeleted(no) {
  if (!deletedCache) deletedCache = body(getDeletedSheet(), 1).map(r => String(r[0]).replace(/^'/, ""));
  return deletedCache.indexOf(String(no)) !== -1;
}
function deleteOrder(o) {
  if (!checkPassword(o.key)) return json({ ok: false, error: "סיסמה שגויה" });
  const sheet = getSheet();
  const row = findRow(sheet, o.no);
  if (!row) return json({ ok: false, error: "הזמנה לא נמצאה" });
  const r = sheet.getRange(row, 1, 1, HEADERS.length).getDisplayValues()[0];
  getDeletedSheet().appendRow(["'" + o.no, new Date(), r[COL.customer - 1], r[COL.recipient - 1], r[COL.address - 1], r[COL.price - 1]]);
  sheet.deleteRow(row);
  deletedCache = null;
  return json({ ok: true });
}

/* ---------- זמינות כללית (פנוי / לא פנוי) ---------- */
function getAvailability() {
  const a = PropertiesService.getScriptProperties().getProperties();       // קריאה אחת במקום שלוש
  return { available: a.AVAILABLE !== "0", message: a.AVAIL_MSG || "", urgent: a.URGENT !== "0",
    noticeOn: a.NOTICE_ON === "1", noticeText: a.NOTICE_TEXT || "" };
}
// הודעה קופצת ללקוחות (מזג אוויר, חג וכו') – ארי מדליק ומכבה ידנית
function setNotice(o) {
  if (!checkPassword(o.key)) return json({ ok: false, error: "סיסמה שגויה" });
  const props = PropertiesService.getScriptProperties();
  props.setProperty("NOTICE_ON", o.on ? "1" : "0");
  if (typeof o.text === "string") props.setProperty("NOTICE_TEXT", o.text.replace(/\r/g, "").trim().slice(0, 600));
  return json(Object.assign({ ok: true }, getAvailability()));
}
function setAvailability(o) {
  if (!checkPassword(o.key)) return json({ ok: false, error: "סיסמה שגויה" });
  const props = PropertiesService.getScriptProperties();
  props.setProperty("AVAILABLE", o.available ? "1" : "0");
  props.setProperty("AVAIL_MSG", clean(o.message).slice(0, 200));
  if (typeof o.urgent === "boolean") props.setProperty("URGENT", o.urgent ? "1" : "0");
  return json(Object.assign({ ok: true }, getAvailability()));
}

/* ---------- קריאה: סטטוסים ללקוח / רשימה למנהל ---------- */
// כל שגיאה בקריאה חוזרת כהודעה ברורה (במקום מסך שגיאה של גוגל), כדי שיהיה קל לאתר אותה
function doGet(e) {
  try {
    const q = (e && e.parameter) || {};
    if (q.action === "ack") return ackPage(ackOrder(q));               // "👍 קיבלתי" מההתראה באייפון
    return doGetInner(e);
  } catch (err) {
    return json({ ok: false, error: String(err && err.message || err), where: String(err && err.stack || "").split("\n").slice(0, 3).join(" | ") });
  }
}

/* ---------- מטמון קצר לקריאות (מהירות) ----------
   הלקוחות שואלים סטטוס כל 15-20 שניות והמנהל כל 10 – כל קריאה קוראת את הגיליון. התשובה נשמרת 10 שניות,
   וכל כתיבה (doPost) מנקה אותה מיד דרך "גרסה" (ordVer), כך שאף אחד לא רואה מידע ישן אחרי שינוי. */
const READ_CACHE_SEC = 10;
function bumpOrd() { try { CacheService.getScriptCache().put("ordVer", String(Date.now()) + Math.floor(Math.random() * 1000), 21600); } catch (e) {} }
function readCacheKey(p) {
  const raw = ["action", "code", "nos"].map(k => k + "=" + String(p[k] || "")).join("&") + "&k=" + (p.action === "list" ? String(p.key || "") : "");
  const h = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, raw).map(b => ("0" + (b < 0 ? b + 256 : b).toString(16)).slice(-2)).join("");
  return "rc:" + (CacheService.getScriptCache().get("ordVer") || "0") + ":" + h;
}
function cacheGetBig(key) {
  const c = CacheService.getScriptCache(), n = Number(c.get(key + ":n") || 0);
  if (!n) return null;
  const keys = []; for (let i = 0; i < n; i++) keys.push(key + ":" + i);
  const got = c.getAll(keys); let out = "";
  for (let i = 0; i < n; i++) { const part = got[key + ":" + i]; if (part == null) return null; out += part; }
  return out;
}
function cachePutBig(key, str, sec) {
  const c = CacheService.getScriptCache(), SZ = 90000, n = Math.ceil(str.length / SZ);
  if (n > 20) return;                                      // תשובה ענקית – לא שומרים
  const o = {}; for (let i = 0; i < n; i++) o[key + ":" + i] = str.slice(i * SZ, (i + 1) * SZ);
  o[key + ":n"] = String(n);
  c.putAll(o, sec);
}
function doGetInner(e) {
  const p = (e && e.parameter) || {};
  if (p.action !== "history" && p.action !== "status" && p.action !== "list") return doGetCompute(e);
  if (p.action === "list" && !checkPassword(p.key)) return doGetCompute(e);     // סיסמה שגויה – תמיד עונים "סיסמה שגויה"
  let ck = "";
  try {
    ck = readCacheKey(p);
    const hit = cacheGetBig(ck);
    if (hit) return ContentService.createTextOutput(hit).setMimeType(ContentService.MimeType.JSON);
  } catch (err) { ck = ""; }
  const out = doGetCompute(e);
  try { if (ck) { const s = out.getContent(); if (s.indexOf('"ok":true') !== -1) cachePutBig(ck, s, READ_CACHE_SEC); } } catch (err) {}
  return out;
}
function doGetCompute(e) {
  const p = (e && e.parameter) || {};
  // מי שלא צריך את רשימת ההזמנות (זמינות, הגדרות, לקוחות) לא קורא אותה – זה חוסך את רוב הזמן בבקשה
  if (p.action === "availability") return json(Object.assign({ ok: true }, getAvailability()));
  const needRows = p.action === "history" || p.action === "status" || p.action === "list";
  const sheet = needRows ? getSheet() : null;
  // מהירות: ללקוח (סטטוס/היסטוריה, נשאל כל 15 שניות) קוראים רק את 800 השורות האחרונות – הזמנות ישנות יותר כבר סגורות.
  // למנהל ("list") קוראים הכול.
  const rowCap = p.action === "list" ? 0 : 800;
  const lastRow = sheet ? sheet.getLastRow() : 0;
  const firstRow = rowCap && lastRow - rowCap + 1 > 2 ? lastRow - rowCap + 1 : 2;
  const rows = sheet && lastRow > 1
    ? sheet.getRange(firstRow, 1, lastRow - firstRow + 1, HEADERS.length).getDisplayValues() : [];

  // לדף מצומצם (למשל ארז): המקבלים שהלקוח שלח אליהם בעבר – להשלמה אוטומטית. רק ללקוח שהוגדר "דף מצומצם", לפי הקוד האישי שלו
  if (p.action === "recipients") {
    const code = str(p.code, 20);
    const c = code.length >= 4 ? readCustomers().filter(x => x.code === code)[0] : null;
    if (!c || !c.lite) return json({ ok: true, recipients: [] });
    return json({ ok: true, recipients: listRecipients(code) });
  }

  // למנהל: ייבוא חד-פעמי של מקבלים מההזמנות הקודמות של לקוחות "דף מצומצם" (גם מהארכיון), להשלמה אוטומטית
  if (p.action === "importRecipients") {
    if (!checkPassword(p.key)) return json({ ok: false, error: "סיסמה שגויה" });
    return json(Object.assign({ ok: true }, importRecipients(str(p.code, 20))));
  }

  // ללקוח: האם ארי פנוי כרגע
  if (p.action === "availability") return json(Object.assign({ ok: true }, getAvailability()));

  // לדף ההזמנה: ההגדרות של הלקוח מהלינק האישי + מחירון לקוחות מזדמנים + זמינות
  if (p.action === "config") {
    const code = str(p.code, 20);          // לא "c" – גוגל שומר את השם הזה לעצמו וחוסם את הבקשה
    // מהירות: ההגדרות והמחירון נשמרים בזיכרון של גוגל עד 2 דקות (ומתאפסים מיד בשמירת לקוח); הזמינות תמיד עדכנית
    const cache = CacheService.getScriptCache(), ck = "cfg:" + (cache.get("cfgVer") || "0") + ":" + code;
    let base = null;
    try { base = JSON.parse(cache.get(ck) || "null"); } catch (e) {}
    if (!base) {
      const all = readCustomers();
      const pick = c => { if (!c) return null; const x = Object.assign({}, c); delete x.code; return x; };
      base = { customer: code && code !== DEFAULT_CODE ? pick(all.filter(c => c.code === code)[0]) : null,
        defaults: pick(all.filter(c => c.code === DEFAULT_CODE)[0]) };
      try { cache.put(ck, JSON.stringify(base), 120); } catch (e) {}
    }
    return json(Object.assign({ ok: true }, base, getAvailability()));
  }

  // למנהל: כל הלקוחות והמחירונים
  if (p.action === "customers") {
    if (!checkPassword(p.key)) return json({ ok: false, error: "סיסמה שגויה" });
    return json({ ok: true, customers: readCustomers(), sheetUrl: getSpreadsheet().getUrl() });
  }

  // ללקוח: ההזמנות שלו – לפי קוד הלינק האישי, או לפי מספרי הזמנות שנשמרו במכשיר שלו.
  // לפי קוד: מה שמוצג ב"ההזמנות שלי" (בלי טלפונים). לפי מספר הזמנה בלבד: רק סטטוס/מחיר/שולם –
  // מספרי הזמנה קלים לניחוש, ולכן לא מחזירים לפיהם שם וכתובת (הם כבר שמורים במכשיר של הלקוח).
  if (p.action === "history") {
    const code = String(p.code || "").trim();
    const byCode = code.length >= 4;
    const wanted = String(p.nos || "").split(",").filter(String).slice(0, 300);
    const cutoff = Date.now() - 100 * 24 * 3600 * 1000;
    const out = [];
    rows.forEach((r, i) => {
      const codeMatch = byCode && r[COL.code - 1] === code;
      const noMatch = wanted.indexOf(r[COL.no - 1]) !== -1;
      if (!codeMatch && !noMatch) return;
      if (parseDate(r[COL.date - 1], r[COL.time - 1]) < cutoff) return;
      const o = { no: r[COL.no - 1], date: r[COL.date - 1], time: r[COL.time - 1], item: r[COL.item - 1],
        price: r[COL.price - 1], status: r[COL.status - 1], paid: r[COL.paid - 1] === "כן", eta: r[COL.eta - 1] || "",
        steps: r[COL.steps - 1] || "", pay: r[COL.pay - 1] };
      if (codeMatch) { o.recipient = r[COL.recipient - 1]; o.address = r[COL.address - 1]; }
      out.push(o);
    });
    return json({ ok: true, orders: out, deleted: wanted.filter(isDeleted) });
  }

  // ללקוח: רק הסטטוס של מספרי ההזמנות שהוא שלח – בלי פרטים אישיים
  if (p.action === "status") {
    const wanted = String(p.nos || "").split(",").slice(0, 200);
    const out = {};
    const etas = {}, steps = {};
    rows.forEach(r => {
      if (wanted.indexOf(r[COL.no - 1]) === -1) return;
      out[r[COL.no - 1]] = r[COL.status - 1];
      if (r[COL.eta - 1]) etas[r[COL.no - 1]] = r[COL.eta - 1];
      if (r[COL.steps - 1]) steps[r[COL.no - 1]] = r[COL.steps - 1];
    });
    wanted.filter(isDeleted).forEach(n => { out[n] = DELETED; });
    return json({ ok: true, statuses: out, etas: etas, steps: steps });
  }

  // למנהל: הזמנות פתוחות + הזמנות שנסגרו בחצי השנה האחרונה, ומצב הזמינות
  if (p.action === "list") {
    if (!checkPassword(p.key)) return json({ ok: false, error: "סיסמה שגויה" });
    const cutoff = Date.now() - CLOSED_DAYS * 24 * 3600 * 1000;
    const orders = rows.map(r => ({
      date: r[0], time: r[1], no: r[2], customer: r[3], recipient: r[4], dest: r[5], address: r[6],
      phone: r[7], item: r[8], when: r[9], pay: r[10], price: r[11], notes: r[12], eta: r[COL.eta - 1] || "",
      steps: r[COL.steps - 1] || "", receipt: r[COL.receipt - 1] || "", email: r[COL.email - 1] || "", code: r[COL.code - 1] || "",
      pickup: r[13], pickupPhone: r[14], status: r[15], paid: r[COL.paid - 1] === "כן",
    })).filter(o => o.status !== PENDING_PAY && (CLOSED.indexOf(o.status) === -1 || parseDate(o.date, o.time) > cutoff));
    return json(Object.assign({ ok: true, orders: orders.reverse(), rcpt: rcptInfoRead(), mailQuota: mailQuota(), morning: morningStatus() }, getAvailability()));
  }

  return json({ ok: true, service: "ari-delivery", version: CODE_VERSION });
}

/* ---------- עזר ---------- */
// עובד גם אם הסקריפט נוצר מתוך הגיליון וגם אם נוצר בנפרד ב-script.google.com:
// אם אין גיליון מחובר – נוצר גיליון "הזמנות Ari Delivery" ב-Google Drive ונשמר לפעמים הבאות.
function getSpreadsheet() {
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty("SHEET_ID");
  if (id) return SpreadsheetApp.openById(id);
  const ss = SpreadsheetApp.create("הזמנות Ari Delivery");
  props.setProperty("SHEET_ID", ss.getId());
  return ss;
}

// גיליון ההזמנות: הלשונית הראשונה שאינה לשונית עזר (לקוחות / מחירונים / נמחקו)
function getSheet() {
  const aux = [CUST_SHEET, PRICE_SHEET, DELETED_SHEET];
  const all = getSpreadsheet().getSheets();
  const sheet = all.filter(s => aux.indexOf(s.getName()) === -1 && s.getName().indexOf(ARCHIVE_PREFIX) !== 0)[0] || all[0];
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight("bold");
    sheet.setFrozenRows(1);
    sheet.setRightToLeft(true);
  } else if (!CacheService.getScriptCache().get("hdrOk")) {
    // טבלה מגרסה קודמת – משלימים כותרות של עמודות חדשות (נבדק פעם בשעה, לא בכל בקשה)
    const top = sheet.getRange(1, 1, 1, HEADERS.length).getDisplayValues()[0];
    [COL.code, COL.paid, COL.eta, COL.steps, COL.receipt, COL.email].forEach(c => {
      if (top[c - 1] === "") sheet.getRange(1, c).setValue(HEADERS[c - 1]).setFontWeight("bold");
    });
    CacheService.getScriptCache().put("hdrOk", "1", 3600);
  }
  return sheet;
}

function findRow(sheet, no) {
  const last = sheet.getLastRow();
  if (last < 2) return 0;
  const nos = sheet.getRange(2, COL.no, last - 1, 1).getDisplayValues().flat();
  const i = nos.indexOf(String(no));
  return i === -1 ? 0 : i + 2;
}

function addStatusDropdown(sheet, row) {
  const rule = SpreadsheetApp.newDataValidation().requireValueInList(STATUSES, true).build();
  sheet.getRange(row, COL.status).setDataValidation(rule);
}

function checkPassword(key) {
  return secret("ADMIN_PASSWORD", ADMIN_PASSWORD).length >= 6 && String(key || "") === secret("ADMIN_PASSWORD", ADMIN_PASSWORD);
}

function parseDate(d, t) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(d);
  if (!m) return 0;
  const hm = /^(\d{2}):(\d{2})$/.exec(t) || [0, 0, 0];
  return new Date(+m[3], +m[2] - 1, +m[1], +hm[1], +hm[2]).getTime();
}

// מונע הזרקת נוסחאות לגיליון ומגביל אורך
function clean(v) {
  let s = v === undefined || v === null ? "" : String(v).slice(0, 1000);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// להרצה ידנית מתוך העורך כדי לאשר הרשאות ולבדוק שהכול עובד
function testOrder() {
  const res = doPost({ postData: { contents: JSON.stringify({
    no: "TEST-" + Date.now(), time: new Date().toISOString(), customer: "בדיקה",
    recipient: "בדיקה", dest: "קרית אתא", address: "בדיקה 1, קרית אתא", recipientPhone: "0500000000",
    item: "זר", when: "רגיל", pay: "מזומן", price: 15, notes: "הזמנת בדיקה – אפשר למחוק",
    pickup: "העצמאות 69, קרית אתא", pickupPhone: "0546665375",
    message: "🚙 הזמנת בדיקה – אם קיבלת את המייל הזה, הגיבוי עובד ✅",
  }) } });
  Logger.log(res.getContent());
  Logger.log("הטבלה: " + getSpreadsheet().getUrl());
}

/* ---------- מכסת מיילים (לנורית בדף הניהול) ---------- */
function mailQuota() {
  try { return MailApp.getRemainingDailyQuota(); } catch (e) { return null; }
}

/* ---------- מייל בוקר יומי ----------
   מפעילים פעם אחת מתוך העורך: בוחרים installMorningReport ולוחצים "הפעלה".
   מאותו רגע נשלח כל בוקר בסביבות 07:30 מייל "המערכת תקינה" עם סיכום של אתמול.
   אם המייל לא הגיע – משהו לא עובד. */
const ADMIN_URL = "https://ariadic.github.io/Ariadelivery/admin.html";

function installMorningReport() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === "morningReport")
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("morningReport").timeBased().everyDays(1).atHour(7).nearMinute(30).create();
  morningReport();                                  // שולח מייל אחד עכשיו כדי לראות שזה עובד
  Logger.log("מייל הבוקר הופעל – יישלח כל יום בסביבות 07:30 (אזור זמן: " + Session.getScriptTimeZone() + ")");
}

/* ---------- תחזוקה חודשית: ארכיון + מחיקת פרטים אישיים (רץ לבד ב-1 לכל חודש בלילה) ----------
   - הזמנות שנסגרו (נמסר / לא פנוי) לפני יותר מ-ARCHIVE_DAYS ימים עוברות ללשונית "ארכיון <שנה>". שום דבר לא נמחק.
     כך הלשונית הראשית נשארת קטנה והאתר נשאר מהיר.
   - בארכיון: אחרי ANONYMIZE_MONTHS חודשים נמחקים שם המקבל, הטלפון שלו, הרחוב וההערות (פרטיות).
     נשארים: תאריך, לקוח, יעד, מה, מחיר, תשלום, שולם – מה שצריך לצורכי מס.
   הפעלה: מריצים פעם אחת את installMaintenance מהעורך. */
const ARCHIVE_DAYS = 180;
const ANONYMIZE_MONTHS = 12;
const ARCHIVE_PREFIX = "ארכיון ";

function monthlyMaintenance() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const r = { archived: archiveOldOrders(), anonymized: anonymizeOld() };
    Logger.log("תחזוקה: הועברו לארכיון " + r.archived + " הזמנות · נמחקו פרטים אישיים מ-" + r.anonymized + " הזמנות ישנות");
    return r;
  } finally {
    lock.releaseLock();
  }
}

// ערכי טקסט שמתחילים בספרה (טלפון, מס' הזמנה) – שומרים כטקסט כדי שהאפס בהתחלה לא ייעלם
function asText(v) { return typeof v === "string" && /^[0-9+]/.test(v) ? "'" + v : v; }

function archiveOldOrders() {
  const sheet = getSheet();
  const n = sheet.getLastRow() - 1;
  if (n < 1) return 0;
  const rng = sheet.getRange(2, 1, n, HEADERS.length);
  const vals = rng.getValues(), disp = rng.getDisplayValues();
  const cutoff = Date.now() - ARCHIVE_DAYS * 24 * 3600 * 1000;
  const keep = [], move = {};
  const fix = row => row.map((v, j) => [COL.no, COL.phone, COL.pickupPhone].indexOf(j + 1) !== -1 ? asText(v) : v);
  disp.forEach((d, i) => {
    const t = parseDate(d[COL.date - 1], d[COL.time - 1]);
    if (CLOSED.indexOf(d[COL.status - 1]) !== -1 && t && t < cutoff) {
      const y = d[COL.date - 1].slice(6, 10);
      (move[y] = move[y] || []).push(fix(vals[i]));
    } else keep.push(fix(vals[i]));
  });
  const moved = n - keep.length;
  if (!moved) return 0;
  Object.keys(move).forEach(y => {
    const t = getTab(ARCHIVE_PREFIX + y, HEADERS);
    t.getRange(t.getLastRow() + 1, 1, move[y].length, HEADERS.length).setValues(move[y]);
  });
  rng.clearContent();
  if (keep.length) sheet.getRange(2, 1, keep.length, HEADERS.length).setValues(keep);
  return moved;
}

function anonymizeOld() {
  const cut = new Date();
  cut.setMonth(cut.getMonth() - ANONYMIZE_MONTHS);
  let count = 0;
  getSpreadsheet().getSheets().filter(sh => sh.getName().indexOf(ARCHIVE_PREFIX) === 0).forEach(sh => {
    const n = sh.getLastRow() - 1;
    if (n < 1) return;
    const disp = sh.getRange(2, 1, n, HEADERS.length).getDisplayValues();
    const who = sh.getRange(2, COL.recipient, n, 4).getValues();          // מקבל | יעד | כתובת | טלפון
    const notes = sh.getRange(2, COL.notes, n, 1).getValues();
    let changed = false;
    disp.forEach((d, i) => {
      const t = parseDate(d[COL.date - 1], d[COL.time - 1]);
      if (!t || t >= cut.getTime() || d[COL.recipient - 1] === "—") return;
      who[i] = ["—", who[i][1], who[i][1] || "—", ""];                     // הכתובת המלאה מתחלפת ביעד בלבד
      notes[i] = [""];
      sh.getRange(i + 2, COL.email).setValue("");                          // גם המייל נמחק
      changed = true; count++;
    });
    if (changed) {
      sh.getRange(2, COL.recipient, n, 4).setValues(who.map(r => r.map(asText)));
      sh.getRange(2, COL.notes, n, 1).setValues(notes);
    }
  });
  return count;
}

// להרצה פעם אחת מהעורך: מפעיל את התחזוקה החודשית ומריץ אותה עכשיו
function installMaintenance() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === "monthlyMaintenance")
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("monthlyMaintenance").timeBased().onMonthDay(1).atHour(3).create();
  const r = monthlyMaintenance();
  Logger.log("✅ תחזוקה חודשית הופעלה – תרוץ לבד ב-1 לכל חודש בלילה. עכשיו: " + r.archived + " הזמנות עברו לארכיון, " + r.anonymized + " הזמנות ישנות נוקו מפרטים אישיים.");
}

function removeMorningReport() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === "morningReport")
    .forEach(t => ScriptApp.deleteTrigger(t));
}

function morningReport() {
  const tz = Session.getScriptTimeZone();
  const now = new Date();
  const yest = Utilities.formatDate(new Date(now.getTime() - 24 * 3600 * 1000), tz, "dd/MM/yyyy");
  const month = Utilities.formatDate(now, tz, "MM/yyyy");
  const sheet = getSheet();
  const rows = sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS.length).getDisplayValues() : [];
  const price = r => { const n = Number(r[COL.price - 1]); return isFinite(n) ? n : 0; };
  const y = rows.filter(r => r[COL.date - 1] === yest && r[COL.status - 1] !== "לא פנוי" && r[COL.status - 1] !== "בוטלה");
  const notAvail = rows.filter(r => r[COL.date - 1] === yest && r[COL.status - 1] === "לא פנוי").length;
  const open = rows.filter(r => CLOSED.indexOf(r[COL.status - 1]) === -1);
  const openBy = {};
  open.forEach(r => { openBy[r[COL.customer - 1]] = (openBy[r[COL.customer - 1]] || 0) + 1; });
  const unpaid = rows.filter(r => r[COL.date - 1].slice(3) === month && r[COL.status - 1] === "נמסר" && r[COL.paid - 1] !== "כן");
  const sum = a => a.reduce((t, r) => t + price(r), 0);
  const quota = mailQuota();
  const lines = [
    "🟢 המערכת עובדת" + (quota !== null ? " · מיילים זמינים היום: " + quota : ""),
    "",
    "אתמול (" + yest + "): " + y.length + " משלוחים · ₪" + sum(y) + (notAvail ? " · " + notAvail + " לא פנוי" : ""),
    "פתוחות עכשיו: " + open.length + (open.length ? " (" + Object.keys(openBy).map(k => k + ": " + openBy[k]).join(", ") + ")" : ""),
    "לא שולם החודש: ₪" + sum(unpaid) + " · " + unpaid.length + " משלוחים",
    "",
    "אם המייל הזה לא הגיע עד 08:00 – משהו לא עובד. פתח את דף הניהול ובדוק את הנורית:",
    ADMIN_URL,
  ];
  MailApp.sendEmail({
    to: secret("NOTIFY_EMAIL", NOTIFY_EMAIL) || Session.getEffectiveUser().getEmail(),
    subject: "☀️ בוקר טוב – Ari Delivery: המערכת תקינה",
    body: lines.join("\n"),
  });
}

/* ---------- בדיקת מערכת ----------
   בעורך: בוחרים checkSystem ולוחצים "הפעלה". התוצאה מופיעה למטה ב"יומן ביצוע". */
function checkSystem() {
  const say = s => Logger.log(s);
  say("גרסת קוד: " + CODE_VERSION);
  try {
    const ms = morningStatus();
    if (!ms.keys) say("ℹ️ מורנינג: לא מחובר (אין MORNING_ID / MORNING_SECRET במאפייני הסקריפט)");
    else { morningToken(); say("✅ מורנינג מחובר · " + (ms.live ? "קבלות אמיתיות" : "מצב בדיקה – תצוגה מקדימה בלבד, לא יוצאות קבלות אמיתיות")); }
  } catch (e) { say("❌ מורנינג: " + e.message); }
  try {
    const tr = ScriptApp.getProjectTriggers().map(t => t.getHandlerFunction());
    say((tr.indexOf("morningReport") !== -1 ? "✅" : "⚠️") + " מייל בוקר" + (tr.indexOf("morningReport") !== -1 ? " פעיל" : " לא פעיל – להריץ installMorningReport"));
    say((tr.indexOf("monthlyMaintenance") !== -1 ? "✅" : "⚠️") + " תחזוקה חודשית (ארכיון + פרטיות)" + (tr.indexOf("monthlyMaintenance") !== -1 ? " פעילה" : " לא פעילה – להריץ installMaintenance"));
  } catch (e) {}
  say(pushTok() && pushUsr() ? "✅ התראות לאייפון: Pushover" : NTFY_TOPIC ? "⚠️ התראות לאייפון: ntfy בחינם (לא אמין) – כדאי למלא מפתחות Pushover" : "ℹ️ התראות לאייפון כבויות (אין מפתחות Pushover) – לא נשלח שום דבר החוצה");
  try {
    const ss = getSpreadsheet();
    say("✅ טבלה: " + ss.getName() + " – " + ss.getSheets().map(s => s.getName() + " (" + s.getLastRow() + " שורות, " + s.getMaxColumns() + " עמודות)").join(" | "));
  } catch (e) { say("❌ לא מצליח לפתוח את הטבלה: " + e); return; }
  try { const o = getSheet(); say("✅ לשונית הזמנות: " + o.getName()); } catch (e) { say("❌ לשונית הזמנות: " + e); }
  try {
    const all = readCustomers();
    say("✅ לקוחות שנקראו: " + all.length);
    all.forEach(c => say("   • " + (c.code === DEFAULT_CODE ? DEFAULT_LABEL : c.code) + " – " + (c.name || "") + ": " + c.prices.length + " יעדים" +
      (c.prices.length ? " (" + c.prices.slice(0, 4).map(p => p.label + " " + p.price).join(", ") + (c.prices.length > 4 ? "…" : "") + ")" : "")));
    if (!all.some(c => c.code === "fl4x9")) say("⚠️ הלקוח fl4x9 (פרחי אודי ודורית) לא נמצא בלשונית \"לקוחות\" – בלי זה הדף שלה מציג מחירון ישן");
  } catch (e) { say("❌ שגיאה בקריאת לקוחות/מחירונים: " + e + (e.stack ? " | " + String(e.stack).split("\n")[1] : "")); }
  try {
    const r = JSON.parse(doGetInner({ parameter: { action: "config", code: "fl4x9" } }).getContent());
    say(r.customer ? "✅ הדף של דורית יקבל " + (r.customer.prices || []).length + " יעדים" : "⚠️ הדף של דורית לא יקבל לקוח (customer=null)");
  } catch (e) { say("❌ בקשת המחירון של דורית נכשלת: " + e + (e.stack ? " | " + String(e.stack).split("\n")[1] : "")); }
}

/* ---------- התראה לאייפון (ntfy) ---------- */
function notifyPhone(o) {
  if (pushTok() && pushUsr()) return notifyPushover(o);
  if (!NTFY_TOPIC) return false;
  try {
    const urgent = /דחוף/.test(String(o.when || ""));
    const casual = /^לקוח מזדמן/.test(String(o.customer || ""));
    const prepaid = /מראש/.test(String(o.pay || ""));
    const price = typeof o.price === "number" ? "₪" + o.price : String(o.price || "");
    const title = (o.resync ? "🔁 הזמנה שלא נקלטה – " : urgent ? "⚡ דחוף – " : casual ? "🚙 " : "🚙 הזמנה חדשה – ") + clean(o.customer);
    const message = [clean(o.recipient) + " ← " + clean(o.address), price, clean(o.pay)].filter(String).join(" · ") +
      (prepaid ? " – לבדוק תשלום" : "") + (o.when && !/^רגיל/.test(o.when) && !urgent ? "\n⏱ " + clean(o.when) : "");
    const res = UrlFetchApp.fetch("https://ntfy.sh/", {
      method: "post",
      contentType: "application/json",
      payload: JSON.stringify({ topic: NTFY_TOPIC, title: title, message: message, priority: urgent ? 5 : 4, click: ADMIN_URL }),
      muteHttpExceptions: true,
    });
    return res.getResponseCode() < 300;
  } catch (e) {
    return false;
  }
}

// התראה כללית קצרה לאייפון (למשל: הזמנה בוטלה)
function pushNote(title, message) {
  try {
    if (pushTok() && pushUsr()) {
      UrlFetchApp.fetch("https://api.pushover.net/1/messages.json", { method: "post", muteHttpExceptions: true,
        payload: { token: pushTok(), user: pushUsr(), title: title.slice(0, 240), message: message.slice(0, 1000), priority: "1" } });
    } else if (NTFY_TOPIC) {
      UrlFetchApp.fetch("https://ntfy.sh/", { method: "post", contentType: "application/json", muteHttpExceptions: true,
        payload: JSON.stringify({ topic: NTFY_TOPIC, title: title, message: message, priority: 4, click: ADMIN_URL }) });
    }
  } catch (e) {}
}

/* ---------- Pushover: התראה לכל הזמנה, צלצול חירום לדחוף, "קיבלתי" מההתראה ---------- */
let lastPushError = "";
function notifyPushover(o) {
  lastPushError = "";
  try {
    const urgent = /דחוף/.test(String(o.when || ""));
    const casual = /^לקוח מזדמן/.test(String(o.customer || ""));
    const prepaid = /מראש/.test(String(o.pay || ""));
    const h = v => String(v === undefined || v === null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const price = typeof o.price === "number" ? "₪" + o.price : String(o.price || "");
    const title = (o.resync ? "🔁 הזמנה שלא נקלטה – " : urgent ? "⚡ דחוף – " : casual ? "🚙 " : "🚙 הזמנה חדשה – ") + String(o.customer || "");
    const lines = [
      "<b>" + h(o.recipient) + "</b> ← " + h(o.address),
      [h(o.item), price, h(o.pay)].filter(String).join(" · ") + (prepaid ? " – <b>לבדוק תשלום</b>" : ""),
      o.when && !/^רגיל/.test(o.when) && !urgent ? "⏱ " + h(o.when) : "",
      o.notes ? "📝 " + h(o.notes) : "",
      '<a href="' + ADMIN_URL + '">פתיחת דף הניהול</a>',
    ].filter(String);
    const p = { token: pushTok(), user: pushUsr(), title: title.slice(0, 240), message: lines.join("\n").slice(0, 1000), html: "1" };
    const ack = o.no ? ackUrl(o.no) : "";
    // הקישור בהתראה פותח ישר את דף הניהול – שם מאשרים בלחיצה אחת על "קיבלתי", בלי לעבור דרך דף גוגל וחזרה
    p.url = ADMIN_URL; p.url_title = "פתיחת ההזמנות";
    if (urgent) {
      // צלצול חירום: חוזר כל דקה עד שמאשרים (עד 30 דקות). האישור מסמן "קיבלתי" לבד.
      p.priority = "2"; p.retry = "60"; p.expire = "1800";
      if (ack) p.callback = ack;           // צלצול חירום (כבר לא בשימוש): ההפסקה מסמנת "קיבלתי"
    } else {
      p.priority = "1";                                      // גבוה: מצלצל גם בשעות שקטות של האפליקציה
    }
    const res = UrlFetchApp.fetch("https://api.pushover.net/1/messages.json", { method: "post", payload: p, muteHttpExceptions: true });
    if (res.getResponseCode() >= 300) lastPushError = res.getResponseCode() + " " + res.getContentText().slice(0, 300);
    return res.getResponseCode() < 300;
  } catch (e) {
    lastPushError = String(e);
    return false;
  }
}

// קוד אישור לכל הזמנה (חתימה סודית) – רק מי שקיבל את ההתראה יכול לסמן "קיבלתי"
function ackSecret() {
  const props = PropertiesService.getScriptProperties();
  let s = props.getProperty("ACK_SECRET");
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); props.setProperty("ACK_SECRET", s); }
  return s;
}
function ackToken(no) {
  const sig = Utilities.computeHmacSha256Signature(String(no), ackSecret());
  return Utilities.base64EncodeWebSafe(sig).replace(/=+$/, "").slice(0, 20);
}
function ackUrl(no) {
  let base = "";
  try { base = ScriptApp.getService().getUrl() || ""; } catch (e) {}
  if (!/\/exec$/.test(base)) return "";                    // רק מהפריסה הקבועה
  return base + "?action=ack&no=" + encodeURIComponent(no) + "&t=" + ackToken(no);
}
function ackOrder(q) {
  const no = str(q.no, 30);
  if (!no || String(q.t || "") !== ackToken(no)) return { ok: false, error: "קישור לא תקין" };
  const sheet = getSheet();
  const row = findRow(sheet, no);
  if (!row) return { ok: false, error: "ההזמנה לא נמצאה (אולי נמחקה)" };
  const cur = sheet.getRange(row, COL.status).getDisplayValue();
  if (cur === STATUSES[0]) { sheet.getRange(row, COL.status).setValue("אושרה"); addStatusDropdown(sheet, row); stampStep(sheet, row, "אושרה"); }
  return { ok: true, no: no, status: cur === STATUSES[0] ? "אושרה" : cur,
    recipient: sheet.getRange(row, COL.recipient).getDisplayValue(), dest: sheet.getRange(row, COL.dest).getDisplayValue() };
}
function ackPage(r) {
  const h = v => String(v || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const msg = r.ok
    ? (r.status === "אושרה" ? "סימנת <b>קיבלתי</b>.<br>הלקוח רואה עכשיו \"ארי אישר\"." : "ההזמנה כבר בסטטוס <b>" + h(r.status) + "</b> – לא שיניתי כלום.")
    : h(r.error);
  const html = '<!doctype html><html dir="rtl"><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"></head>' +
    '<body style="font-family:-apple-system,Arial,sans-serif;text-align:center;padding:48px 20px;color:#111">' +
    '<div style="width:84px;height:84px;border-radius:50%;margin:0 auto 16px;display:flex;align-items:center;justify-content:center;background:' + (r.ok ? "#1fbf5a" : "#a1a1aa") + '">' + (r.ok ? '<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>' : '<svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>') + '</div>' +
    (r.ok ? '<div style="font-size:15px;color:#70707a">' + h(r.recipient) + " · " + h(r.dest) + " · #" + h(r.no) + "</div>" : "") +
    '<p style="font-size:20px;line-height:1.5">' + msg + '</p>' +
    // target=_top: דף הניהול נפתח כדף רגיל ולא בתוך המסגרת של גוגל (שם שדות כמו בחירת שעה לא עובדים טוב)
    '<a href="' + ADMIN_URL + '" target="_top" style="display:inline-block;margin-top:12px;background:#ff5a1f;color:#fff;text-decoration:none;padding:14px 22px;border-radius:14px;font-weight:600">פתיחת דף הניהול</a></body></html>';
  return HtmlService.createHtmlOutput(html).setTitle("Ari Delivery").addMetaTag("viewport", "width=device-width, initial-scale=1");
}

// להרצה מהעורך: שולח התראת בדיקה לאייפון
function testNotification() {
  const ok = notifyPhone({ customer: "בדיקה", recipient: "התראת בדיקה", address: "אם קיבלת – זה עובד ✅", price: 0, pay: "", when: "רגיל" });
  Logger.log(ok ? "✅ התראה נשלחה – בדוק את האייפון"
    : pushTok() && pushUsr() ? "❌ Pushover לא שלח: " + lastPushError + " – בדוק את שני המפתחות (pushTok() / pushUsr())"
    : "❌ ההתראה לא נשלחה – חסרים המפתחות של Pushover בראש הקוד");
}
// להרצה מהעורך: התראת חירום לבדיקה (מצלצלת כל דקה עד שמאשרים באפליקציה)
function testUrgentNotification() {
  const ok = notifyPhone({ customer: "בדיקה", recipient: "בדיקת חירום", address: "לאשר באפליקציה כדי להפסיק", price: 0, pay: "", when: "דחוף ⚡" });
  Logger.log(ok ? "✅ התראת חירום נשלחה – אשר אותה ב-Pushover" : "❌ לא נשלחה: " + lastPushError);
}
