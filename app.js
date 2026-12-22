import { firebaseConfig, ADMIN_EMAIL, BUY_MESSAGE } from "./firebase-config.js";
import { parse } from "./parser.js";
const FB = "https://www.gstatic.com/firebasejs/10.12.2/";

const $ = id => document.getElementById(id);
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function btn(text, fn, cls) { const b = el("button", cls, text); b.type = "button"; b.onclick = fn; return b; }
function card(...kids) { const c = el("div", "card stack"); c.append(...kids); return c; }
function tile(title, sub, fn) { const b = btn("", fn, "tile"), s = el("span"); s.append(el("b", null, title), el("span", "mute", sub)); b.append(s, el("span", null, "›")); return b; }
const ls = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { say("Phone me jagah nahi, save nahi hua."); } }
};
const DEF = { theme: "auto", font: 16, shuffle: false, autoNext: false, exp: true, timer: 0, negative: 0, vibrate: true, awake: false };
let cfg = { ...DEF, ...ls.get("cfg", {}) };
let saved = ls.get("saved", {}), wrong = ls.get("wrong", {}), history = ls.get("history", []);
let fs, au, db, auth, user = null, books = null, run = null, tab = "home", stack = [], installEvent = null, clock = null, token = 0, lock = null;
const isAdmin = () => !!user && user.emailVerified && user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase();
function say(t) { $("msg").textContent = t; }

function applyCfg() {
  const dark = cfg.theme === "dark" || (cfg.theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.style.fontSize = cfg.font + "px";
  keepAwake();
}
async function keepAwake() {
  try {
    if (cfg.awake && !lock) { lock = await navigator.wakeLock.request("screen"); lock.onrelease = () => lock = null; }
    else if (!cfg.awake && lock) await lock.release();
  } catch {}
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) keepAwake(); });

// ---------- navigation (phone ka back button bhi chalega) ----------
function open_(page, args = {}) { stack.push({ page, args }); window.history.pushState(null, ""); show(); }
window.onpopstate = () => { if (stack.length) stack.pop(); show(); };
$("back").onclick = () => window.history.back();
document.querySelectorAll("nav button").forEach(b => b.onclick = () => { tab = b.dataset.tab; stack = []; run = null; show(); });

async function show() {
  const my = ++token;
  clearInterval(clock); say(""); scrollTo(0, 0);
  const top = stack.at(-1), page = top ? top.page : tab;
  document.querySelectorAll("nav button").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
  $("back").hidden = !stack.length;
  const v = el("div", "stack");
  $("view").replaceChildren(v);
  try { await pages[page](v, top?.args || {}, () => my === token); }
  catch (e) { console.error(e); if (my === token) say("Kuch gadbad hui: " + (e.code || e.message)); }
}
const title = t => $("title").textContent = t;

// ---------- data ----------
async function getSets(bookId) {
  const s = await fs.getDocs(fs.query(fs.collection(db, "books", bookId, "sets"), fs.orderBy("at")));
  return s.docs.map(d => ({ id: d.id, ...d.data() }));
}

// ---------- book cover ----------
function coverView(b) {
  if (b.cover?.startsWith("data:image/")) { const i = el("img", "cover"); i.src = b.cover; i.alt = ""; return i; }
  return el("span", "cover blank", b.name.trim().split(/\s+/)[0]);
}
// photo ko chhota karke database me rakhte hain
async function shrink(file) {
  const img = await createImageBitmap(file), k = Math.min(1, 480 / Math.max(img.width, img.height));
  const c = el("canvas"); c.width = img.width * k; c.height = img.height * k;
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.75);
}
function photoInput() {
  const l = el("label", "stack"), i = el("input"); i.type = "file"; i.accept = "image/*";
  l.append(el("span", null, "किताब की कवर फोटो"), i);
  return { box: l, input: i };
}
function begin(book, set, mode) {
  const list = parse(set.text).map(q => ({ ...q, id: book.id + "/" + set.id + "/" + q.num }));
  start(book.name + " · " + set.name, list, mode, set.id);
}

// ---------- quiz ----------
function start(name, list, mode, key) {
  if (!list.length) return say("Koi sawal nahi hai.");
  list = [...list];
  if (cfg.shuffle) for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  run = { name, list, mode, key, i: 0, picks: [], end: mode === "test" && cfg.timer ? Date.now() + list.length * cfg.timer * 1000 : 0 };
  open_("quiz");
}
function choose(k) {
  const q = run.list[run.i];
  if (run.mode === "read" || (run.mode === "practice" && run.picks[run.i])) return;
  run.picks[run.i] = k;
  if (run.mode === "practice") {
    record(q, k);
    if (k !== q.ans && cfg.vibrate) navigator.vibrate?.(150);
  }
  show();
  if (cfg.autoNext && run.i < run.list.length - 1) {
    const r = run, i = r.i;
    setTimeout(() => { if (run === r && r.i === i && stack.at(-1)?.page === "quiz") { r.i++; show(); } }, run.mode === "test" ? 300 : 1400);
  }
}
function record(q, k) { if (k === q.ans) delete wrong[q.id]; else wrong[q.id] = q; ls.set("wrong", wrong); }
function finish() {
  const { list, picks, mode, name } = run;
  if (mode === "read") return window.history.back();
  const right = list.filter((q, i) => picks[i] === q.ans).length, tried = list.filter((q, i) => picks[i]).length, bad = tried - right;
  if (mode === "test") list.forEach((q, i) => { if (picks[i]) record(q, picks[i]); });
  const marks = +(right - bad * cfg.negative).toFixed(2);
  if (tried) { history.unshift({ name, mode, right, bad, total: list.length, marks, at: Date.now() }); history = history.slice(0, 100); ls.set("history", history); }
  stack[stack.length - 1] = { page: "result", args: { right, bad, tried, marks } };
  show();
}

const pages = {
  async home(v, _, live) {
    title("पढ़ाई साथी");
    if (!db) { v.append(card(el("b", null, "Setup baaki hai"), el("div", null, "firebase-config.js me apna Firebase config daalein. Steps README.md me hain."))); return; }
    v.append(el("div", "card", "किताबें लोड हो रही हैं…"));
    const s = await fs.getDocs(fs.query(fs.collection(db, "books"), fs.orderBy("at")));
    if (!live()) return;
    books = s.docs.map(d => ({ id: d.id, ...d.data() }));
    v.replaceChildren();
    if (!books.length) return v.append(card(el("div", null, "अभी कोई किताब नहीं है।")));
    const search = el("input"); search.placeholder = "किताब खोजें"; search.type = "search";
    const list = el("div", "stack");
    const draw = () => list.replaceChildren(...books.filter(b => b.name.toLowerCase().includes(search.value.toLowerCase()))
      .map(b => {
        const card = btn("", () => open_("book", { book: b }), "book"), info = el("span", "info");
        info.append(el("strong", null, b.name), el("span", "mute", b.desc || ""), el("span", "badge" + (b.paid ? " paid" : ""), b.paid ? "🔒 Paid" : "Free"));
        card.append(coverView(b), info);
        return card;
      }));
    search.oninput = draw; draw(); v.append(search, list);
  },
  async book(v, { book }, live) {
    title(book.name);
    let sets;
    try { sets = await getSets(book.id); }
    catch (e) {
      if (e.code !== "permission-denied") throw e;
      if (!live()) return;
      v.append(card(coverView(book), el("div", null, BUY_MESSAGE), ...(user ? [el("div", "mute", "Login: " + user.email)] : [btn("Google से लॉगिन करें", login, "on")])));
      return;
    }
    if (!live()) return;
    const head = el("div", "hero"), info = el("span", "info");
    info.append(el("strong", null, book.name), el("span", "mute", book.desc || ""), el("span", "mute", sets.length + " सेट · " + sets.reduce((a, x) => a + x.count, 0) + " सवाल"));
    head.append(coverView(book), info);
    const grid = el("div", "grid");
    const box = (icon, name, sub, color, fn) => { const b = btn("", fn, "box " + color); b.append(el("i", null, icon), el("strong", null, name), el("span", null, sub)); return b; };
    const go = mode => {
      if (!sets.length) return say("इस किताब में अभी कोई सेट नहीं है।");
      if (sets.length === 1) begin(book, sets[0], mode); else open_("pick", { book, sets, mode });
    };
    grid.append(
      box("❓", "प्रश्न-उत्तर", "अभ्यास करें", "c1", () => go("practice")),
      box("📖", "पढ़ें", "उत्तर के साथ", "c2", () => go("read")),
      box("🔁", "रिवीजन", "सेव और गलत सवाल", "c3", () => {
        const list = Object.values({ ...wrong, ...saved }).filter(q => q.id.startsWith(book.id + "/"));
        if (!list.length) return say("अभी कोई सेव या गलत सवाल नहीं है।");
        start(book.name + " · रिवीजन", list, "practice");
      }),
      box("⏱", "टेस्ट", "खुद को परखें", "c4", () => go("test")),
      box("📝", "प्रैक्टिस सेट", sets.length + " सेट", "c5 wide", () => {
        if (!sets.length) return say("इस किताब में अभी कोई सेट नहीं है।");
        open_("pick", { book, sets, mode: "set" });
      }));
    v.append(head, grid);
  },
  pick(v, { book, sets, mode }) {
    title(mode === "set" ? "प्रैक्टिस सेट" : { practice: "प्रश्न-उत्तर", read: "पढ़ें", test: "टेस्ट" }[mode] + ": सेट चुनें");
    for (const x of sets) v.append(tile(x.name, x.count + " सवाल", () => mode === "set" ? open_("setmenu", { book, set: x }) : begin(book, x, mode)));
  },
  setmenu(v, { book, set }) {
    title(set.name);
    v.append(tile("अभ्यास", "जवाब चुनते ही सही-गलत पता चले", () => begin(book, set, "practice")),
      tile("टेस्ट", "नतीजा आख़िर में", () => begin(book, set, "test")),
      tile("पढ़ें", "उत्तर के साथ", () => begin(book, set, "read")));
  },
  quiz(v) {
    if (!run) return;
    const { list, i, picks, mode } = run, q = list[i], pick = picks[i], shown = mode === "read" || (mode === "practice" && pick);
    title(mode === "test" ? "टेस्ट" : mode === "read" ? "पढ़ें" : "अभ्यास");
    const top = el("div", "row mute");
    const time = el("b"), jump = el("input");
    jump.type = "number"; jump.min = 1; jump.max = list.length; jump.placeholder = "क्रम"; jump.style.width = "80px";
    jump.onchange = () => { const n = Math.round(+jump.value); if (n >= 1 && n <= list.length) { run.i = n - 1; show(); } };
    top.append(el("span", "grow", (i + 1) + " / " + list.length), time, jump,
      btn(saved[q.id] ? "★" : "☆", () => { if (saved[q.id]) delete saved[q.id]; else saved[q.id] = q; ls.set("saved", saved); show(); }));
    if (run.end) {
      const tick = () => { const s = Math.max(0, Math.ceil((run.end - Date.now()) / 1000)); time.textContent = "⏱ " + Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); if (!s) { clearInterval(clock); finish(); } };
      clock = setInterval(tick, 1000); setTimeout(tick);
    }
    const c = el("div", "card");
    if (q.ctx) c.append(el("div", "ctx", q.ctx));
    c.append(el("div", "q", q.num + ". " + q.q));
    for (const [k, val] of Object.entries(q.o)) {
      const o = btn("", () => choose(k), "opt"), t = el("span", null, val);
      o.append(el("b", null, k), t);
      if (shown && k === q.ans) { o.classList.add("ok"); t.textContent += " ✓"; }
      else if (shown && pick === k) { o.classList.add("no"); t.textContent += " ✗"; }
      else if (mode === "test" && pick === k) o.classList.add("sel");
      c.append(o);
    }
    if (shown && cfg.exp && q.exp) c.append(el("p", "mute", q.exp));
    const r = el("div", "row");
    r.append(btn("← पिछला", () => { if (run.i) { run.i--; show(); } }, "grow"),
      btn(i < list.length - 1 ? "अगला →" : "पूरा करें", () => { if (run.i < run.list.length - 1) { run.i++; show(); } else finish(); }, "grow on"));
    v.append(top, c, r);
    if (mode === "test") v.append(btn("टेस्ट जमा करें", finish));
  },
  result(v, a) {
    title("नतीजा");
    const { list, picks, name } = run;
    v.append(card(el("div", "big", a.right + " / " + list.length), el("div", null, "सही " + a.right + " · गलत " + a.bad + " · छोड़े " + (list.length - a.tried)), el("div", null, "अंक: " + a.marks)));
    const again = list.filter((q, i) => picks[i] !== q.ans);
    if (again.length) v.append(btn("गलत और छोड़े सवाल दोबारा करें", () => { window.history.back(); setTimeout(() => start(name, again, "practice"), 100); }, "on"));
    v.append(btn("Score share करें", () => share(name + ": " + a.right + "/" + list.length)));
  },
  saved(v) {
    title("सेव किए सवाल");
    const s = Object.values(saved), w = Object.values(wrong);
    v.append(tile("★ सेव सवाल", s.length + " सवाल", () => start("सेव सवाल", s, "practice")),
      tile("✗ गलत हुए सवाल", w.length + " सवाल · सही करने पर हट जाते हैं", () => start("गलत सवाल", w, "practice")),
      tile("रिवीजन पढ़ें", "सेव और गलत सवाल उत्तर के साथ", () => start("रिवीजन", Object.values({ ...wrong, ...saved }), "read")));
  },
  progress(v) {
    title("आपकी प्रगति");
    const done = history.reduce((a, h) => a + h.right + h.bad, 0), right = history.reduce((a, h) => a + h.right, 0);
    v.append(card(el("div", "big", (done ? Math.round(100 * right / done) : 0) + "%"), el("div", null, "कुल हल: " + done + " · सही: " + right + " · प्रयास: " + history.length)));
    for (const h of history) v.append(card(el("b", null, h.name), el("div", "mute", new Date(h.at).toLocaleString("hi-IN") + " · " + (h.mode === "test" ? "टेस्ट" : "अभ्यास") + " · " + h.right + "/" + h.total + " · अंक " + h.marks)));
  },
  settings(v) {
    title("सेटिंग");
    if (auth) v.append(user ? card(el("b", null, user.displayName || "User"), el("div", "mute", user.email), btn("लॉगआउट", () => au.signOut(auth)))
      : card(el("div", null, "Paid किताब के लिए लॉगिन करें।"), btn("Google से लॉगिन करें", login, "on")));
    if (isAdmin()) v.append(tile("🛠 Admin Panel", "किताब और सवाल upload करें", () => open_("admin")));
    const save = () => { ls.set("cfg", cfg); applyCfg(); };
    const check = (key, label) => { const l = el("label", "set"), i = el("input"); i.type = "checkbox"; i.checked = cfg[key]; i.onchange = () => { cfg[key] = i.checked; save(); }; l.append(el("span", null, label), i); return l; };
    const pick = (key, label, opts) => { const l = el("label", "set"), s = el("select"); for (const [val, t] of opts) s.add(new Option(t, val)); s.value = cfg[key]; s.onchange = () => { cfg[key] = typeof DEF[key] === "number" ? +s.value : s.value; save(); }; l.append(el("span", null, label), s); return l; };
    v.append(card(el("b", null, "दिखावट"), pick("theme", "Theme", [["auto", "Auto"], ["light", "Light"], ["dark", "Dark"]]), pick("font", "अक्षर का आकार", [[14, "छोटा"], [16, "सामान्य"], [19, "बड़ा"], [22, "बहुत बड़ा"]]), check("awake", "पढ़ते समय screen चालू रखें")),
      card(el("b", null, "क्विज़"), check("shuffle", "सवाल उलट-पलट कर दें"), check("autoNext", "जवाब के बाद अपने आप अगला"), check("exp", "व्याख्या दिखाएँ"), check("vibrate", "गलत जवाब पर vibrate"),
        pick("timer", "टेस्ट timer (प्रति सवाल)", [[0, "बंद"], [30, "30 सेकंड"], [45, "45 सेकंड"], [60, "60 सेकंड"]]), pick("negative", "Negative marking", [[0, "बंद"], [0.25, "1/4"], [0.33, "1/3"], [0.5, "1/2"]])));
    const file = el("input"); file.type = "file"; file.accept = ".json"; file.hidden = true;
    file.onchange = async () => {
      try {
        const d = JSON.parse(await file.files[0].text());
        saved = d.saved || {}; wrong = d.wrong || {}; history = d.history || [];
        ls.set("saved", saved); ls.set("wrong", wrong); ls.set("history", history); say("Backup वापस आ गया।");
      } catch { say("Backup फ़ाइल सही नहीं है।"); }
    };
    let armed = false;
    const reset = btn("सारी प्रगति मिटाएँ", () => {
      if (!armed) { armed = true; reset.textContent = "पक्का? दोबारा दबाएँ"; return; }
      saved = {}; wrong = {}; history = []; ["saved", "wrong", "history"].forEach(k => localStorage.removeItem(k)); say("प्रगति मिट गई।");
    });
    v.append(card(el("b", null, "App और data"),
      btn("📲 App install करें", async () => { if (installEvent) { installEvent.prompt(); installEvent = null; } else say("Browser के menu (⋮) में 'Add to Home screen' / 'Install app' दबाएँ।"); }),
      btn("App share करें", () => share("पढ़ाई साथी", location.href.split("#")[0])),
      btn("प्रगति का backup डाउनलोड करें", () => { const a = el("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify({ saved, wrong, history })], { type: "application/json" })); a.download = "quiz-backup.json"; a.click(); }),
      btn("Backup वापस लाएँ", () => file.click()), file, reset, el("div", "mute", "Version 1.0")));
  },
  async admin(v, _, live) {
    if (!isAdmin()) return v.append(card(el("div", null, "ये page सिर्फ़ admin के लिए है।")));
    title("Admin Panel");
    const s = await fs.getDocs(fs.query(fs.collection(db, "books"), fs.orderBy("at")));
    if (!live()) return;
    const all = s.docs.map(d => ({ id: d.id, ...d.data() }));
    const name = input("नई किताब का नाम"), desc = input("छोटा विवरण (जैसे JSSC हिंदी)"), paid = el("input"); paid.type = "checkbox";
    const pl = el("label", "set"); pl.append(el("span", null, "Paid किताब"), paid);
    const photo = photoInput();
    v.append(card(el("b", null, "1. नई किताब"), name, desc, photo.box, pl, btn("किताब बनाएँ", guard(async () => {
      if (!name.value.trim()) return say("किताब का नाम लिखें।");
      await fs.addDoc(fs.collection(db, "books"), { name: name.value.trim(), desc: desc.value.trim(), paid: paid.checked, cover: photo.input.files[0] ? await shrink(photo.input.files[0]) : "", at: Date.now() });
      await show(); say("किताब बन गई।");
    }), "on")));
    v.append(el("b", null, "2. किताब चुनकर सवाल डालें"));
    for (const b of all) v.append(tile((b.paid ? "🔒 " : "") + b.name, "सेट जोड़ें, बदलें, हटाएँ", () => open_("manage", { book: b })));
    const email = input("खरीदार का Gmail"), sel = el("select");
    for (const b of all.filter(b => b.paid)) sel.add(new Option(b.name, b.id));
    const access = give => guard(async () => {
      const m = email.value.trim().toLowerCase();
      if (!m.includes("@") || !sel.value) return say("Gmail और paid किताब चुनें।");
      await fs.setDoc(fs.doc(db, "buyers", m), { books: give ? fs.arrayUnion(sel.value) : fs.arrayRemove(sel.value) }, { merge: true });
      say(give ? "Access दे दिया।" : "Access हटा दिया।");
    });
    v.append(card(el("b", null, "3. Paid access"), email, sel, btn("Access दें", access(true), "on"), btn("Access हटाएँ", access(false))));
  },
  async manage(v, { book }, live) {
    if (!isAdmin()) return;
    title(book.name);
    const sets = await getSets(book.id);
    if (!live()) return;
    let editing = null;
    const bname = input("किताब का नाम"); bname.value = book.name;
    const paid = el("input"); paid.type = "checkbox"; paid.checked = !!book.paid;
    const pl = el("label", "set"); pl.append(el("span", null, "Paid किताब"), paid);
    const photo = photoInput();
    v.append(card(coverView(book), bname, photo.box, pl, btn("किताब सेव करें", guard(async () => {
      const change = { name: bname.value.trim() || book.name, paid: paid.checked };
      if (photo.input.files[0]) change.cover = await shrink(photo.input.files[0]);
      await fs.updateDoc(fs.doc(db, "books", book.id), change); Object.assign(book, change); await show(); say("सेव हो गया।");
    }))));
    const name = input("सेट / अध्याय का नाम"), file = el("input"), text = el("textarea"), info = el("div", "mute");
    file.type = "file"; file.accept = ".txt,text/plain"; text.placeholder = "Q: ...\nA) ...\nB) ...\nC) ...\nD) ...\nAns: A\nExp: ...";
    const count = () => { const n = parse(text.value).length, q = (text.value.match(/^\s*Q\s*:/gim) || []).length; info.textContent = n + " सही सवाल" + (q > n ? " · " + (q - n) + " में गलती है (छूट जाएँगे)" : ""); return n; };
    text.oninput = count;
    file.onchange = async () => { if (!file.files[0]) return; text.value = await file.files[0].text(); name.value ||= file.files[0].name.replace(/\.txt$/i, ""); count(); };
    const upload = btn("Upload करें", guard(async () => {
      const n = count();
      if (!n) return say("कोई सही सवाल नहीं मिला। Format जाँचें।");
      if (new Blob([text.value]).size > 900000) return say("फ़ाइल बड़ी है, दो हिस्सों में डालें।");
      upload.disabled = true;
      const data = { name: name.value.trim() || "नया सेट", text: text.value, count: n, at: editing?.at || Date.now() };
      try {
        if (editing) await fs.setDoc(fs.doc(db, "books", book.id, "sets", editing.id), data);
        else await fs.addDoc(fs.collection(db, "books", book.id, "sets"), data);
      } finally { upload.disabled = false; }
      await show(); say(n + " सवाल सेव हुए।");
    }), "on");
    v.append(card(el("b", null, "सेट डालें"), name, file, text, info, upload));
    for (const s of sets) {
      let armed = false;
      const del = btn("हटाएँ", guard(async () => {
        if (!armed) { armed = true; del.textContent = "पक्का? दोबारा दबाएँ"; return; }
        await fs.deleteDoc(fs.doc(db, "books", book.id, "sets", s.id)); await show();
      }));
      const r = el("div", "row");
      r.append(btn("बदलें", () => { editing = s; name.value = s.name; text.value = s.text; upload.textContent = "बदलाव सेव करें"; count(); scrollTo(0, 0); }, "grow"), del);
      v.append(card(el("b", null, s.name), el("div", "mute", s.count + " सवाल"), r));
    }
    let armed = false;
    const delBook = btn("पूरी किताब हटाएँ", guard(async () => {
      if (!armed) { armed = true; delBook.textContent = "सारे सेट मिट जाएँगे। दोबारा दबाएँ"; return; }
      for (const s of await getSets(book.id)) await fs.deleteDoc(fs.doc(db, "books", book.id, "sets", s.id));
      await fs.deleteDoc(fs.doc(db, "books", book.id)); window.history.back();
    }));
    v.append(delBook);
  }
};
function input(ph) { const i = el("input"); i.placeholder = ph; return i; }
function guard(fn) { return async () => { try { await fn(); } catch (e) { say("नहीं हुआ: " + (e.code || e.message)); } }; }
async function share(text, url) {
  try { if (navigator.share) await navigator.share({ text, url }); else { await navigator.clipboard.writeText(text + " " + (url || "")); say("Copy हो गया।"); } } catch {}
}
async function login() {
  try { await au.signInWithPopup(auth, new au.GoogleAuthProvider()); }
  catch (e) { say("लॉगिन नहीं हुआ: " + e.code); }
}

addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvent = e; });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
applyCfg();

async function init() {
  if (firebaseConfig.apiKey.startsWith("PASTE")) return show();
  const [app, a, f] = await Promise.all(["firebase-app.js", "firebase-auth.js", "firebase-firestore.js"].map(x => import(FB + x)));
  au = a; fs = f;
  const fb = app.initializeApp(firebaseConfig);
  auth = au.getAuth(fb);
  db = fs.initializeFirestore(fb, { localCache: fs.persistentLocalCache() });
  au.onAuthStateChanged(auth, u => { user = u; if (stack.at(-1)?.page !== "quiz") show(); });
}
init().catch(e => { console.error(e); say("Connect नहीं हुआ। Internet और config जाँचें।"); show(); });
