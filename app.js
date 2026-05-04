import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.4/firebase-app.js';
import {
  getFirestore,
  collection,
  addDoc,
  getDocs,
  deleteDoc,
  doc,
  Timestamp,
  getDoc,
  setDoc
} from 'https://www.gstatic.com/firebasejs/10.12.4/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';

const DEFAULT_STAFF = ['Youhan', 'Nur', 'Helia', 'Amir', 'Nazanin'];
let STAFF = [...DEFAULT_STAFF];
const SHIFT_TIMEOUT_MS = 15 * 60 * 60 * 1000;
const DEFAULT_ADMIN_PASSWORD = '345678';
const RECOVERY_CODE = 'Hb326577@';
const ISTANBUL_TIMEZONE = 'Europe/Istanbul';
const ATTENDANCE_COLLECTION = 'attendance';
const SETTINGS_COLLECTION = 'system';
const SETTINGS_DOC = 'config';
const cafeLat = 40.9762886;
const cafeLng = 28.8751911;
const maxDistance = 40; // meters

let app;
let db;
try {
  app = initializeApp(firebaseConfig);
  db = getFirestore(app);
} catch (error) {
  console.error('Firebase init error:', error);
}

let selectedUser = null;
let manualSelectedUser = null;
let resetSelectedUser = null;
let manualType = 'giris';
let adminPasswordCache = null;

function toast(message) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2600);
}

function getIstanbulNow() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: ISTANBUL_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).formatToParts(now);

  const map = {};
  parts.forEach((p) => {
    if (p.type !== 'literal') map[p.type] = p.value;
  });

  return {
    date: `${map.year}-${map.month}-${map.day}`,
    time: `${map.hour}:${map.minute}:${map.second}`,
    minuteTime: `${map.hour}:${map.minute}`
  };
}

function updateClocks() {
  const current = getIstanbulNow().time;
  document.querySelectorAll('#istanbulClock').forEach((el) => {
    el.textContent = current;
  });
}

function startClock() {
  updateClocks();
  setInterval(updateClocks, 1000);
}

function ensureFirebase() {
  const placeholders = Object.values(firebaseConfig || {}).some((v) => String(v).startsWith('BURAYA_'));
  if (!db || placeholders) {
    toast('Önce firebase-config.js dosyasını doldurun');
    throw new Error('Firebase config missing');
  }
}

function formatDateFromJS(date) {
  return new Intl.DateTimeFormat('tr-TR', {
    timeZone: ISTANBUL_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).format(date);
}

function formatTimeFromJS(date) {
  return new Intl.DateTimeFormat('tr-TR', {
    timeZone: ISTANBUL_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(date);
}

function getDateKey(date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: ISTANBUL_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

function parseManualDateTime(dateStr, timeStr) {
  return new Date(`${dateStr}T${timeStr}:00+03:00`);
}

function durationText(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '-';
  const totalMinutes = Math.round(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours} saat ${minutes} dakika`;
}

function buildStaffButtons(containerId, clickHandler, colors = []) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.innerHTML = '';

  STAFF.forEach((name, index) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = name;
    btn.className = 'staff-btn';
    if (colors[index]) btn.style.setProperty('--staff-accent', colors[index]);
    btn.addEventListener('click', () => clickHandler(name, btn, container));
    container.appendChild(btn);
  });
}

function selectHomeUser(name, btn, container) {
  selectedUser = name;
  container.querySelectorAll('.staff-btn').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
}

function selectManualUser(name, btn, container) {
  manualSelectedUser = name;
  container.querySelectorAll('.staff-btn').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
}

function selectResetUser(name, btn, container) {
  resetSelectedUser = name;
  container.querySelectorAll('.staff-btn').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
}

async function getAllRecords() {
  ensureFirebase();
  const snap = await getDocs(collection(db, ATTENDANCE_COLLECTION));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

async function getUserRecords(user) {
  const records = await getAllRecords();
  return records
    .filter((record) => record.user === user)
    .sort((a, b) => a.datetime.toMillis() - b.datetime.toMillis());
}

async function findOpenShift(user) {
  const records = await getUserRecords(user);
  let open = null;
  for (const record of records) {
    if (record.type === 'giris') {
      if (open) {
        const age = record.datetime.toDate().getTime() - open.datetime.toDate().getTime();
        if (age > SHIFT_TIMEOUT_MS) open = null;
      }
      open = record;
    } else if (record.type === 'cikis' && open) {
      open = null;
    }
  }
  if (open) {
    const age = Date.now() - open.datetime.toDate().getTime();
    if (age > SHIFT_TIMEOUT_MS) return null;
  }
  return open;
}

function getDeviceId() {
  let deviceId = localStorage.getItem('zee_device_id');
  if (!deviceId) {
    deviceId = 'dev_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem('zee_device_id', deviceId);
  }
  return deviceId;
}

function getDeviceFingerprint() {
  const parts = [
    navigator.userAgent || '',
    navigator.language || '',
    navigator.platform || '',
    `${window.screen?.width || 0}x${window.screen?.height || 0}`,
    Intl.DateTimeFormat().resolvedOptions().timeZone || ''
  ];
  return btoa(unescape(encodeURIComponent(parts.join('|')))).slice(0, 120);
}

function haversineDistance(lat1, lng1, lat2, lng2) {
  const toRad = (value) => (value * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function getCurrentPositionSafe() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('GEO_NOT_SUPPORTED'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => resolve(position),
      (error) => reject(error),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 10 * 60 * 1000 }
    );
  });
}

async function ensureInsideCafe() {
  try {
    const position = await getCurrentPositionSafe();
    const { latitude, longitude } = position.coords;
    const distance = haversineDistance(latitude, longitude, cafeLat, cafeLng);
    if (distance > maxDistance) {
      toast('Kafe dışında kayıt yapılamaz');
      return false;
    }
    return { latitude, longitude, distance };
  } catch (error) {
    toast('Lütfen konumunuzu açın');
    return false;
  }
}

async function getAdminPassword() {
  if (adminPasswordCache) return adminPasswordCache;
  ensureFirebase();
  const ref = doc(db, SETTINGS_COLLECTION, SETTINGS_DOC);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    await setDoc(ref, { adminPassword: DEFAULT_ADMIN_PASSWORD, updatedAt: Timestamp.now() });
    adminPasswordCache = DEFAULT_ADMIN_PASSWORD;
    return adminPasswordCache;
  }
  adminPasswordCache = snap.data().adminPassword || DEFAULT_ADMIN_PASSWORD;
  return adminPasswordCache;
}

async function updateAdminPassword(newPassword) {
  ensureFirebase();
  await setDoc(doc(db, SETTINGS_COLLECTION, SETTINGS_DOC), {
    adminPassword: newPassword,
    updatedAt: Timestamp.now()
  }, { merge: true });
  adminPasswordCache = newPassword;
}


async function loadStaffList() {
  try {
    ensureFirebase();
    const ref = doc(db, SETTINGS_COLLECTION, SETTINGS_DOC);
    const snap = await getDoc(ref);
    const data = snap.exists() ? snap.data() : {};
    if (Array.isArray(data.staffList) && data.staffList.length) {
      STAFF = data.staffList.map((x) => String(x).trim()).filter(Boolean);
    } else {
      STAFF = [...DEFAULT_STAFF];
      await setDoc(ref, { staffList: STAFF, updatedAt: Timestamp.now() }, { merge: true });
    }
  } catch (error) {
    console.warn('Staff list fallback:', error);
    STAFF = [...DEFAULT_STAFF];
  }
  return STAFF;
}

async function saveStaffList(nextStaff) {
  const clean = Array.from(new Set(nextStaff.map((x) => String(x).trim()).filter(Boolean)));
  STAFF = clean.length ? clean : [...DEFAULT_STAFF];
  ensureFirebase();
  await setDoc(doc(db, SETTINGS_COLLECTION, SETTINGS_DOC), {
    staffList: STAFF,
    updatedAt: Timestamp.now()
  }, { merge: true });
  return STAFF;
}

async function addAttendanceRecord({ user, type, dateObj, source = 'qr', status = 'normal', reason = '', deviceId = '', fingerprint = '', location = null }) {
  ensureFirebase();
  const datetime = Timestamp.fromDate(dateObj);
  const payload = {
    user,
    type,
    datetime,
    date: formatDateFromJS(dateObj),
    dateKey: getDateKey(dateObj),
    time: formatTimeFromJS(dateObj),
    source,
    status,
    reason,
    deviceId,
    fingerprint,
    createdAt: Timestamp.now()
  };
  if (location) payload.location = location;
  await addDoc(collection(db, ATTENDANCE_COLLECTION), payload);
}

async function evaluateSecurity({ user, type, dateKey, deviceId, fingerprint }) {
  const records = await getUserRecords(user);
  const sameDaySameType = records.filter((record) => record.dateKey === dateKey && record.type === type);

  const sameDeviceSameType = sameDaySameType.find((record) => record.deviceId === deviceId);
  if (sameDeviceSameType) {
    return { blocked: true, message: `Bu cihazla bugün zaten ${type === 'giris' ? 'giriş' : 'çıkış'} yapıldı` };
  }

  const sameFingerprintSameType = sameDaySameType.find((record) => record.fingerprint === fingerprint);
  if (sameFingerprintSameType) {
    return { blocked: true, message: `Bu cihazla bugün zaten ${type === 'giris' ? 'giriş' : 'çıkış'} yapıldı` };
  }

  const sameDayOtherDevice = sameDaySameType.filter((record) => record.deviceId && record.deviceId !== deviceId);
  if (sameDayOtherDevice.length) {
    return { blocked: false, status: 'suspicious', reason: 'Aynı gün birden fazla cihaz kullanıldı' };
  }

  const sameDayDifferentFingerprint = sameDaySameType.filter((record) => record.fingerprint && record.fingerprint !== fingerprint);
  if (sameDayDifferentFingerprint.length) {
    return { blocked: false, status: 'suspicious', reason: 'Tarayıcı verisi değişti (olası tekrar kayıt)' };
  }

  return { blocked: false, status: 'normal', reason: '' };
}

async function submitAttendance(type) {
  if (!selectedUser) {
    toast('Önce personel seçin');
    return;
  }

  try {
    const locationCheck = await ensureInsideCafe();
    if (!locationCheck) return;

    const now = new Date();
    const deviceId = getDeviceId();
    const fingerprint = getDeviceFingerprint();
    const security = await evaluateSecurity({
      user: selectedUser,
      type,
      dateKey: getDateKey(now),
      deviceId,
      fingerprint
    });

    if (security.blocked) {
      toast(security.message);
      return;
    }

    if (type === 'giris') {
      const openShift = await findOpenShift(selectedUser);
      if (openShift) {
        toast('Bu personel için açık giriş zaten var');
        return;
      }

      await addAttendanceRecord({
        user: selectedUser,
        type,
        dateObj: now,
        source: 'qr',
        status: security.status || 'normal',
        reason: security.reason || '',
        deviceId,
        fingerprint,
        location: {
          lat: locationCheck.latitude,
          lng: locationCheck.longitude,
          distance: Math.round(locationCheck.distance)
        }
      });
      const url = new URL('./success.html', window.location.href);
      url.searchParams.set('type', type);
      url.searchParams.set('user', selectedUser);
      window.location.href = url.toString();
      return;
    }

    const openShift = await findOpenShift(selectedUser);
    if (!openShift) {
      toast('Önce giriş kaydı olmalı');
      return;
    }

    await addAttendanceRecord({
      user: selectedUser,
      type,
      dateObj: now,
      source: 'qr',
      status: security.status || 'normal',
      reason: security.reason || '',
      deviceId,
      fingerprint,
      location: {
        lat: locationCheck.latitude,
        lng: locationCheck.longitude,
        distance: Math.round(locationCheck.distance)
      }
    });
    const diff = now.getTime() - openShift.datetime.toDate().getTime();

    const url = new URL('./success.html', window.location.href);
    url.searchParams.set('type', type);
    url.searchParams.set('user', selectedUser);
    url.searchParams.set('duration', durationText(diff));
    window.location.href = url.toString();
  } catch (error) {
    console.error(error);
    toast('Bir hata oluştu');
  }
}

function initHomePage() {
  buildStaffButtons('staffGrid', selectHomeUser);
  document.getElementById('checkInBtn')?.addEventListener('click', () => submitAttendance('giris'));
  document.getElementById('checkOutBtn')?.addEventListener('click', () => submitAttendance('cikis'));
  document.getElementById('controlButton')?.addEventListener('click', () => {
    window.location.href = 'admin.html';
  });
}

function initSuccessPage() {
  const params = new URLSearchParams(window.location.search);
  const type = params.get('type');
  const user = params.get('user');
  const duration = params.get('duration');

  const title = document.getElementById('successTitle');
  const message = document.getElementById('successMessage');
  const durationEl = document.getElementById('successDuration');
  const anim = document.getElementById('successAnimation');

  if (type === 'giris') {
    title.textContent = 'Giriş başarıyla kaydedildi';
    message.textContent = `${user} hoş geldin`;
    durationEl.textContent = '';
    anim.className = 'success-animation checkmark-animation';
    anim.innerHTML = '✓';
  } else {
    title.textContent = 'Çıkış başarıyla kaydedildi';
    message.textContent = `${user} iyi akşamlar`;
    durationEl.textContent = duration ? `Bugünkü çalışma süresi: ${duration}` : '';
    anim.className = 'success-animation wave-animation';
    anim.innerHTML = '👋';
  }

  setTimeout(() => {
    window.location.href = 'index.html';
  }, 10000);
}

function initAdminLogin() {
  sessionStorage.removeItem('admin_access');
  document.getElementById('adminBackButton')?.addEventListener('click', () => {
    window.location.href = 'index.html';
  });
  document.getElementById('adminLoginButton')?.addEventListener('click', async () => {
    const value = document.getElementById('adminPassword')?.value || '';
    if (!value) {
      toast('Şifre girin');
      return;
    }
    if (value === RECOVERY_CODE) {
      sessionStorage.setItem('admin_recovery', 'yes');
      window.location.href = 'password.html?recovery=1';
      return;
    }
    try {
      const adminPassword = await getAdminPassword();
      if (value === adminPassword) {
        sessionStorage.setItem('admin_access', 'yes');
        window.location.href = 'dashboard.html';
        return;
      }
      toast('Hatalı şifre');
    } catch (error) {
      console.error(error);
      toast('Bir hata oluştu');
    }
  });
}

function requireAdmin() {
  if (sessionStorage.getItem('admin_access') !== 'yes') {
    window.location.href = 'admin.html';
    return false;
  }
  return true;
}

function initDashboard() {
  if (!requireAdmin()) return;
  document.getElementById('logoutButton')?.addEventListener('click', () => {
    sessionStorage.removeItem('admin_access');
    window.location.href = 'admin.html';
  });
  document.getElementById('resetAccessButton')?.addEventListener('click', async () => {
    const pass = window.prompt('Şifre girin');
    if (pass === null) return;
    try {
      const adminPassword = await getAdminPassword();
      if (pass !== adminPassword && pass !== RECOVERY_CODE) {
        toast('Hatalı şifre');
        return;
      }
      window.location.href = 'reset.html';
    } catch (error) {
      console.error(error);
      toast('Bir hata oluştu');
    }
  });
}

function initManualPage() {
  if (!requireAdmin()) return;

  buildStaffButtons('manualStaffGrid', selectManualUser);

  const now = getIstanbulNow();
  const dateInput = document.getElementById('manualDate');
  const timeInput = document.getElementById('manualTime');
  if (dateInput) dateInput.value = now.date;
  if (timeInput) timeInput.value = now.minuteTime;

  document.querySelectorAll('#manualTypeGroup .toggle-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#manualTypeGroup .toggle-btn').forEach((x) => x.classList.remove('active'));
      btn.classList.add('active');
      manualType = btn.dataset.type;
    });
  });

  document.getElementById('manualSaveButton')?.addEventListener('click', async () => {
    if (!manualSelectedUser) {
      toast('Personel seçin');
      return;
    }

    const dateVal = dateInput?.value;
    const timeVal = timeInput?.value;
    if (!dateVal || !timeVal) {
      toast('Tarih ve saat girin');
      return;
    }

    try {
      const dateObj = parseManualDateTime(dateVal, timeVal);
      await addAttendanceRecord({ user: manualSelectedUser, type: manualType, dateObj, source: 'manual' });
      toast('Kayıt başarıyla eklendi');
    } catch (error) {
      console.error(error);
      toast('Kayıt eklenemedi');
    }
  });
}

async function renderResetShiftList(user) {
  const list = document.getElementById('resetShiftList');
  const empty = document.getElementById('resetEmpty');
  if (!list || !empty) return;

  list.innerHTML = '';
  empty.textContent = 'Yükleniyor...';

  try {
    const records = await getUserRecords(user);
    const shifts = pairShifts(records);

    if (!shifts.length) {
      empty.textContent = 'Bu personele ait vardiya bulunamadı';
      return;
    }

    empty.textContent = '';
    shifts.forEach((shift) => {
      const item = document.createElement('div');
      item.className = 'shift-delete-item';
      item.innerHTML = `
        <div class="shift-delete-main">
          <div class="shift-delete-date">
            ${shift.date}
            ${shift.manual ? '<span class="manual-badge">manual</span>' : ''}
          </div>
          <div class="shift-delete-times">${shift.checkIn} → ${shift.checkOut}</div>
          <div class="shift-delete-duration">${durationText(shift.durationMs)}</div>
        </div>
        <button class="mini-delete-btn" type="button">Sil</button>
      `;
      item.querySelector('.mini-delete-btn').addEventListener('click', async () => {
        const pass = document.getElementById('resetPassword')?.value || '';
        const adminPassword = await getAdminPassword();
        if (pass !== adminPassword && pass !== RECOVERY_CODE) {
          toast('Şifre gerekli');
          return;
        }
        const ok = window.confirm(`${shift.date} gününü silmek istediğinize emin misiniz?`);
        if (!ok) return;
        try {
          await deleteDoc(doc(db, ATTENDANCE_COLLECTION, shift.checkInId));
          if (shift.checkOutId) await deleteDoc(doc(db, ATTENDANCE_COLLECTION, shift.checkOutId));
          toast('Seçilen gün silindi');
          await renderResetShiftList(user);
        } catch (error) {
          console.error(error);
          toast('Gün silinemedi');
        }
      });
      list.appendChild(item);
    });
  } catch (error) {
    console.error(error);
    empty.textContent = 'Kayıtlar yüklenemedi';
  }
}

function initResetPage() {
  if (!requireAdmin()) return;

  buildStaffButtons('resetStaffGrid', async (name, btn, container) => {
    selectResetUser(name, btn, container);
    await renderResetShiftList(name);
  });

  document.getElementById('resetButton')?.addEventListener('click', async () => {
    const pass = document.getElementById('resetPassword')?.value || '';
    try {
      const adminPassword = await getAdminPassword();
      if (pass !== adminPassword && pass !== RECOVERY_CODE) {
        toast('Hatalı şifre');
        return;
      }

      if (!resetSelectedUser) {
        toast('Önce personel seçin');
        return;
      }

      const confirmed = window.confirm(`${resetSelectedUser} için tüm kayıtlar silinsin mi?`);
      if (!confirmed) return;

      const records = await getUserRecords(resetSelectedUser);
      for (const record of records) {
        await deleteDoc(doc(db, ATTENDANCE_COLLECTION, record.id));
      }
      toast('Personel verileri silindi');
      document.getElementById('resetPassword').value = '';
      document.querySelectorAll('#resetStaffGrid .staff-btn').forEach((b) => b.classList.remove('active'));
      resetSelectedUser = null;
      const list = document.getElementById('resetShiftList');
      const empty = document.getElementById('resetEmpty');
      if (list) list.innerHTML = '';
      if (empty) empty.textContent = 'Önce personel seçin';
    } catch (error) {
      console.error(error);
      toast('Veriler silinemedi');
    }
  });
}

function initReportSelect() {
  if (!requireAdmin()) return;
  const colors = ['#8b5cf6', '#06b6d4', '#22c55e', '#f59e0b', '#ec4899', '#14b8a6', '#f97316', '#84cc16'];
  const container = document.getElementById('reportStaffGrid');
  if (!container) return;
  container.innerHTML = '';

  STAFF.forEach((name, index) => {
    const link = document.createElement('a');
    link.className = 'report-person-btn';
    link.href = `report-detail.html?user=${encodeURIComponent(name)}`;
    link.textContent = name;
    link.style.setProperty('--report-accent', colors[index]);
    container.appendChild(link);
  });
}

function makeOpenShift(open, closeDate = new Date()) {
  const entry = open.datetime.toDate();
  const ageMs = closeDate.getTime() - entry.getTime();
  const isMissing = ageMs > SHIFT_TIMEOUT_MS;
  return {
    id: `${open.id}_open`,
    checkInId: open.id,
    checkOutId: null,
    date: open.date,
    dateKey: open.dateKey,
    checkIn: open.time,
    checkOut: isMissing ? 'Çıkış kaydedilmedi' : '-',
    durationMs: null,
    status: isMissing ? 'missing' : 'open',
    reason: isMissing ? 'Çıkış kaydedilmedi' : 'Çıkış bekleniyor',
    manual: open.source === 'manual',
    manualCheckIn: open.source === 'manual',
    manualCheckOut: false
  };
}

function pairShifts(records) {
  const pairs = [];
  let open = null;

  for (const record of records) {
    if (record.type === 'giris') {
      if (open) {
        pairs.push(makeOpenShift(open, record.datetime.toDate()));
      }
      open = record;
    } else if (record.type === 'cikis' && open) {
      const entry = open.datetime.toDate();
      const exit = record.datetime.toDate();
      const reasons = [open.reason, record.reason].filter(Boolean);
      const status = open.status === 'suspicious' || record.status === 'suspicious' ? 'suspicious' : 'normal';
      const manualCheckIn = open.source === 'manual';
      const manualCheckOut = record.source === 'manual';
      pairs.push({
        id: `${open.id}_${record.id}`,
        checkInId: open.id,
        checkOutId: record.id,
        date: open.date,
        dateKey: open.dateKey,
        checkIn: open.time,
        checkOut: record.time,
        durationMs: exit.getTime() - entry.getTime(),
        status,
        reason: reasons.length ? Array.from(new Set(reasons)).join(' | ') : '-',
        manual: manualCheckIn || manualCheckOut,
        manualCheckIn,
        manualCheckOut
      });
      open = null;
    }
  }
  if (open) pairs.push(makeOpenShift(open));
  return pairs.reverse();
}

function monthKeyFromDateKey(dateKey) {
  return String(dateKey || '').slice(0, 7);
}

function monthLabel(monthKey) {
  const [year, month] = monthKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, 1));
  return new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
}

function daysInMonth(monthKey) {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(year, month, 0).getDate();
}

function todayDateKey() {
  return getDateKey(new Date());
}

function dateDisplayFromKey(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(dt);
}

function csvEscape(value) {
  const text = String(value ?? '');
  if (/[";,\n]/.test(text)) return '"' + text.replace(/"/g, '""') + '"';
  return text;
}

function downloadCsv(filename, rows) {
  const csv = rows.map((row) => row.map(csvEscape).join(';')).join('\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}


function timeToMinutes(timeText) {
  if (!timeText || timeText === '-' || timeText === 'Çıkış kaydedilmedi') return null;
  const match = String(timeText).match(/(\d{1,2}):(\d{2})/);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function minutesToTime(total) {
  if (!Number.isFinite(total)) return '-';
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function mergeDayShifts(dayShifts) {
  if (!dayShifts.length) return null;
  if (dayShifts.length === 1) return dayShifts[0];

  const first = dayShifts[0];
  const checkInMinutes = dayShifts.map((s) => timeToMinutes(s.checkIn)).filter((v) => v !== null);
  const validCheckOuts = dayShifts
    .map((s) => timeToMinutes(s.checkOut))
    .filter((v) => v !== null);
  const checkInMin = checkInMinutes.length ? Math.min(...checkInMinutes) : null;
  const checkOutMax = validCheckOuts.length ? Math.max(...validCheckOuts) : null;

  let status = 'normal';
  if (dayShifts.some((s) => s.status === 'suspicious')) status = 'suspicious';
  if (!validCheckOuts.length && dayShifts.some((s) => s.status === 'missing')) status = 'missing';
  else if (!validCheckOuts.length && dayShifts.some((s) => s.status === 'open')) status = 'open';

  let durationMs = null;
  if (checkInMin !== null && checkOutMax !== null) {
    let diffMinutes = checkOutMax - checkInMin;
    if (diffMinutes < 0) diffMinutes += 24 * 60;
    durationMs = diffMinutes * 60 * 1000;
  }

  const reasons = dayShifts
    .map((s) => s.reason)
    .filter((x) => x && x !== '-' && x !== 'Çıkış bekleniyor')
    .filter((value, index, arr) => arr.indexOf(value) === index);

  return {
    ...first,
    id: `${first.dateKey}_merged`,
    checkIn: checkInMin !== null ? minutesToTime(checkInMin) : '-',
    checkOut: checkOutMax !== null ? minutesToTime(checkOutMax) : (status === 'missing' ? 'Çıkış kaydedilmedi' : '-'),
    durationMs,
    status,
    reason: reasons.length ? reasons.join(' | ') : (status === 'missing' ? 'Çıkış kaydedilmedi' : (status === 'open' ? 'Çıkış bekleniyor' : '-')),
    manual: dayShifts.some((s) => s.manual),
    manualCheckIn: dayShifts.some((s) => s.manualCheckIn),
    manualCheckOut: dayShifts.some((s) => s.manualCheckOut)
  };
}

async function initReportDetail() {
  if (!requireAdmin()) return;

  const params = new URLSearchParams(window.location.search);
  const user = params.get('user');
  const title = document.getElementById('reportTitle');
  const body = document.getElementById('reportTableBody');
  const summary = document.getElementById('reportSummary');
  const monthBoxes = document.getElementById('monthBoxes');
  const exportButton = document.getElementById('exportCsvButton');
  if (!user || !title || !body || !summary) return;

  title.textContent = `${user} - Vardiya Raporu`;

  try {
    const records = await getUserRecords(user);
    const shifts = pairShifts(records);
    const currentMonth = monthKeyFromDateKey(todayDateKey());
    const months = Array.from(new Set([currentMonth, ...shifts.map((shift) => monthKeyFromDateKey(shift.dateKey)).filter(Boolean)]))
      .sort((a, b) => b.localeCompare(a));

    let activeMonth = months[0] || currentMonth;
    let currentExportRows = [];

    function renderMonthButtons() {
      if (!monthBoxes) return;
      monthBoxes.innerHTML = months.map((key) => `<button class="month-box ${key === activeMonth ? 'active' : ''}" data-month="${key}">${monthLabel(key)}</button>`).join('');
      monthBoxes.querySelectorAll('.month-box').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeMonth = btn.dataset.month;
          renderMonthButtons();
          renderMonth(activeMonth);
        });
      });
    }

    function renderMonth(monthKey) {
      const todayKey = todayDateKey();
      const [year, month] = monthKey.split('-').map(Number);
      const maxDay = monthKey === monthKeyFromDateKey(todayKey) ? Number(todayKey.slice(8, 10)) : daysInMonth(monthKey);
      const byDate = new Map();
      shifts.filter((shift) => monthKeyFromDateKey(shift.dateKey) === monthKey).forEach((shift) => {
        if (!byDate.has(shift.dateKey)) byDate.set(shift.dateKey, []);
        byDate.get(shift.dateKey).push(shift);
      });

      let totalMs = 0;
      const rows = [];
      const csvRows = [['Tarih', 'Giriş', 'Çıkış', 'Çalışma Süresi', 'Durum', 'Sebep']];

      for (let day = 1; day <= maxDay; day++) {
        const dateKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const dayShifts = byDate.get(dateKey) || [];
        if (!dayShifts.length) {
          const dateLabel = dateDisplayFromKey(dateKey);
          rows.push(`<tr class="off-day-row"><td>${dateLabel}</td><td colspan="5">Off day</td></tr>`);
          csvRows.push([dateLabel, '', '', '', 'Off day', '']);
          continue;
        }

        const shift = mergeDayShifts(dayShifts);
        if (Number.isFinite(shift.durationMs)) totalMs += shift.durationMs;
        let statusLabel = 'Normal';
        let statusClass = 'status-normal';
        if (shift.status === 'suspicious') { statusLabel = 'Şüpheli'; statusClass = 'status-suspicious'; }
        if (shift.status === 'open') { statusLabel = 'Devam ediyor'; statusClass = 'status-open'; }
        if (shift.status === 'missing') { statusLabel = 'Çıkış yok'; statusClass = 'status-missing'; }
        const checkInCell = `<div class="time-stack"><span class="time-main">${shift.checkIn}</span><span class="manual-note${shift.manualCheckIn ? '' : ' manual-note-hidden'}">(manual)</span></div>`;
        const checkOutCell = `<div class="time-stack"><span class="time-main">${shift.checkOut}</span><span class="manual-note${shift.manualCheckOut ? '' : ' manual-note-hidden'}">(manual)</span></div>`;
        const duration = Number.isFinite(shift.durationMs) ? durationText(shift.durationMs) : '-';
        rows.push(`
          <tr class="${shift.status === 'missing' ? 'problem-row' : ''}">
            <td>${dateDisplayFromKey(dateKey)}</td>
            <td>${checkInCell}</td>
            <td>${checkOutCell}</td>
            <td>${duration}</td>
            <td class="${statusClass}">${statusLabel}</td>
            <td class="reason-text">${shift.reason || '-'}</td>
          </tr>
        `);
        csvRows.push([dateDisplayFromKey(dateKey), shift.checkIn, shift.checkOut, duration, statusLabel, shift.reason || '-']);
      }

      body.innerHTML = rows.join('') || '<tr><td colspan="6" class="empty-cell">Henüz kayıt yok</td></tr>';
      summary.textContent = `Toplam: ${durationText(totalMs)}`;
      currentExportRows = csvRows;
      if (exportButton) {
        exportButton.style.display = 'inline-flex';
        exportButton.onclick = () => downloadCsv(`${user}_${monthKey}_rapor.csv`, currentExportRows);
      }
    }

    renderMonthButtons();
    renderMonth(activeMonth);
  } catch (error) {
    console.error(error);
    body.innerHTML = '<tr><td colspan="6" class="empty-cell">Rapor yüklenemedi</td></tr>';
    summary.textContent = 'Toplam: -';
  }
}

async function initWorkingNowPage() {
  if (!requireAdmin()) return;
  const body = document.getElementById('workingNowBody');
  if (!body) return;
  try {
    await loadStaffList();
    const rows = [];
    for (const user of STAFF) {
      const open = await findOpenShift(user);
      if (open) {
        rows.push(`<tr><td>${user}</td><td>${open.time}</td><td class="status-open">Çalışıyor</td></tr>`);
      }
    }
    body.innerHTML = rows.length ? rows.join('') : '<tr><td colspan="3" class="empty-cell">Şu anda çalışan personel yok</td></tr>';
  } catch (error) {
    console.error(error);
    body.innerHTML = '<tr><td colspan="3" class="empty-cell">Liste yüklenemedi</td></tr>';
  }
}

async function initStaffManagementPage() {
  if (!requireAdmin()) return;
  const list = document.getElementById('staffManageList');
  const count = document.getElementById('staffCount');
  const input = document.getElementById('newStaffName');
  const addBtn = document.getElementById('addStaffButton');
  if (!list || !input || !addBtn) return;

  async function render() {
    await loadStaffList();
    if (count) count.textContent = `${STAFF.length} personel`;
    list.innerHTML = STAFF.map((name) => `
      <div class="staff-manage-item">
        <span>${name}</span>
        <button class="mini-delete-btn" type="button" data-name="${name}">Sil</button>
      </div>
    `).join('');
    list.querySelectorAll('[data-name]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const name = btn.dataset.name;
        const ok = window.confirm(`${name} silinsin mi?`);
        if (!ok) return;
        try {
          await saveStaffList(STAFF.filter((x) => x !== name));
          toast('Personel silindi');
          await render();
        } catch (error) {
          console.error(error);
          toast('Personel silinemedi');
        }
      });
    });
  }

  addBtn.addEventListener('click', async () => {
    const name = input.value.trim();
    if (!name) { toast('İsim girin'); return; }
    if (STAFF.some((x) => x.toLowerCase() === name.toLowerCase())) { toast('Bu personel zaten var'); return; }
    try {
      await saveStaffList([...STAFF, name]);
      input.value = '';
      toast('Personel eklendi');
      await render();
    } catch (error) {
      console.error(error);
      toast('Personel eklenemedi');
    }
  });

  await render();
}

function initPasswordChange() {
  const recoveryAllowed = new URLSearchParams(window.location.search).get('recovery') === '1' && sessionStorage.getItem('admin_recovery') === 'yes';
  if (!recoveryAllowed && !requireAdmin()) return;

  document.getElementById('passwordSaveButton')?.addEventListener('click', async () => {
    const oldPassword = document.getElementById('oldPassword')?.value || '';
    const newPassword = document.getElementById('newPassword')?.value || '';
    const confirmPassword = document.getElementById('confirmPassword')?.value || '';

    if (!newPassword || newPassword.length < 4) {
      toast('Yeni şifre en az 4 karakter olmalı');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast('Yeni şifreler eşleşmiyor');
      return;
    }

    try {
      const adminPassword = await getAdminPassword();
      const allowed = recoveryAllowed ? oldPassword === RECOVERY_CODE : (oldPassword === adminPassword || oldPassword === RECOVERY_CODE);
      if (!allowed) {
        toast('Eski şifre hatalı');
        return;
      }
      await updateAdminPassword(newPassword);
      sessionStorage.removeItem('admin_recovery');
      toast('Şifre güncellendi');
      setTimeout(() => {
        if (recoveryAllowed) {
          window.location.href = 'admin.html';
        } else {
          window.location.href = 'dashboard.html';
        }
      }, 900);
    } catch (error) {
      console.error(error);
      toast('Şifre güncellenemedi');
    }
  });
}

async function init() {
  startClock();
  const page = document.body.dataset.page;
  await loadStaffList();

  switch (page) {
    case 'home':
      initHomePage();
      break;
    case 'success':
      initSuccessPage();
      break;
    case 'admin-login':
      initAdminLogin();
      break;
    case 'dashboard':
      initDashboard();
      break;
    case 'manual':
      initManualPage();
      break;
    case 'report-select':
      initReportSelect();
      break;
    case 'reset':
      initResetPage();
      break;
    case 'report-detail':
      initReportDetail();
      break;
    case 'password-change':
      initPasswordChange();
      break;
    case 'working-now':
      initWorkingNowPage();
      break;
    case 'staff-management':
      initStaffManagementPage();
      break;
    default:
      break;
  }
}

init();
