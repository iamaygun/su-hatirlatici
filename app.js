'use strict';
const $ = id => document.getElementById(id);
const KEY = 'su-hatirlatici';
const MIN = 60000;
const LATE = 5 * MIN; // bundan eski alarmlar çalmaz, "kaçırıldı" diye gösterilir
const pad = n => String(n).padStart(2, '0');
const hhmm = d => pad(d.getHours()) + ':' + pad(d.getMinutes());
const dayKey = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());

let s = { alarms: [], glass: 250, goal: 2000, day: dayKey(), log: [], last: Date.now(), snooze: 0, awake: false };
try { Object.assign(s, JSON.parse(localStorage.getItem(KEY)) || {}); } catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} };

/* ---------- Ses ---------- */
let ctx, beepTimer, ringing = false;
function unlock() {
  try {
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  } catch {}
}
addEventListener('pointerdown', unlock);
addEventListener('keydown', unlock);
function beep() {
  if (navigator.vibrate) navigator.vibrate([400, 150, 400]);
  unlock();
  if (!ctx || ctx.state !== 'running') return;
  [880, 1175, 880, 1175].forEach((f, i) => {
    const t = ctx.currentTime + i * 0.2, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'square'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.19);
  });
}

/* ---------- Alarm ---------- */
function ring(label, isTest) {
  $('ringTime').textContent = label;
  $('ringTitle').textContent = isTest ? 'Deneme alarmı' : 'Su içme vakti';
  if (!$('ring').open) $('ring').showModal();
  if (!ringing) { ringing = true; beep(); beepTimer = setInterval(beep, 1300); }
  if (!isTest) notify(label);
}
function silence() {
  ringing = false; clearInterval(beepTimer);
  if (navigator.vibrate) navigator.vibrate(0);
  if ($('ring').open) $('ring').close();
  navigator.serviceWorker?.getRegistration().then(r => r?.getNotifications({ tag: 'su' })).then(ns => ns?.forEach(n => n.close())).catch(() => {});
}
async function notify(label) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    await reg?.showNotification('Su içme vakti', { body: label + ' alarmın çalıyor.', icon: 'icon-192.png', tag: 'su', renotify: true, requireInteraction: true, vibrate: [400, 150, 400, 150, 400] });
  } catch {}
}
function occurrence(time, offset, now) {
  const [h, m] = time.split(':').map(Number);
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, h, m).getTime();
}
function tick() {
  const now = new Date(), t = now.getTime();
  if (s.last > t) s.last = t; // saat geri alındıysa
  if (s.day !== dayKey(now)) { s.day = dayKey(now); s.log = []; }
  const due = [];
  for (const a of s.alarms) if (a.on) for (const off of [-1, 0]) {
    const at = occurrence(a.time, off, now);
    if (at > s.last && at <= t) due.push(at);
  }
  if (s.snooze && s.snooze <= t) { due.push(s.snooze); s.snooze = 0; }
  s.last = t; save();
  if (due.length) {
    const at = Math.max(...due), label = hhmm(new Date(at));
    if (t - at <= LATE) ring(label);
    else {
      $('missed').firstElementChild.textContent = `${label} alarmı uygulama kapalıyken geçti. Suyunu içtin mi?`;
      $('missed').hidden = false;
    }
  }
  renderTop(now);
}

/* ---------- Görünüm ---------- */
function renderTop(now = new Date()) {
  const times = s.alarms.filter(a => a.on).map(a => {
    const x = occurrence(a.time, 0, now);
    return x > now.getTime() ? x : occurrence(a.time, 1, now);
  });
  if (s.snooze) times.push(s.snooze);
  if (times.length) {
    const at = Math.min(...times), m = Math.ceil((at - now) / MIN), h = Math.floor(m / 60);
    const left = (h ? h + ' sa ' : '') + (m % 60 || !h ? m % 60 + ' dk ' : '') + 'sonra';
    $('next').innerHTML = `Sıradaki alarm <b>${hhmm(new Date(at))}</b>, ${left}`;
  } else $('next').textContent = s.alarms.length ? 'Tüm alarmların kapalı' : 'Alarm kurmak için aşağıdan saat ekle';
  const ml = s.log.reduce((a, b) => a + b, 0);
  $('ml').textContent = ml.toLocaleString('tr-TR');
  $('goalText').textContent = ml >= s.goal ? 'Bugünkü hedefine ulaştın' : `Bugünkü hedefin ${s.goal.toLocaleString('tr-TR')} ml`;
  $('water').style.setProperty('--level', 6 + Math.min(1, ml / s.goal) * 86 + '%');
  $('drink').textContent = `${s.glass} ml içtim`;
  $('ringDrink').textContent = `İçtim, ${s.glass} ml ekle`;
  $('undo').hidden = !s.log.length;
}
function renderList() {
  s.alarms.sort((a, b) => a.time.localeCompare(b.time));
  $('empty').hidden = s.alarms.length > 0;
  $('list').replaceChildren(...s.alarms.map(a => {
    const li = document.createElement('li'); li.className = a.on ? '' : 'off';
    const t = document.createElement('span'); t.className = 't'; t.textContent = a.time;
    const del = document.createElement('button'); del.className = 'del'; del.textContent = 'Sil'; del.setAttribute('aria-label', a.time + ' alarmını sil');
    del.onclick = () => { s.alarms = s.alarms.filter(x => x !== a); changed(); };
    const sw = document.createElement('input'); sw.type = 'checkbox'; sw.className = 'sw'; sw.checked = a.on; sw.setAttribute('aria-label', a.time + ' alarmı açık');
    sw.onchange = () => { a.on = sw.checked; li.className = a.on ? '' : 'off'; save(); renderTop(); };
    li.append(t, del, sw); return li;
  }));
}
function changed() { save(); renderList(); renderTop(); }
function addTime(time) {
  const old = s.alarms.find(a => a.time === time);
  if (old) { old.on = true; return false; }
  s.alarms.push({ time, on: true }); return true;
}
function drink() { if (s.day !== dayKey()) { s.day = dayKey(); s.log = []; } s.log.push(s.glass); save(); renderTop(); }

$('drink').onclick = drink;
$('undo').onclick = () => { s.log.pop(); save(); renderTop(); };
$('ringDrink').onclick = () => { drink(); silence(); };
$('stop').onclick = silence;
$('snooze').onclick = () => { s.snooze = Date.now() + 10 * MIN; save(); silence(); renderTop(); };
$('ring').addEventListener('cancel', e => { e.preventDefault(); silence(); });
$('missedOk').onclick = () => { $('missed').hidden = true; };
$('add').onsubmit = e => { e.preventDefault(); addTime($('time').value); $('time').value = ''; changed(); askNotif(); };
$('fill').onsubmit = e => {
  e.preventDefault();
  const mins = v => { const [h, m] = v.split(':').map(Number); return h * 60 + m; };
  const a = mins($('from').value), step = +$('every').value; let b = mins($('to').value), n = 0;
  if (b < a) b += 1440; // gece yarısını geçen aralık
  for (let m = a; m <= b; m += step) if (addTime(pad(Math.floor(m / 60) % 24) + ':' + pad(m % 60))) n++;
  $('fillMsg').textContent = n ? `${n} saat eklendi.` : 'Bu saatler zaten listende.';
  changed(); askNotif();
};
for (const k of ['glass', 'goal']) {
  $(k).value = s[k];
  $(k).onchange = () => { const i = $(k); if (i.value && i.checkValidity()) { s[k] = +i.value; save(); renderTop(); } else { i.reportValidity(); i.value = s[k]; } };
}
// Adım kuralı yüzünden 330 ml gibi değerler reddedilmesin
$('glass').step = $('goal').step = 'any';
$('test').onclick = () => { unlock(); ring(hhmm(new Date()), true); };

/* ---------- Bildirim izni ---------- */
function renderNotif() {
  const ok = 'Notification' in window, p = ok && Notification.permission;
  $('notif').hidden = p !== 'default';
  $('notifState').textContent = !ok ? 'iPhone\'da önce uygulamayı ana ekrana ekle' : p === 'granted' ? 'Açık' : p === 'denied' ? 'Engelli. Telefonunun ayarlarından izin ver' : 'Başka uygulamadayken de haber verir';
}
async function askNotif() { if ('Notification' in window && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch {} } renderNotif(); }
$('notif').onclick = askNotif;

/* ---------- Ekranı açık tutma ---------- */
let lock;
async function applyAwake() {
  try {
    if (s.awake && document.visibilityState === 'visible') { if (!lock || lock.released) lock = await navigator.wakeLock.request('screen'); }
    else if (!s.awake && lock) { await lock.release(); lock = null; }
  } catch {}
}
$('awakeRow').hidden = !('wakeLock' in navigator);
$('awake').checked = s.awake;
$('awake').onchange = () => { s.awake = $('awake').checked; save(); applyAwake(); };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { tick(); applyAwake(); renderNotif(); if (ctx) unlock(); } });

/* ---------- Takvim dosyası ---------- */
function makeIcs() {
  const d = dayKey().replaceAll('-', ''), stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Su Hatirlatici//TR', 'CALSCALE:GREGORIAN'];
  for (const a of s.alarms.filter(x => x.on)) {
    const t = a.time.replace(':', '');
    out.push('BEGIN:VEVENT', `UID:su-${t}@su-hatirlatici`, `DTSTAMP:${stamp}`, `DTSTART:${d}T${t}00`, 'DURATION:PT5M', 'RRULE:FREQ=DAILY', 'SUMMARY:Su içme vakti', 'TRANSP:TRANSPARENT', 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Su içme vakti', 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT');
  }
  return out.concat('END:VCALENDAR', '').join('\r\n');
}
$('ics').onclick = async () => {
  const msg = $('icsMsg');
  if (!s.alarms.some(a => a.on)) { msg.textContent = 'Önce en az bir alarm saati ekle.'; return; }
  const file = new File([makeIcs()], 'su-hatirlatici.ics', { type: 'text/calendar' });
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); msg.textContent = 'Saatlerini sonradan değiştirirsen takvimdekileri de güncelle.'; return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), MIN);
  msg.textContent = 'Dosya indi. Açıp takvimine ekle. Saatlerini sonradan değiştirirsen takvimdekileri de güncelle.';
};

/* ---------- Kurulum ---------- */
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
$('installBox').hidden = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
$('installText').textContent = ios ? 'Safari\'de Paylaş düğmesine dokun, sonra Ana Ekrana Ekle\'yi seç.' : 'Chrome menüsünü aç, sonra Ana ekrana ekle\'yi seç.';
let prompt_;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt_ = e; $('install').hidden = false; $('installText').textContent = 'Tam ekran açılır, internet olmadan da çalışır.'; });
$('install').onclick = async () => { if (!prompt_) return; prompt_.prompt(); await prompt_.userChoice; prompt_ = null; $('install').hidden = true; };
addEventListener('appinstalled', () => { $('installBox').hidden = true; });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
renderList(); renderNotif(); tick(); applyAwake();
setInterval(tick, 1000);
