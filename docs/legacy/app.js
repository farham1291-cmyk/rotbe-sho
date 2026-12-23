/* مشاوره رتبه شو — نسخهٔ بدون سرور برای GitHub Pages
 * اطلاعات مشاور فقط در مرورگر خود او (رمزگذاری‌شده با رمز مشاور) نگهداری می‌شود.
 * برنامهٔ هر دانش‌آموز به‌صورت «لینک رمزگذاری‌شده» با شماره و رمز همان دانش‌آموز ارسال می‌شود
 * و گزارش دانش‌آموز هم به همین روش به مشاور برمی‌گردد. هیچ اطلاعاتی به سرور فرستاده نمی‌شود.
 */
"use strict";

const DAYS = ["شنبه", "یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه"];
const STORE = "rotbe:coach:";      // + نام کاربری مشاور
const LAST_COACH = "rotbe:lastCoach";
const STUDENT_LINK = "rotbe:studentLink";
const PENDING_REPORT = "rotbe:pendingReport";
const ITER = 150000;
const enc = new TextEncoder(), dec = new TextDecoder();

/* ---------- کمکی‌ها ---------- */
const $app = document.getElementById("app");
const $nav = document.getElementById("topNav");

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "value") el.value = v;
    else if (k === "checked") el.checked = !!v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
function mount(...nodes) { $app.replaceChildren(...nodes); window.scrollTo(0, 0); }
function nav(...nodes) { $nav.replaceChildren(...nodes); }
const fa = n => Number(n || 0).toLocaleString("fa-IR");
function faDate(ts) {
  try { return new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "medium", timeStyle: "short" }).format(new Date(ts)); }
  catch { return new Date(ts).toLocaleString(); }
}
function toLatin(s) {
  return String(s || "").replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d));
}
function normPhone(s) {
  let p = toLatin(s).replace(/\D/g, "");
  if (p.startsWith("0098")) p = "0" + p.slice(4);
  else if (p.startsWith("98") && p.length === 12) p = "0" + p.slice(2);
  else if (p.length === 10 && p.startsWith("9")) p = "0" + p;
  return p;
}
const validPhone = p => /^09\d{9}$/.test(p);
const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), b => b.toString(16).padStart(2, "0")).join("");
let toastTimer;
function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
}
function field(label, input, hint) { return h("label", {}, label, input, hint ? h("small", {}, hint) : null); }
function busy(btn, fn) {
  return async e => {
    e && e.preventDefault();
    btn.disabled = true;
    try { await fn(); } finally { btn.disabled = false; }
  };
}

/* ---------- رمزنگاری ---------- */
const b64u = {
  enc(bytes) { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); },
  dec(str) { const s = atob(str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4)); return Uint8Array.from(s, c => c.charCodeAt(0)); }
};
async function pipeBytes(bytes, stream) {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}
const canZip = typeof CompressionStream === "function" && typeof DecompressionStream === "function";
async function deriveKey(secret, salt) {
  const base = await crypto.subtle.importKey("raw", enc.encode(secret), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: ITER, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
// قالب: [نسخه=1][فشرده=0/1][salt 16][iv 12][ciphertext]
async function sealWithKey(obj, key, salt) {
  let data = enc.encode(JSON.stringify(obj));
  const zipped = canZip ? 1 : 0;
  if (zipped) data = await pipeBytes(data, new CompressionStream("deflate-raw"));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data));
  const out = new Uint8Array(2 + 16 + 12 + ct.length);
  out.set([1, zipped]); out.set(salt, 2); out.set(iv, 18); out.set(ct, 30);
  return b64u.enc(out);
}
async function seal(obj, secret) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return sealWithKey(obj, await deriveKey(secret, salt), salt);
}
function saltOf(token) { return b64u.dec(token).slice(2, 18); }
async function openWithKey(token, key) {
  const raw = b64u.dec(token);
  if (raw[0] !== 1) throw new Error("format");
  let data = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.slice(18, 30) }, key, raw.slice(30)));
  if (raw[1] === 1) {
    if (!canZip) throw new Error("browser");
    data = await pipeBytes(data, new DecompressionStream("deflate-raw"));
  }
  return JSON.parse(dec.decode(data));
}
async function open(token, secret) { return openWithKey(token, await deriveKey(secret, saltOf(token))); }
const studentSecret = (phone, pass) => "rotbe-student|" + normPhone(phone) + "|" + pass;
const coachSecret = (user, pass) => "rotbe-coach|" + user.trim().toLowerCase() + "|" + pass;

/* ---------- وضعیت مشاور ---------- */
let session = null; // {user, key, salt, data}

function emptyPlan() { return { title: "برنامهٔ هفتگی", from: "", days: DAYS.map(name => ({ name, items: [] })) }; }
async function saveCoach() {
  const token = await sealWithKey(session.data, session.key, session.salt);
  localStorage.setItem(STORE + session.user, JSON.stringify({ user: session.user, name: session.data.coach.name, token, savedAt: Date.now() }));
}
function coachRecord(user) {
  try { return JSON.parse(localStorage.getItem(STORE + user.trim().toLowerCase()) || "null"); } catch { return null; }
}
async function loginCoach(user, pass) {
  user = user.trim().toLowerCase();
  const rec = coachRecord(user);
  if (!rec) throw new Error("حسابی با این نام کاربری در این مرورگر نیست. اگر در دستگاه دیگری ثبت‌نام کرده‌اید، فایل پشتیبان را وارد کنید.");
  const salt = saltOf(rec.token);
  const key = await deriveKey(coachSecret(user, pass), salt);
  let data;
  try { data = await openWithKey(rec.token, key); } catch { throw new Error("رمز عبور درست نیست."); }
  session = { user, key, salt, data };
  sessionStorage.setItem("rotbe:active", user);
  localStorage.setItem(LAST_COACH, user);
}
function logout() { session = null; sessionStorage.removeItem("rotbe:active"); location.hash = "#coach"; route(); }

/* ---------- مسیرها ---------- */
function route() {
  const hash = location.hash || "";
  if (hash.startsWith("#s=")) {
    localStorage.setItem(STUDENT_LINK, hash.slice(3));
    history.replaceState(null, "", location.pathname + "#student");
    return studentLogin();
  }
  if (hash.startsWith("#r=")) {
    sessionStorage.setItem(PENDING_REPORT, hash.slice(3));
    history.replaceState(null, "", location.pathname + "#coach");
    return session ? coachPanel() : coachAuth();
  }
  if (hash === "#coach") return session ? coachPanel() : coachAuth();
  if (hash === "#student") return studentLogin();
  if (hash === "#help") return helpPage();
  return landing();
}
window.addEventListener("hashchange", route);

function defaultNav() {
  nav(h("a", { class: "button ghost small", href: "#student" }, "ورود دانش‌آموز"),
      h("a", { class: "button primary small", href: "#coach" }, "ورود مشاور"));
}

/* ---------- صفحهٔ اول ---------- */
function landing() {
  defaultNav();
  mount(
    h("section", { class: "hero" },
      h("div", {},
        h("span", { class: "badge" }, "رایگان و بدون نیاز به نصب"),
        h("h1", { style: "margin-top:10px" }, "مشاوره رتبه شو؛ برنامه‌ریزی و پیگیری درسی دانش‌آموزان"),
        h("p", {}, "مشاور برای هر دانش‌آموز برنامهٔ هفتگی می‌نویسد و با یک لینک امن برایش می‌فرستد. دانش‌آموز با شماره همراه و رمزش وارد می‌شود، کارهایش را تیک می‌زند و گزارش هفته را برای مشاور برمی‌گرداند."),
        h("div", { class: "row" },
          h("a", { class: "button primary", href: "#coach" }, "ثبت‌نام یا ورود مشاور"),
          h("a", { class: "button secondary", href: "#student" }, "ورود دانش‌آموز"),
          h("a", { class: "link", href: "#help" }, "راهنما"))),
      h("img", { src: "../study.webp", alt: "میز مطالعه با کتاب و دفتر", width: 640, height: 480 })),
    h("section", { class: "features" },
      feature("برنامهٔ هفتگی", "درس، مبحث، زمان مطالعه و تعداد تست برای هر روز هفته."),
      feature("لینک رمزدار", "برنامه با شماره و رمز دانش‌آموز رمزگذاری می‌شود و فقط خود او می‌تواند بازش کند."),
      feature("گزارش دانش‌آموز", "دانش‌آموز کارهای انجام‌شده و ساعت مطالعه را ثبت می‌کند و برای مشاور می‌فرستد.")),
    footer());
}
const feature = (t, d) => h("div", { class: "card" }, h("h3", {}, t), h("p", {}, d));
const footer = () => h("footer", {}, "مشاوره رتبه شو · اطلاعات فقط در مرورگر شما ذخیره می‌شود");

function helpPage() {
  defaultNav();
  const li = t => h("li", {}, t);
  mount(h("div", { class: "card stack", style: "max-width:760px;margin:auto" },
    h("h1", { style: "font-size:1.4rem" }, "راهنمای استفاده"),
    h("h2", { class: "section-title" }, "مشاور"),
    h("ol", {}, li("در «ورود مشاور» ثبت‌نام کنید: نام، نام کاربری و رمز."),
      li("دانش‌آموز را با نام، شماره همراه و یک رمز اضافه کنید."),
      li("برنامهٔ هفتگی او را بنویسید و «ساخت لینک دانش‌آموز» را بزنید."),
      li("لینک را با پیامک، واتساپ، ایتا یا هر پیام‌رسانی برای دانش‌آموز بفرستید و رمز را جداگانه به او بگویید."),
      li("گزارشی را که دانش‌آموز می‌فرستد باز کنید تا در پروندهٔ او ثبت شود.")),
    h("h2", { class: "section-title" }, "دانش‌آموز"),
    h("ol", {}, li("لینکی را که مشاور فرستاده باز کنید."),
      li("شماره همراه و رمزی را که مشاور داده وارد کنید."),
      li("کارهای انجام‌شده را تیک بزنید و ساعت مطالعهٔ هر روز را بنویسید."),
      li("«ارسال گزارش به مشاور» را بزنید و لینک گزارش را برای مشاور بفرستید.")),
    h("div", { class: "warn" }, "مهم: اطلاعات مشاور فقط در همین مرورگر ذخیره می‌شود. هر هفته از «فایل پشتیبان» یک نسخه بگیرید. با پاک کردن اطلاعات مرورگر یا عوض کردن دستگاه، فقط با همین فایل می‌توانید اطلاعات را برگردانید."),
    h("a", { class: "button secondary", href: "#" }, "بازگشت")));
}

/* ---------- ثبت‌نام و ورود مشاور ---------- */
function coachAuth(mode) {
  defaultNav();
  const last = localStorage.getItem(LAST_COACH);
  mode = mode || (last && coachRecord(last) ? "login" : "register");
  const err = h("p", { class: "error", role: "alert" });
  const tab = (m, t) => h("button", { type: "button", role: "tab", "aria-selected": String(mode === m), onclick: () => coachAuth(m) }, t);
  let form;
  if (mode === "login") {
    const u = h("input", { name: "username", autocomplete: "username", dir: "ltr", required: true, value: last || "" });
    const p = h("input", { name: "password", type: "password", autocomplete: "current-password", dir: "ltr", required: true });
    const btn = h("button", { class: "button primary", type: "submit" }, "ورود به پنل");
    form = h("form", { class: "stack" }, field("نام کاربری", u), field("رمز عبور", p), err, btn);
    form.addEventListener("submit", busy(btn, async () => {
      err.textContent = "";
      try { await loginCoach(u.value, p.value); coachPanel(); toast("خوش آمدید"); }
      catch (e) { err.textContent = e.message; }
    }));
  } else if (mode === "register") {
    const n = h("input", { name: "name", autocomplete: "name", required: true, maxlength: 60 });
    const u = h("input", { name: "username", autocomplete: "username", dir: "ltr", required: true, maxlength: 40, placeholder: "مثلاً ali.moshaver" });
    const p = h("input", { name: "password", type: "password", autocomplete: "new-password", dir: "ltr", required: true, minlength: 8 });
    const p2 = h("input", { name: "password2", type: "password", autocomplete: "new-password", dir: "ltr", required: true });
    const btn = h("button", { class: "button primary", type: "submit" }, "ثبت‌نام و ورود");
    form = h("form", { class: "stack" }, field("نام و نام خانوادگی", n), field("نام کاربری (انگلیسی)", u),
      field("رمز عبور", p, "دست‌کم ۸ کاراکتر. این رمز قابل بازیابی نیست؛ آن را جایی یادداشت کنید."), field("تکرار رمز عبور", p2), err, btn);
    form.addEventListener("submit", busy(btn, async () => {
      err.textContent = "";
      const user = toLatin(u.value).trim().toLowerCase();
      if (!/^[a-z0-9._-]{3,40}$/.test(user)) return err.textContent = "نام کاربری فقط با حروف انگلیسی، عدد، نقطه یا خط تیره و دست‌کم ۳ حرف باشد.";
      if (p.value.length < 8) return err.textContent = "رمز عبور باید دست‌کم ۸ کاراکتر باشد.";
      if (p.value !== p2.value) return err.textContent = "تکرار رمز با خود رمز یکی نیست.";
      if (coachRecord(user)) return err.textContent = "این نام کاربری در این مرورگر وجود دارد. از بخش «ورود» وارد شوید.";
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const key = await deriveKey(coachSecret(user, p.value), salt);
      session = { user, key, salt, data: { v: 1, coach: { name: n.value.trim(), user }, students: [], createdAt: Date.now() } };
      await saveCoach();
      sessionStorage.setItem("rotbe:active", user);
      localStorage.setItem(LAST_COACH, user);
      coachPanel(); toast("حساب مشاور ساخته شد");
    }));
  } else {
    const file = h("input", { type: "file", accept: ".json,application/json" });
    form = h("form", { class: "stack" },
      h("p", { class: "muted" }, "فایل پشتیبانی را که از پنل مشاور گرفته‌اید انتخاب کنید. بعد با همان نام کاربری و رمز وارد شوید."),
      field("فایل پشتیبان", file), err);
    file.addEventListener("change", async () => {
      err.textContent = "";
      try {
        const rec = JSON.parse(await file.files[0].text());
        if (!rec || rec.app !== "rotbe-sho" || !rec.user || !rec.token) throw 0;
        const cur = coachRecord(rec.user);
        if (cur && cur.savedAt > rec.savedAt && !confirm("اطلاعات این حساب در این مرورگر جدیدتر از فایل است. فایل جایگزین شود؟")) return;
        localStorage.setItem(STORE + rec.user, JSON.stringify({ user: rec.user, name: rec.name, token: rec.token, savedAt: rec.savedAt }));
        localStorage.setItem(LAST_COACH, rec.user);
        toast("فایل پشتیبان وارد شد؛ اکنون وارد شوید");
        coachAuth("login");
      } catch { err.textContent = "این فایل، فایل پشتیبان مشاوره رتبه شو نیست."; }
    });
  }
  const pending = sessionStorage.getItem(PENDING_REPORT);
  mount(h("div", { class: "auth card stack" },
    h("h1", {}, "پنل مشاور"),
    pending ? h("div", { class: "note" }, "یک گزارش دانش‌آموز رسیده است. پس از ورود، در پروندهٔ او ثبت می‌شود.") : null,
    h("div", { class: "tabs", role: "tablist" }, tab("login", "ورود"), tab("register", "ثبت‌نام"), tab("import", "فایل پشتیبان")),
    form));
}

/* ---------- پنل مشاور ---------- */
let selectedId = null;
async function coachPanel() {
  if (!session) return coachAuth();
  nav(h("span", { class: "who" }, session.data.coach.name),
      h("button", { class: "button ghost small", onclick: downloadBackup }, "فایل پشتیبان"),
      h("button", { class: "button ghost small", onclick: logout }, "خروج"));
  const pending = sessionStorage.getItem(PENDING_REPORT);
  if (pending) { sessionStorage.removeItem(PENDING_REPORT); await importReport(pending); }
  const st = session.data.students;
  if (!st.find(s => s.id === selectedId)) selectedId = st[0] ? st[0].id : null;
  const current = st.find(s => s.id === selectedId);
  mount(
    h("div", { class: "row between", style: "margin-bottom:16px" },
      h("h1", { style: "font-size:1.35rem" }, "سلام، ", session.data.coach.name),
      h("span", { class: "muted" }, fa(st.length), " دانش‌آموز")),
    backupReminder(),
    h("div", { class: "panel" },
      h("aside", { class: "stack" },
        h("div", { class: "card stack" },
          h("h2", { class: "section-title" }, "دانش‌آموزان"),
          st.length ? h("div", { class: "students" }, st.map(s => h("button", {
            class: "student-btn", "aria-current": String(s.id === selectedId),
            onclick: () => { selectedId = s.id; coachPanel(); }
          }, h("span", {}, s.name, h("small", { dir: "ltr" }, s.phone)),
             s.reports && s.reports.length ? h("span", { class: "badge ok" }, fa(s.reports.length), " گزارش") : null)))
            : h("p", { class: "muted" }, "هنوز دانش‌آموزی اضافه نکرده‌اید.")),
        addStudentCard()),
      current ? studentEditor(current) : h("div", { class: "card stack" },
        h("h2", { class: "section-title" }, "شروع کار"),
        h("p", {}, "از فرم «افزودن دانش‌آموز» اولین دانش‌آموز را اضافه کنید. بعد برای او برنامهٔ هفتگی بنویسید و لینکش را بفرستید."))),
    footer());
}

function backupReminder() {
  const at = session.data.lastBackup || 0;
  if (Date.now() - at < 7 * 864e5) return null;
  return h("div", { class: "warn row between", style: "margin-bottom:16px" },
    h("span", {}, at ? "بیش از یک هفته از آخرین فایل پشتیبان گذشته است." : "هنوز فایل پشتیبان نگرفته‌اید. اطلاعات فقط در همین مرورگر است."),
    h("button", { class: "button secondary small", onclick: downloadBackup }, "گرفتن فایل پشتیبان"));
}

async function downloadBackup() {
  session.data.lastBackup = Date.now();
  await saveCoach();
  const rec = JSON.parse(localStorage.getItem(STORE + session.user));
  const blob = new Blob([JSON.stringify({ app: "rotbe-sho", v: 1, ...rec }, null, 1)], { type: "application/json" });
  const a = h("a", { href: URL.createObjectURL(blob), download: `rotbe-sho-${session.user}-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast("فایل پشتیبان دانلود شد (رمزگذاری‌شده)");
  if ((location.hash || "#coach") === "#coach") coachPanel();
}

function addStudentCard() {
  const n = h("input", { required: true, maxlength: 60 });
  const ph = h("input", { required: true, dir: "ltr", inputmode: "numeric", placeholder: "09123456789" });
  const g = h("input", { maxlength: 60, placeholder: "مثلاً دوازدهم تجربی" });
  const pw = h("input", { required: true, dir: "ltr", minlength: 6, value: suggestPass() });
  const err = h("p", { class: "error", role: "alert" });
  const btn = h("button", { class: "button primary", type: "submit" }, "افزودن دانش‌آموز");
  const form = h("form", { class: "card stack" }, h("h2", { class: "section-title" }, "افزودن دانش‌آموز"),
    field("نام و نام خانوادگی", n), field("شماره همراه", ph), field("پایه و رشته", g),
    field("رمز دانش‌آموز", pw, "این رمز را جداگانه به دانش‌آموز بدهید."), err, btn);
  form.addEventListener("submit", busy(btn, async () => {
    err.textContent = "";
    const phone = normPhone(ph.value);
    if (!validPhone(phone)) return err.textContent = "شماره همراه را درست وارد کنید؛ مثل 09123456789.";
    if (toLatin(pw.value).length < 6) return err.textContent = "رمز دانش‌آموز دست‌کم ۶ کاراکتر باشد.";
    if (session.data.students.some(s => s.phone === phone)) return err.textContent = "این شماره قبلاً اضافه شده است.";
    const s = { id: uid(), name: n.value.trim(), phone, grade: g.value.trim(), pass: toLatin(pw.value), plan: emptyPlan(), note: "", reports: [], createdAt: Date.now() };
    session.data.students.push(s);
    selectedId = s.id;
    await saveCoach();
    toast("دانش‌آموز اضافه شد");
    coachPanel();
  }));
  return form;
}
function suggestPass() {
  const a = "abcdefghjkmnpqrstuvwxyz23456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), b => a[b % a.length]).join("");
}

function studentEditor(s) {
  const plan = s.plan;
  const title = h("input", { value: plan.title, maxlength: 80 });
  const from = h("input", { value: plan.from || "", maxlength: 40, placeholder: "مثلاً ۱ دی تا ۷ دی" });
  const note = h("textarea", { maxlength: 2000, placeholder: "توصیه‌ها و پیام شما برای دانش‌آموز" }, s.note || "");
  const daysBox = h("div", { class: "days" });

  function readForm() {
    plan.title = title.value.trim() || "برنامهٔ هفتگی";
    plan.from = from.value.trim();
    s.note = note.value.trim();
    daysBox.querySelectorAll(".day").forEach((dayEl, di) => {
      plan.days[di].items = [...dayEl.querySelectorAll(".item:not(.item-labels)")].map(r => {
        const [sub, top, min, q] = r.querySelectorAll("input");
        return { s: sub.value.trim(), t: top.value.trim(), m: +toLatin(min.value) || 0, q: +toLatin(q.value) || 0 };
      }).filter(i => i.s || i.t);
    });
  }
  function itemRow(it) {
    const row = h("div", { class: "item" },
      h("input", { value: it.s || "", placeholder: "درس", "aria-label": "درس", maxlength: 40 }),
      h("input", { value: it.t || "", placeholder: "مبحث یا صفحه", "aria-label": "مبحث", maxlength: 120 }),
      h("input", { value: it.m || "", placeholder: "دقیقه", "aria-label": "زمان به دقیقه", inputmode: "numeric", dir: "ltr" }),
      h("input", { value: it.q || "", placeholder: "تست", "aria-label": "تعداد تست", inputmode: "numeric", dir: "ltr" }),
      h("button", { type: "button", class: "icon-btn del", title: "حذف", "aria-label": "حذف ردیف", onclick: () => row.remove() }, "×"));
    return row;
  }
  function drawDays() {
    daysBox.replaceChildren(...plan.days.map((d) => {
      const list = h("div", {}, h("div", { class: "item item-labels", "aria-hidden": "true" },
        h("span", {}, "درس"), h("span", {}, "مبحث"), h("span", {}, "دقیقه"), h("span", {}, "تست"), h("span", {})),
        d.items.map(itemRow));
      return h("div", { class: "day" },
        h("div", { class: "day-head" }, h("h3", {}, d.name),
          h("button", { type: "button", class: "button secondary small", onclick: () => list.append(itemRow({})) }, "+ افزودن ردیف")),
        list);
    }));
  }
  drawDays();

  const saveBtn = h("button", { class: "button secondary", type: "button" }, "ذخیرهٔ برنامه");
  saveBtn.addEventListener("click", busy(saveBtn, async () => { readForm(); await saveCoach(); toast("برنامه ذخیره شد"); }));
  const shareBox = h("div", { class: "share-box stack" });
  const linkBtn = h("button", { class: "button primary", type: "button" }, "ساخت لینک دانش‌آموز");
  linkBtn.addEventListener("click", busy(linkBtn, async () => {
    readForm();
    const total = plan.days.reduce((n, d) => n + d.items.length, 0);
    if (!total) { toast("دست‌کم یک ردیف برای برنامه بنویسید"); return; }
    s.sentAt = Date.now();
    await saveCoach();
    const payload = { kind: "plan", v: 1, sid: s.id, coach: session.data.coach.name, student: s.name, grade: s.grade, plan, note: s.note, sentAt: s.sentAt };
    const token = await seal(payload, studentSecret(s.phone, s.pass));
    const url = location.origin + location.pathname + "#s=" + token;
    const msg = `${s.name} عزیز، برنامهٔ جدید مشاوره رتبه شو آماده است. لینک را باز کنید و با شماره همراه و رمز خود وارد شوید:\n${url}`;
    shareBox.replaceChildren(
      h("p", { class: "note" }, "این لینک را برای ", s.name, " بفرستید. رمز (", h("b", { dir: "ltr" }, s.pass), ") را اگر قبلاً نداده‌اید، جداگانه بگویید."),
      h("textarea", { readonly: true, onfocus: e => e.target.select() }, url),
      shareButtons(msg, url, s.phone));
  }));

  const resetBtn = h("button", { class: "button secondary small", type: "button" }, "تغییر رمز دانش‌آموز");
  resetBtn.addEventListener("click", busy(resetBtn, async () => {
    const np = prompt("رمز تازهٔ دانش‌آموز (دست‌کم ۶ کاراکتر). لینک‌های قبلی با رمز قدیم باز می‌شوند؛ پس از تغییر، لینک تازه بفرستید.", suggestPass());
    if (np == null) return;
    if (toLatin(np).length < 6) return toast("رمز کوتاه است");
    s.pass = toLatin(np); await saveCoach(); toast("رمز تغییر کرد"); coachPanel();
  }));
  const delBtn = h("button", { class: "button secondary small danger", type: "button" }, "حذف دانش‌آموز");
  delBtn.addEventListener("click", busy(delBtn, async () => {
    if (!confirm(`پروندهٔ «${s.name}» با همهٔ گزارش‌ها حذف شود؟`)) return;
    session.data.students = session.data.students.filter(x => x.id !== s.id);
    selectedId = null; await saveCoach(); toast("حذف شد"); coachPanel();
  }));
  const clearBtn = h("button", { class: "button secondary small", type: "button" }, "پاک کردن برنامه برای هفتهٔ بعد");
  clearBtn.addEventListener("click", () => {
    if (!confirm("همهٔ ردیف‌های برنامه پاک شوند؟ (گزارش‌ها می‌مانند)")) return;
    s.plan = emptyPlan(); coachPanel();
  });

  return h("section", { class: "stack" },
    h("div", { class: "card stack" },
      h("div", { class: "row between" },
        h("div", {}, h("h2", { class: "section-title" }, s.name), h("small", {}, h("span", { dir: "ltr" }, s.phone), s.grade ? " · " + s.grade : "", " · رمز: ", h("b", { dir: "ltr" }, s.pass))),
        h("div", { class: "row" }, resetBtn, delBtn)),
      s.sentAt ? h("small", {}, "آخرین لینک ساخته‌شده: ", faDate(s.sentAt)) : null),
    h("div", { class: "card stack" },
      h("div", { class: "row between" }, h("h2", { class: "section-title" }, "برنامهٔ هفتگی"), clearBtn),
      h("div", { class: "grid2" }, field("عنوان برنامه", title), field("بازهٔ زمانی", from)),
      daysBox,
      field("پیام مشاور", note),
      h("div", { class: "row" }, linkBtn, saveBtn),
      shareBox),
    reportsCard(s));
}

function shareButtons(msg, url, phone) {
  const copy = h("button", { class: "button secondary small", type: "button" }, "کپی لینک");
  copy.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(msg); toast("کپی شد"); }
    catch { toast("لینک را از کادر بالا انتخاب و کپی کنید"); }
  });
  return h("div", { class: "row" }, copy,
    navigator.share ? h("button", { class: "button secondary small", type: "button", onclick: () => navigator.share({ title: "مشاوره رتبه شو", text: msg }).catch(() => {}) }, "اشتراک‌گذاری") : null,
    phone ? h("a", { class: "button secondary small", href: `sms:${phone}?body=${encodeURIComponent(msg)}` }, "پیامک") : null,
    h("a", { class: "button secondary small", href: "https://wa.me/?text=" + encodeURIComponent(msg), target: "_blank", rel: "noopener" }, "واتساپ"),
    h("a", { class: "button secondary small", href: "https://t.me/share/url?url=" + encodeURIComponent(url) + "&text=" + encodeURIComponent("گزارش/برنامهٔ مشاوره رتبه شو"), target: "_blank", rel: "noopener" }, "تلگرام"));
}

function reportsCard(s) {
  const reps = (s.reports || []).slice().sort((a, b) => b.at - a.at);
  return h("div", { class: "card stack" },
    h("h2", { class: "section-title" }, "گزارش‌های دانش‌آموز"),
    reps.length ? reps.map(r => reportView(r)) : h("p", { class: "muted" }, "هنوز گزارشی نرسیده است. وقتی دانش‌آموز لینک گزارش را فرستاد، آن را باز کنید تا اینجا ثبت شود."));
}
function reportView(r) {
  const pct = r.total ? Math.round(100 * r.done / r.total) : 0;
  return h("div", { class: "report stack" },
    h("div", { class: "row between" }, h("b", {}, r.title || "گزارش"), h("small", {}, faDate(r.at))),
    h("div", { class: "progress", "aria-label": `پیشرفت ${pct} درصد` }, h("span", { style: `width:${pct}%` })),
    h("small", {}, fa(r.done), " از ", fa(r.total), " کار انجام شد (", fa(pct), "٪) · ", fa(r.hours), " ساعت مطالعه"),
    h("ul", {}, (r.days || []).filter(d => d.items.length || d.hours).map(d =>
      h("li", {}, d.name, ": ", fa(d.items.filter(i => i.d).length), " از ", fa(d.items.length), d.hours ? ` · ${fa(d.hours)} ساعت` : "",
        d.items.some(i => !i.d) ? h("small", {}, " — انجام نشده: ", d.items.filter(i => !i.d).map(i => i.s).join("، ")) : null))),
    r.text ? h("p", { class: "note" }, r.text) : null);
}

async function importReport(token) {
  for (const s of session.data.students) {
    let r;
    try { r = await open(token, studentSecret(s.phone, s.pass)); } catch { continue; }
    if (r.kind !== "report" || r.sid !== s.id) continue;
    s.reports = s.reports || [];
    if (s.reports.some(x => x.at === r.at)) { selectedId = s.id; toast("این گزارش قبلاً ثبت شده بود"); return; }
    s.reports.push({ at: r.at, title: r.title, done: r.done, total: r.total, hours: r.hours, days: r.days, text: r.text });
    selectedId = s.id;
    await saveCoach();
    toast(`گزارش ${s.name} ثبت شد`);
    return;
  }
  toast("این گزارش به هیچ‌کدام از دانش‌آموزان شما نمی‌خورد (شاید رمز دانش‌آموز عوض شده است)");
}

/* ---------- دانش‌آموز ---------- */
let student = null; // {phone, pass, data}
function studentLogin() {
  nav(h("a", { class: "button ghost small", href: "#coach" }, "ورود مشاور"));
  const token = localStorage.getItem(STUDENT_LINK);
  if (!token) {
    return mount(h("div", { class: "auth card stack" },
      h("h1", {}, "ورود دانش‌آموز"),
      h("p", {}, "برای ورود، لینکی را که مشاورتان فرستاده باز کنید. بعد شماره همراه و رمزی را که مشاور داده وارد کنید."),
      h("p", { class: "muted" }, "اگر لینک را دارید ولی این صفحه باز شده، لینک را کامل در نوار نشانی مرورگر بچسبانید."),
      pasteLinkForm()));
  }
  const ph = h("input", { required: true, dir: "ltr", inputmode: "numeric", autocomplete: "tel", placeholder: "09123456789", value: localStorage.getItem("rotbe:studentPhone") || "" });
  const pw = h("input", { required: true, dir: "ltr", type: "password", autocomplete: "current-password" });
  const err = h("p", { class: "error", role: "alert" });
  const btn = h("button", { class: "button primary", type: "submit" }, "ورود به برنامهٔ من");
  const form = h("form", { class: "auth card stack" }, h("h1", {}, "ورود دانش‌آموز"),
    h("p", { class: "muted" }, "شماره همراه و رمزی را که مشاورتان داده وارد کنید."),
    field("شماره همراه", ph), field("رمز", pw), err, btn,
    h("details", {}, h("summary", { class: "muted" }, "لینک تازه‌ای از مشاور گرفته‌اید؟"), pasteLinkForm()));
  form.addEventListener("submit", busy(btn, async () => {
    err.textContent = "";
    const phone = normPhone(ph.value);
    try {
      const data = await open(token, studentSecret(phone, toLatin(pw.value)));
      if (data.kind !== "plan") throw 0;
      student = { phone, pass: toLatin(pw.value), data };
      localStorage.setItem("rotbe:studentPhone", phone);
      studentPanel();
    } catch { err.textContent = "شماره یا رمز درست نیست، یا این لینک برای شما نیست."; }
  }));
  mount(form);
}
function pasteLinkForm() {
  const inp = h("input", { dir: "ltr", placeholder: "لینک مشاور را اینجا بچسبانید" });
  const f = h("form", { class: "stack", style: "margin-top:8px" }, inp, h("button", { class: "button secondary", type: "submit" }, "باز کردن لینک"));
  f.addEventListener("submit", e => {
    e.preventDefault();
    const m = inp.value.match(/#s=([A-Za-z0-9_-]+)/);
    if (!m) return toast("این لینک درست نیست");
    location.hash = "#s=" + m[1];
  });
  return f;
}

function progressKey() { return "rotbe:progress:" + student.data.sid + ":" + student.data.sentAt; }
function loadProgress() {
  try { return JSON.parse(localStorage.getItem(progressKey())) || {}; } catch { return {}; }
}
function studentPanel() {
  if (!student) return studentLogin();
  const d = student.data;
  nav(h("span", { class: "who" }, d.student),
      h("button", { class: "button ghost small", onclick: () => { student = null; studentLogin(); } }, "خروج"));
  const prog = loadProgress();
  prog.done = prog.done || {}; prog.hours = prog.hours || {}; prog.text = prog.text || "";
  const save = () => localStorage.setItem(progressKey(), JSON.stringify(prog));
  const total = d.plan.days.reduce((n, day) => n + day.items.length, 0);
  const stats = h("div", { class: "stats" });
  const bar = h("span", {});
  function counts() {
    let done = 0;
    d.plan.days.forEach((day, di) => day.items.forEach((_, ii) => { if (prog.done[di + "-" + ii]) done++; }));
    const hours = Object.values(prog.hours).reduce((a, b) => a + (+b || 0), 0);
    return { done, hours };
  }
  function drawStats() {
    const c = counts(); const pct = total ? Math.round(100 * c.done / total) : 0;
    bar.style.width = pct + "%";
    stats.replaceChildren(
      h("div", { class: "stat" }, h("small", {}, "انجام‌شده"), h("b", {}, fa(c.done), " از ", fa(total))),
      h("div", { class: "stat" }, h("small", {}, "پیشرفت"), h("b", {}, fa(pct), "٪")),
      h("div", { class: "stat" }, h("small", {}, "ساعت مطالعه"), h("b", {}, fa(c.hours))));
  }
  drawStats();
  const days = d.plan.days.map((day, di) => {
    if (!day.items.length) return null;
    const hrs = h("input", { value: prog.hours[di] || "", inputmode: "decimal", dir: "ltr", style: "width:90px", "aria-label": `ساعت مطالعهٔ ${day.name}`, placeholder: "ساعت" });
    hrs.addEventListener("input", () => { prog.hours[di] = parseFloat(toLatin(hrs.value)) || 0; save(); drawStats(); });
    return h("div", { class: "card" },
      h("div", { class: "day-head" }, h("h3", {}, day.name), h("label", { class: "row", style: "font-weight:500" }, "ساعت مطالعه:", hrs)),
      day.items.map((it, ii) => {
        const k = di + "-" + ii;
        const cb = h("input", { type: "checkbox", checked: !!prog.done[k] });
        const wrap = h("div", { class: "task" + (prog.done[k] ? " done" : "") },
          h("label", {}, cb, h("span", {}, h("span", { class: "t-main" }, it.s, it.t ? " — " + it.t : ""),
            h("span", { class: "t-meta", style: "display:block" }, [it.m ? fa(it.m) + " دقیقه" : "", it.q ? fa(it.q) + " تست" : ""].filter(Boolean).join(" · ")))));
        cb.addEventListener("change", () => { prog.done[k] = cb.checked; wrap.classList.toggle("done", cb.checked); save(); drawStats(); });
        return wrap;
      }));
  });
  const txt = h("textarea", { maxlength: 1500, placeholder: "توضیح برای مشاور: چه چیزی سخت بود؟ چه سؤالی دارید؟" }, prog.text);
  txt.addEventListener("input", () => { prog.text = txt.value; save(); });
  const shareBox = h("div", { class: "share-box stack" });
  const sendBtn = h("button", { class: "button primary", type: "button" }, "ارسال گزارش به مشاور");
  sendBtn.addEventListener("click", busy(sendBtn, async () => {
    const c = counts();
    const rep = {
      kind: "report", v: 1, sid: d.sid, at: Date.now(), title: d.plan.title + (d.plan.from ? " (" + d.plan.from + ")" : ""),
      done: c.done, total, hours: c.hours, text: prog.text.trim(),
      days: d.plan.days.map((day, di) => ({ name: day.name, hours: prog.hours[di] || 0, items: day.items.map((it, ii) => ({ s: it.s + (it.t ? " " + it.t : ""), d: !!prog.done[di + "-" + ii] })) }))
    };
    const token = await seal(rep, studentSecret(student.phone, student.pass));
    const url = location.origin + location.pathname + "#r=" + token;
    const msg = `گزارش ${d.student} در مشاوره رتبه شو:\n${url}`;
    shareBox.replaceChildren(
      h("p", { class: "note" }, "این لینک را برای مشاورتان بفرستید. فقط مشاور شما می‌تواند آن را باز کند."),
      h("textarea", { readonly: true, onfocus: e => e.target.select() }, url),
      shareButtons(msg, url, null));
  }));
  mount(
    h("div", { class: "stack" },
      h("div", { class: "card stack" },
        h("div", { class: "row between" },
          h("div", {}, h("h1", { style: "font-size:1.35rem" }, d.plan.title), h("small", {}, "مشاور: ", d.coach, d.plan.from ? " · " + d.plan.from : "", " · ارسال: ", faDate(d.sentAt))),
          h("button", { class: "button secondary small no-print", onclick: () => print() }, "چاپ برنامه")),
        h("div", { class: "progress" }, bar), stats,
        d.note ? h("div", { class: "note" }, h("b", {}, "پیام مشاور: "), d.note) : null),
      days,
      h("div", { class: "card stack no-print" }, h("h2", { class: "section-title" }, "گزارش هفته"), txt, sendBtn, shareBox)),
    footer());
}

/* ---------- شروع ---------- */
if (!window.crypto || !crypto.subtle) {
  mount(h("div", { class: "card" }, "این مرورگر قدیمی است یا سایت با https باز نشده است. لطفاً سایت را با Chrome تازه باز کنید."));
} else {
  route();
}
