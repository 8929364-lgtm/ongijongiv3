// ============================================================
// 옹기종기 v3 - Supabase 실시간 공유 + 링크 재발급 + 카카오톡/공유 + QR 코드
// ============================================================
const app = document.querySelector('#app');
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));
const money = n => Number(Math.round(n || 0)).toLocaleString('ko-KR') + '원';

const ANIMALS = [
  { key: 'chick', label: '병아리', emoji: '🐥' },
  { key: 'bear', label: '곰', emoji: '🐻' },
  { key: 'rabbit', label: '토끼', emoji: '🐰' },
  { key: 'dog', label: '강아지', emoji: '🐶' },
  { key: 'cat', label: '고양이', emoji: '🐱' }
];

const CFG = window.ONGIJONGI_CONFIG || {};
const USE_SUPABASE = Boolean(
  window.supabase &&
  CFG.SUPABASE_URL &&
  CFG.SUPABASE_ANON_KEY &&
  !CFG.SUPABASE_URL.includes('YOUR_PROJECT_ID') &&
  !CFG.SUPABASE_URL.includes('여기에_') &&
  CFG.SUPABASE_URL.trim().startsWith('http')
);
const sb = USE_SUPABASE ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY) : null;

let rooms = JSON.parse(localStorage.getItem('ongiRooms_v3') || localStorage.getItem('ongiRooms_v2') || '{}');
let uid = localStorage.getItem('ongiUser_v3') || localStorage.getItem('ongiUser_v2') || crypto.randomUUID();
localStorage.setItem('ongiUser_v3', uid);

let currentUser = null;
let isSocialLoggedIn = false;
let r = null;
let page = 'home';
let filterTab = 'all';
let listChannel = null;
let roomChannel = null;

function toast(msg) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2400);
}

function updateHeaderUI() {
  const badge = $('modeBadge');
  if (badge) {
    if (USE_SUPABASE) {
      badge.textContent = 'Supabase 실시간 모드';
      badge.classList.add('online');
    } else {
      badge.textContent = '로컬 체험 모드(초대 불가)';
      badge.classList.remove('online');
    }
  }
  const authBtn = $('authHeaderBtn');
  if (authBtn) {
    if (isSocialLoggedIn && currentUser?.email) {
      authBtn.textContent = currentUser.email.split('@')[0] + '님';
    } else if (isSocialLoggedIn) {
      authBtn.textContent = '내 계정';
    } else {
      authBtn.textContent = '간편 로그인';
    }
  }
  const outBox = $('authLoggedOutBox');
  const inBox = $('authLoggedInBox');
  const emailEl = $('authUserEmail');
  if (outBox && inBox) {
    outBox.style.display = isSocialLoggedIn ? 'none' : 'block';
    inBox.style.display = isSocialLoggedIn ? 'block' : 'none';
    if (emailEl) emailEl.textContent = currentUser?.email || '소셜 간편 로그인 계정';
  }
}

function openAuthModal() {
  updateHeaderUI();
  $('authModal')?.classList.add('open');
}

function closeAuthModal() {
  $('authModal')?.classList.remove('open');
}

async function signInWithProvider(provider) {
  if (!USE_SUPABASE) {
    isSocialLoggedIn = true;
    currentUser = { email: `${provider}@ongi-demo.local` };
    localStorage.setItem('ongiDemoAuth', JSON.stringify(currentUser));
    updateHeaderUI();
    closeAuthModal();
    render();
    toast(`${provider === 'kakao' ? '카카오' : 'Google'} 간편 로그인 체험 모드로 로그인되었습니다.`);
    return;
  }
  const { error } = await sb.auth.signInWithOAuth({
    provider,
    options: { redirectTo: location.href.split(/[?#]/)[0] }
  });
  if (error) toast('로그인 오류: ' + error.message);
}

async function signInWithMagicLink() {
  const email = $('authEmailInput').value.trim();
  if (!email) return toast('이메일 주소를 입력하세요.');
  if (!USE_SUPABASE) {
    isSocialLoggedIn = true;
    currentUser = { email };
    localStorage.setItem('ongiDemoAuth', JSON.stringify(currentUser));
    updateHeaderUI();
    closeAuthModal();
    render();
    toast('이메일 간편 로그인 체험 모드로 로그인되었습니다.');
    return;
  }
  const { error } = await sb.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: location.href.split(/[?#]/)[0] }
  });
  if (error) return toast('메일 발송 오류: ' + error.message);
  toast('이메일로 로그인 링크를 보냈습니다! 메일함을 확인하세요.');
  closeAuthModal();
}

async function signOutUser() {
  if (!USE_SUPABASE) {
    isSocialLoggedIn = false;
    currentUser = null;
    localStorage.removeItem('ongiDemoAuth');
    updateHeaderUI();
    closeAuthModal();
    render();
    toast('로그아웃되었습니다.');
    return;
  }
  await sb.auth.signOut();
  isSocialLoggedIn = false;
  currentUser = null;
  updateHeaderUI();
  closeAuthModal();
  toast('로그아웃되었습니다.');
  await initAuthAndLoad();
}

function saveLocal() {
  localStorage.setItem('ongiRooms_v3', JSON.stringify(rooms));
}

function normalizeRoom(room) {
  if (!room.token) room.token = crypto.randomUUID();
  if (!Array.isArray(room.people)) room.people = [];
  if (!Array.isArray(room.slots)) room.slots = [];
  if (!Array.isArray(room.attendees)) room.attendees = [];
  if (!Array.isArray(room.rounds)) room.rounds = [];
  if (!Array.isArray(room.editors)) room.editors = [];
  if (!Array.isArray(room.notices)) room.notices = [];
  if (!room.paidMap || typeof room.paidMap !== 'object') room.paidMap = {};
  if (!room.updatedAt) room.updatedAt = new Date().toISOString();
  return room;
}

function getRoomProgress(room) {
  const votedCount = room.people.filter(p => p.responded || (p.slots && p.slots.length)).length;
  const totalExpenses = room.rounds.reduce((sum, rd) => sum + (rd.expenses || []).reduce((s, e) => s + Number(e.amount || 0), 0), 0);
  let step = 1;
  if (room.done) step = 4;
  else if (room.rounds.length > 0 || room.confirmed) step = 3;
  else if (room.slots.length > 0 || votedCount > 0) step = 2;

  const statusText = room.done ? '정산 완료' : room.rounds.length ? '정산 진행 중' : room.confirmed ? '일정 확정됨' : '일정 조율 중';
  const badgeClass = room.done ? 'badge-mint' : room.confirmed ? 'badge-blue' : 'badge-yellow';
  return { step, statusText, badgeClass, votedCount, totalExpenses };
}

function formatTimeAgo(iso) {
  if (!iso) return '방금 전';
  const diffSec = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diffSec < 60) return '방금 전';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}분 전`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}시간 전`;
  return `${Math.floor(diffSec / 86400)}일 전`;
}

async function initAuthAndLoad() {
  if (USE_SUPABASE) {
    try {
      const { data: sessionData } = await sb.auth.getSession();
      if (sessionData?.session?.user) {
        currentUser = sessionData.session.user;
        uid = currentUser.id;
        isSocialLoggedIn = !currentUser.is_anonymous;
      } else {
        const { data: anonData } = await sb.auth.signInAnonymously();
        if (anonData?.user) {
          currentUser = anonData.user;
          uid = currentUser.id;
          isSocialLoggedIn = false;
        }
      }
      localStorage.setItem('ongiUser_v3', uid);
      await loadAllRoomsFromSupabase();
      subscribeRoomList();
    } catch (e) {
      console.warn('Supabase 초기화 오류(로컬 데이터 사용):', e);
    }
  } else {
    const savedDemoAuth = localStorage.getItem('ongiDemoAuth');
    if (savedDemoAuth) {
      try {
        currentUser = JSON.parse(savedDemoAuth);
        isSocialLoggedIn = true;
      } catch {}
    }
    Object.values(rooms).forEach(normalizeRoom);
  }

  updateHeaderUI();

  window.addEventListener('storage', e => {
    if (e.key === 'ongiRooms_v3' && e.newValue) {
      rooms = JSON.parse(e.newValue);
      if (r && rooms[r.id]) r = normalizeRoom(rooms[r.id]);
      render();
    }
  });

  const params = new URLSearchParams(location.search);
  if (params.has('room')) {
    await enter(location.href);
  } else {
    render();
  }
}

async function loadAllRoomsFromSupabase() {
  if (!USE_SUPABASE) return;
  const { data, error } = await sb
    .from('rooms')
    .select('id, token, data, updated_at')
    .order('updated_at', { ascending: false });
  if (error) return;
  (data || []).forEach(row => {
    const room = normalizeRoom(row.data);
    room.id = row.id;
    room.token = row.token;
    room.updatedAt = row.updated_at || room.updatedAt;
    rooms[room.id] = room;
  });
  saveLocal();
}

function subscribeRoomList() {
  if (!USE_SUPABASE || listChannel) return;
  listChannel = sb
    .channel('rooms-list-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms' }, payload => {
      if (payload.eventType === 'DELETE') {
        delete rooms[payload.old.id];
      } else if (payload.new?.data) {
        const updated = normalizeRoom(payload.new.data);
        updated.id = payload.new.id;
        updated.token = payload.new.token;
        updated.updatedAt = payload.new.updated_at;
        rooms[updated.id] = updated;
        if (r && r.id === updated.id) r = updated;
      }
      saveLocal();
      if (page === 'home' || (r && payload.new?.id === r.id)) render();
    })
    .subscribe();
}

async function refreshRoomListManual() {
  if (USE_SUPABASE) await loadAllRoomsFromSupabase();
  else rooms = JSON.parse(localStorage.getItem('ongiRooms_v3') || '{}');
  render();
  toast('모임 목록과 진행상황을 최신 상태로 업데이트했습니다.');
}

async function syncRoom(room) {
  normalizeRoom(room);
  room.updatedAt = new Date().toISOString();
  rooms[room.id] = room;
  saveLocal();
  if (!USE_SUPABASE) return;
  const { error } = await sb.from('rooms').upsert({
    id: room.id,
    token: room.token,
    owner_id: room.owner,
    data: room,
    updated_at: room.updatedAt
  });
  if (error) {
    console.error('Supabase 저장 오류:', error.message);
    toast('Supabase 저장 오류: ' + error.message);
  }
}

function subscribeRoom(roomId) {
  if (!USE_SUPABASE) return;
  if (roomChannel) { sb.removeChannel(roomChannel); roomChannel = null; }
  roomChannel = sb
    .channel(`room-${roomId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${roomId}` }, payload => {
      if (payload.eventType === 'DELETE') {
        delete rooms[roomId]; saveLocal();
        if (r && r.id === roomId) { r = null; toast('모임이 삭제되었습니다.'); go('home'); }
        return;
      }
      const next = payload.new?.data;
      if (next && r && r.id === roomId) {
        r = normalizeRoom(next);
        r.token = payload.new.token;
        r.updatedAt = payload.new.updated_at;
        rooms[r.id] = r; saveLocal(); render();
      }
    })
    .subscribe();
}

// ---------- UI Helpers ----------
function avatarHtml(key) {
  const found = ANIMALS.find(a => a.key === key) || ANIMALS[0];
  return `<span class="avatar"><img src="assets/${found.key}.webp" alt="${found.label}" onerror="this.parentElement.textContent='${found.emoji}'" style="width:100%;height:100%;border-radius:50%;object-fit:cover;"></span>`;
}
function pickerHtml(selected = 'chick') {
  return `<fieldset><legend>프로필 캐릭터 선택</legend><div class="picker">${ANIMALS.map(a =>
    `<label><input type="radio" name="avatar" value="${a.key}" ${a.key === selected ? 'checked' : ''}><span class="pick-img"><img src="assets/${a.key}.webp" alt="${a.label}" onerror="this.parentElement.textContent='${a.emoji}'"></span><span>${a.label}</span></label>`
  ).join('')}</div></fieldset>`;
}
function chosenAvatar() { return document.querySelector('[name=avatar]:checked')?.value || 'chick'; }
function btn(text, onclick, variant = 'primary', extra = '') {
  const cls = variant === 'primary' ? '' : variant;
  return `<button class="${cls} ${extra}" onclick="${onclick}">${text}</button>`;
}
function personName(id) { return esc(r?.people.find(p => p.id === id)?.name || '알 수 없음'); }
function isAdmin() { return Boolean(r && r.owner === uid); }
function isEditor() { return Boolean(r && (isAdmin() || r.editors.includes(uid))); }
function inviteUrl(result = false) {
  const base = location.href.split(/[?#]/)[0];
  return `${base}?room=${encodeURIComponent(r.id)}&token=${encodeURIComponent(r.token)}` + (result ? '&result=1' : '');
}

async function copyText(text, msg = '복사 완료!') {
  try { await navigator.clipboard.writeText(text); toast(msg); }
  catch { prompt('아래 내용을 복사하세요', text); }
}
async function digest(v) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v));
  return Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
}
function go(p) { page = p; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
function smartPage(room) { return room.done ? 'result' : room.rounds.length ? 'settle' : room.confirmed ? 'status' : 'schedule'; }

// ---------- Actions ----------
function openRoom(id, p) {
  const room = rooms[id];
  if (!room) return toast('모임 데이터를 찾을 수 없습니다.');
  r = normalizeRoom(room);
  subscribeRoom(r.id);
  go(p || smartPage(r));
}

async function createRoom() {
  const name = $('name').value.trim();
  const nick = $('nick').value.trim();
  const count = Number($('count').value);
  const password = $('password').value;
  if (!name || !nick || !Number.isInteger(count) || count < 1) return toast('모임 이름, 닉네임, 예상 인원을 확인하세요.');
  if (password && password.length < 4) return toast('비밀번호는 4자 이상 입력하세요.');

  const id = crypto.randomUUID();
  r = normalizeRoom({
    id, token: crypto.randomUUID(),
    passwordHash: password ? await digest(password) : null,
    name, owner: uid, count,
    people: [{ id: uid, name: nick, avatar: chosenAvatar(), slots: [], responded: false }],
    slots: [], confirmed: null, attendees: [], rounds: [], editors: [], notices: [], paidMap: {}, done: false
  });
  await syncRoom(r);
  subscribeRoom(r.id);
  toast(USE_SUPABASE ? '모임이 생성되고 Supabase에 저장되었습니다!' : '모임이 생성되었습니다! (친구 초대 시 Supabase 연동 필요)');
  go('share');
}

async function createDemoRoom() {
  const id = 'demo-' + crypto.randomUUID().slice(0, 8);
  const u2 = 'demo-jiyoung', u3 = 'demo-hyunwoo', u4 = 'demo-seoyeon';
  r = normalizeRoom({
    id, token: crypto.randomUUID(), passwordHash: null,
    name: '연말 친구들 모임 (예시)', owner: uid, count: 4,
    people: [
      { id: uid, name: '나(방장)', avatar: 'bear', slots: ['2026-12-26 18:00', '2026-12-27 14:00'], responded: true },
      { id: u2, name: '지영', avatar: 'cat', slots: ['2026-12-26 18:00'], responded: true },
      { id: u3, name: '현우', avatar: 'dog', slots: ['2026-12-26 18:00', '2026-12-27 14:00'], responded: true },
      { id: u4, name: '서연', avatar: 'rabbit', slots: ['2026-12-26 18:00'], responded: true }
    ],
    slots: ['2026-12-26 18:00', '2026-12-27 14:00'],
    confirmed: '2026-12-26 18:00', attendees: [uid, u2, u3, u4],
    rounds: [
      { title: '1차 고깃집', members: [uid, u2, u3, u4], expenses: [{ name: '삼겹살 & 음료', amount: 120000, payer: uid, members: [uid, u2, u3, u4] }] },
      { title: '2차 카페', members: [uid, u2, u4], expenses: [{ name: '커피 & 케이크', amount: 30000, payer: u2, members: [uid, u2, u4] }] }
    ],
    editors: [], notices: [{ id: 1, text: '강남역 10번 출구 앞 17:50 집결', done: false }], paidMap: {}, done: false
  });
  await syncRoom(r);
  toast('예시 모임이 추가되었습니다.');
  go('home');
}

async function editRoomName() {
  if (!isAdmin()) return;
  const next = prompt('새 모임 이름을 입력하세요.', r.name);
  if (!next || !next.trim()) return;
  r.name = next.trim();
  await syncRoom(r); render();
  toast('모임 이름이 수정되었습니다.');
}

async function deleteRoom(id) {
  const target = rooms[id];
  if (!target || target.owner !== uid) return toast('모임장만 삭제할 수 있습니다.');
  if (!confirm(`"${target.name}" 모임을 삭제할까요?`)) return;
  delete rooms[id]; saveLocal();
  if (USE_SUPABASE) await sb.from('rooms').delete().eq('id', id).eq('owner_id', uid);
  if (r && r.id === id) r = null;
  toast('모임이 삭제되었습니다.'); go('home');
}

async function enter(url) {
  let params;
  try { params = new URL(url, location.href).searchParams; } catch { return toast('올바른 초대 링크를 입력하세요.'); }
  const roomId = params.get('room'), token = params.get('token');
  if (!roomId || !token) return toast('초대 링크 정보가 올바르지 않습니다.');
  let room = rooms[roomId];
  if (USE_SUPABASE) {
    const { data, error } = await sb.from('rooms').select('id, token, data, updated_at').eq('id', roomId).eq('token', token).maybeSingle();
    if (error || !data) return toast('모임을 찾을 수 없거나 만료된 초대 링크입니다.');
    room = normalizeRoom(data.data); room.id = data.id; room.token = data.token; room.updatedAt = data.updated_at;
    rooms[roomId] = room; saveLocal();
  } else {
    if (!room) return toast('이 기기/브라우저에 모임 데이터가 없습니다. 친구 초대용으로 쓰려면 Supabase를 config.js에 연결하세요.');
    if (room.token !== token) return toast('만료되었거나 잘못된 초대 링크입니다.');
  }
  r = normalizeRoom(room); subscribeRoom(r.id);
  if (r.people.some(p => p.id === uid)) return go(params.has('result') ? 'result' : smartPage(r));
  go('join');
}

function joinByInput() { enter($('invite').value.trim()); }

async function joinNow() {
  const nick = $('nick').value.trim();
  if (!nick) return toast('닉네임을 입력하세요.');
  if (r.passwordHash && await digest($('joinPassword').value) !== r.passwordHash) return toast('비밀번호가 일치하지 않습니다.');
  if (!r.people.some(p => p.id === uid)) {
    if (r.people.length >= r.count) return toast('참여 인원이 가득 찼습니다.');
    r.people.push({ id: uid, name: nick, avatar: chosenAvatar(), slots: [], responded: false });
  }
  await syncRoom(r);
  toast(`${nick}님, 모임에 참여했습니다!`);
  go(smartPage(r));
}

// ---------- 초대 링크 공유 / 카카오톡 / QR / 재발급 ----------
async function shareInvite() {
  const url = inviteUrl();
  if (navigator.share) {
    try {
      await navigator.share({
        title: `옹기종기 - ${r.name}`,
        text: `"${r.name}" 모임에 초대합니다! 아래 링크로 들어와서 일정 투표와 정산을 함께 해보세요.`,
        url
      });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  copyText(url, '초대 링크가 복사되었습니다! 카카오톡이나 메신저에 붙여넣어 공유하세요.');
}

function shareToKakao() {
  const url = inviteUrl();
  const text = `[옹기종기] "${r.name}" 모임 초대 링크\n일정 투표부터 차수별 정산까지 한곳에서 함께해요!\n👉 ${url}`;
  copyText(text, '카카오톡 공유용 초대 메시지가 복사되었습니다! 카톡방에 붙여넣어 보내세요.');
}

async function renewToken() {
  if (!isAdmin() || !confirm('기존 초대 링크는 즉시 사용할 수 없게 되며 새 링크가 발급됩니다. 재발급할까요?')) return;
  r.token = crypto.randomUUID();
  await syncRoom(r);
  render();
  toast('새 초대 링크가 발급되었습니다! 기존 링크는 만료되었습니다.');
}

function showQR() {
  const el = $('qr');
  if (!el) return;
  const url = inviteUrl();
  el.innerHTML = '';

  if (typeof QRCode !== 'undefined') {
    try {
      new QRCode(el, {
        text: url,
        width: 210,
        height: 210,
        colorDark: '#28518E',
        colorLight: '#FFFFFF',
        correctLevel: QRCode.CorrectLevel.M
      });
      const caption = document.createElement('div');
      caption.className = 'muted';
      caption.style.marginTop = '8px';
      caption.style.textAlign = 'center';
      caption.textContent = '카메라로 QR 코드를 스캔하면 모임 참여 페이지로 이동합니다.';
      el.appendChild(caption);
      return;
    } catch (e) {
      console.warn('QRCode 렌더 실패, 외부 이미지 폴백 사용:', e);
    }
  }

  // 오프라인/CDN 차단 시 QR 이미지 폴백
  const img = document.createElement('img');
  img.src = `https://api.qrserver.com/v1/create-qr-code/?size=210x210&data=${encodeURIComponent(url)}`;
  img.alt = '모임 초대 QR 코드';
  img.style.width = '210px';
  img.style.height = '210px';
  img.style.borderRadius = '12px';
  el.appendChild(img);
}

// ---------- Schedule / Notice / Settlement ----------
async function addSlot() {
  if (!isAdmin()) return;
  const d = $('date').value, t = $('time').value;
  if (!d || !t) return toast('날짜와 시간을 선택하세요.');
  const s = `${d} ${t}`;
  if (!r.slots.includes(s)) { r.slots.push(s); r.slots.sort(); }
  await syncRoom(r); render();
}
async function removeSlot(i) {
  if (!isAdmin() || r.confirmed) return;
  const target = r.slots[i]; r.slots.splice(i, 1);
  r.people.forEach(p => { p.slots = p.slots.filter(s => s !== target); });
  await syncRoom(r); render();
}
async function respondSlots() {
  const me = r.people.find(p => p.id === uid); if (!me) return go('join');
  me.responded = true; me.slots = [...document.querySelectorAll('.availability:checked')].map(x => x.value);
  await syncRoom(r); render(); toast('내 가능 일정이 저장되었습니다!');
}
async function confirmSlot(i) {
  if (!isAdmin()) return;
  if (r.rounds.length) return toast('정산 시작 후에는 일정을 변경할 수 없습니다.');
  r.confirmed = r.slots[i];
  r.attendees = r.people.filter(p => p.slots.includes(r.confirmed)).map(p => p.id);
  if (!r.attendees.length) r.attendees = r.people.map(p => p.id);
  await syncRoom(r); toast('최종 일정이 확정되었습니다!'); go('status');
}
async function reopenSchedule() {
  if (!isAdmin() || r.rounds.length) return;
  r.confirmed = null; await syncRoom(r); go('schedule');
}
async function toggleAttendee(id, on) {
  if (!isAdmin()) return;
  if (on) { if (!r.attendees.includes(id)) r.attendees.push(id); }
  else r.attendees = r.attendees.filter(x => x !== id);
  await syncRoom(r); render();
}
async function addNotice() {
  const text = $('noticeInput').value.trim(); if (!text) return;
  r.notices.push({ id: Date.now(), text, done: false }); $('noticeInput').value = '';
  await syncRoom(r); render();
}
async function toggleNotice(id) {
  const item = r.notices.find(n => n.id === id); if (item) item.done = !item.done;
  await syncRoom(r); render();
}
async function removeNotice(id) {
  r.notices = r.notices.filter(n => n.id !== id); await syncRoom(r); render();
}
async function setEditor(id, on) {
  if (!isAdmin()) return;
  r.editors = r.editors.filter(x => x !== id); if (on) r.editors.push(id);
  await syncRoom(r); render();
}
async function addRound() {
  if (!isEditor() || !r.confirmed || r.rounds.length >= 10) return;
  const title = `${r.rounds.length + 1}차`;
  r.rounds.push({ title, members: r.attendees.length ? [...r.attendees] : r.people.map(p => p.id), expenses: [] });
  r.done = false; await syncRoom(r); render();
}
async function removeRound(i) {
  if (!isEditor() || !confirm(`${i + 1}차 정산 내역을 삭제할까요?`)) return;
  r.rounds.splice(i, 1); r.done = false; await syncRoom(r); render();
}
async function toggleRoundMember(i, id, on) {
  if (!isEditor()) return;
  const round = r.rounds[i];
  if (on) { if (!round.members.includes(id)) round.members.push(id); }
  else {
    if (round.expenses.some(e => e.members.includes(id))) { toast('먼저 해당 지출의 부담 대상을 수정하세요.'); return render(); }
    round.members = round.members.filter(x => x !== id);
  }
  r.done = false; await syncRoom(r); render();
}
async function addExpense(i) {
  if (!isEditor()) return;
  const round = r.rounds[i], name = $('item' + i).value.trim(), amount = Number($('amount' + i).value), payer = $('payer' + i).value;
  const members = [...document.querySelectorAll(`.cost${i}:checked`)].map(x => x.value);
  if (!name || !Number.isSafeInteger(amount) || amount <= 0 || !payer || !members.length) return toast('항목, 금액, 결제자, 부담 대상을 확인하세요.');
  round.expenses.push({ name, amount, payer, members });
  r.done = false; await syncRoom(r); render();
}
async function removeExpense(i, j) {
  if (!isEditor()) return;
  r.rounds[i].expenses.splice(j, 1); r.done = false; await syncRoom(r); render();
}

function calculate() {
  const paid = {}, owed = {}, balance = {}; let total = 0;
  r.people.forEach(p => { paid[p.id] = 0; owed[p.id] = 0; balance[p.id] = 0; });
  r.rounds.forEach(a => a.expenses.forEach(e => {
    total += e.amount; paid[e.payer] = (paid[e.payer] || 0) + e.amount;
    const q = Math.floor(e.amount / e.members.length), rem = e.amount % e.members.length;
    [...e.members].sort().forEach((id, idx) => { owed[id] = (owed[id] || 0) + q + (idx < rem ? 1 : 0); });
  }));
  const debtors = [], creditors = [];
  r.people.forEach(p => {
    const diff = (paid[p.id] || 0) - (owed[p.id] || 0); balance[p.id] = diff;
    if (diff < 0) debtors.push({ id: p.id, amount: -diff });
    else if (diff > 0) creditors.push({ id: p.id, amount: diff });
  });
  debtors.sort((a, b) => b.amount - a.amount); creditors.sort((a, b) => b.amount - a.amount);
  const transfers = []; let i = 0, j = 0;
  while (i < debtors.length && j < creditors.length) {
    const amt = Math.min(debtors[i].amount, creditors[j].amount);
    if (amt > 0) transfers.push({ key: `${debtors[i].id}->${creditors[j].id}:${amt}`, from: debtors[i].id, to: creditors[j].id, amount: amt });
    debtors[i].amount -= amt; creditors[j].amount -= amt;
    if (debtors[i].amount === 0) i++; if (creditors[j].amount === 0) j++;
  }
  return { paid, owed, balance, total, transfers };
}
async function togglePaid(key) { r.paidMap[key] = !r.paidMap[key]; await syncRoom(r); render(); }
function copyResultSummary() {
  const c = calculate();
  const lines = [`[옹기종기 정산 결과] ${r.name}`, `총 지출: ${money(c.total)}`, '', '■ 개인별 정산', ...r.people.map(p => `- ${p.name}: 결제 ${money(c.paid[p.id])} / 부담 ${money(c.owed[p.id])}`), '', '■ 최소 송금 안내', ...(c.transfers.length ? c.transfers.map(t => `- ${r.people.find(p => p.id === t.from)?.name} → ${r.people.find(p => p.id === t.to)?.name}: ${money(t.amount)}${r.paidMap[t.key] ? ' (완료)' : ''}`) : ['- 추가 송금 없음'])];
  copyText(lines.join('\n'), '정산 결과 요약이 복사되었습니다!');
}
async function finishRoom() {
  if (!isAdmin()) return;
  if (!r.rounds.some(a => a.expenses.length)) return toast('지출을 1건 이상 등록하세요.');
  r.done = true; await syncRoom(r); render(); toast('정산 완료 처리되었습니다!');
}

// ---------- Render ----------
function render() {
  let h = '';
  if (page === 'home') {
    const myRooms = Object.values(rooms)
      .filter(a => a.people.some(p => p.id === uid))
      .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
    const filtered = myRooms.filter(a => filterTab === 'active' ? !a.done : filterTab === 'done' ? a.done : true);

    h = `
      ${!USE_SUPABASE ? `
        <div class="login-banner" style="background:#FFF4D4; border-color:#F3D18D;">
          <div>
            <strong>⚠️ 현재 '로컬 체험 모드'입니다 (친구 초대 불가)</strong>
            <div class="muted">모임 정보가 내 브라우저에만 저장되므로 친구에게 링크를 보내도 열리지 않습니다. 친구와 함께 쓰려면 <code>config.js</code>에 Supabase URL과 ANON KEY를 입력하세요.</div>
          </div>
          ${btn('연결 안내 보기', "toast('README.md와 config.js를 확인해 Supabase를 연결하세요!')", 'secondary', 'btn-sm')}
        </div>
      ` : ''}

      <section class="hero">
        <div class="hero-art">${ANIMALS.map(a => `<div class="art-badge"><img src="assets/${a.key}.webp" alt="${a.label}" onerror="this.parentElement.textContent='${a.emoji}'"></div>`).join('')}</div>
        <span class="hero-tag">사람도 정보도 옹기종기</span>
        <h1>일정부터 정산까지,<br>옹기종기 여기서!</h1>
        <p class="intro">친구들과 약속을 잡는 순간부터 모임이 끝나는 순간까지, 링크 하나로 한곳에서 해결하세요.</p>
        <div class="btn-group">
          ${btn('모임 만들기', "go('create')")}
          ${btn('모임 참여하기', "go('invite')", 'secondary')}
          ${btn('예시 모임 체험', 'createDemoRoom()', 'ghost')}
        </div>
      </section>

      ${!isSocialLoggedIn ? `
        <div class="login-banner">
          <div>
            <strong>이전 모임 목록을 계속 저장해 두고 싶다면?</strong>
            <div class="muted">간편 로그인으로 내 모임 목록과 진행상황을 계정과 안전하게 연동하세요.</div>
          </div>
          ${btn('간편 로그인', 'openAuthModal()', 'primary', 'btn-sm')}
        </div>
      ` : ''}

      <section>
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
          <div>
            <h2 style="margin:0;">내 모임 목록 & 실시간 진행상황</h2>
            <div class="muted"><span class="live-dot"></span>참여·투표·정산 상태가 목록에 바로 업데이트됩니다.</div>
          </div>
          <div class="btn-group" style="margin:0;">
            ${btn(`전체 (${myRooms.length})`, "filterTab='all';render()", filterTab === 'all' ? 'primary' : 'ghost', 'btn-sm')}
            ${btn('진행 중', "filterTab='active';render()", filterTab === 'active' ? 'primary' : 'ghost', 'btn-sm')}
            ${btn('종료됨', "filterTab='done';render()", filterTab === 'done' ? 'primary' : 'ghost', 'btn-sm')}
            ${btn('새로고침', 'refreshRoomListManual()', 'secondary', 'btn-sm')}
          </div>
        </div>

        ${filtered.length ? filtered.map(a => {
          const prog = getRoomProgress(a);
          const steps = ['1. 모집', '2. 일정 조율', '3. 정산 진행', '4. 완료'];
          return `
            <div class="room-list-card">
              <div class="room-card-top">
                <div>
                  <strong style="font-size:17px;">${esc(a.name)}</strong>
                  <span class="badge ${prog.badgeClass}" style="margin-left:6px;">${prog.statusText}</span>
                </div>
                <span class="muted">최근 업데이트: ${formatTimeAgo(a.updatedAt)}</span>
              </div>

              <div class="step-track">
                ${steps.map((label, idx) => {
                  const s = idx + 1;
                  const cls = s < prog.step ? 'done' : s === prog.step ? 'active' : '';
                  return `<div class="step-pill ${cls}">${label}</div>`;
                }).join('')}
              </div>

              <div class="room-metrics">
                <span>👥 참여 <strong>${a.people.length}/${a.count}명</strong></span>
                <span>📅 투표 <strong>${prog.votedCount}/${a.people.length}명</strong></span>
                <span>💰 총 지출 <strong>${money(prog.totalExpenses)}</strong></span>
                ${a.confirmed ? `<span>📌 확정 <strong>${esc(a.confirmed)}</strong></span>` : ''}
              </div>

              <div class="btn-group" style="margin:0;">
                ${btn('이어서 보기', `openRoom('${a.id}')`, 'secondary', 'btn-sm')}
                ${btn('일정', `openRoom('${a.id}','schedule')`, 'ghost', 'btn-sm')}
                ${btn('정산', `openRoom('${a.id}','settle')`, 'ghost', 'btn-sm')}
                ${a.owner === uid ? btn('삭제', `deleteRoom('${a.id}')`, 'danger', 'btn-sm') : ''}
              </div>
            </div>
          `;
        }).join('') : '<p class="muted">아직 저장된 모임이 없습니다. 새 모임을 만들거나 예시 모임을 추가해 보세요.</p>'}
      </section>

      <div class="features">
        <section><span class="feature-num">01</span><h2>일정 조율</h2><p class="muted">복수 날짜·시간 투표와 최다 참석 가능일 추천으로 빠르게 확정해요.</p></section>
        <section><span class="feature-num">02</span><h2>참석자 연동</h2><p class="muted">확정된 참석자 명단이 차수별 정산에 자동으로 연동돼요.</p></section>
        <section><span class="feature-num">03</span><h2>최소 송금 정산</h2><p class="muted">여러 결제자와 차수별 비용을 합산해 송금 횟수를 최소화해요.</p></section>
      </div>
    `;
  } else if (page === 'create') {
    h = `<section><h2>새 모임 만들기</h2>
      ${!USE_SUPABASE ? '<p class="muted" style="color:#8A5A00;background:#FFF4D4;padding:10px 12px;border-radius:10px;">⚠️ Supabase가 아직 연결되지 않아 이 브라우저에서만 보입니다. 친구에게 링크로 초대하려면 <code>config.js</code>에 Supabase 정보를 입력하세요.</p>' : ''}
      <label class="field-label" for="name">모임 이름</label><input id="name" placeholder="예: 친구들과 연말 송년회">
      <div class="grid-2">
        <div><label class="field-label" for="nick">내 닉네임 (모임장)</label><input id="nick" placeholder="예: 민수"></div>
        <div><label class="field-label" for="count">예상 인원</label><input id="count" type="number" min="1" value="6"></div>
      </div>
      <label class="field-label" for="password">모임 비밀번호 (선택, 4자 이상)</label><input id="password" type="password" minlength="4" placeholder="설정하지 않으면 링크만으로 참여 가능">
      ${pickerHtml('bear')}
      <div class="btn-group">${btn('모임 생성 & 링크 발급', 'createRoom()')}${btn('취소', "go('home')", 'ghost')}</div></section>`;
  } else if (page === 'invite') {
    h = `<section><h2>초대 링크로 참여하기</h2><p class="muted">전달받은 옹기종기 초대 링크를 붙여넣으세요.</p>
      <input id="invite" placeholder="https://...?room=...&token=...">
      <div class="btn-group">${btn('참여하기', 'joinByInput()')}${btn('홈으로', "go('home')", 'ghost')}</div></section>`;
  } else if (page === 'join' && r) {
    h = `<section><h2>${esc(r.name)} 참여하기</h2><p class="muted">닉네임만으로 바로 참여할 수 있어요. (${r.people.length}/${r.count}명)</p>
      <label class="field-label" for="nick">닉네임</label><input id="nick" placeholder="닉네임">
      ${r.passwordHash ? '<label class="field-label" for="joinPassword">모임 비밀번호</label><input id="joinPassword" type="password">' : ''}
      ${pickerHtml('chick')}${btn('모임 참여 완료', 'joinNow()')}</section>`;
  } else if (page === 'share' && r && isAdmin()) {
    h = `<section>
      <h2>모임 초대 링크 관리</h2>
      <p><strong>${esc(r.name)}</strong> · 현재 ${r.people.length}/${r.count}명</p>
      <progress max="${r.count}" value="${r.people.length}"></progress>
      ${!USE_SUPABASE ? '<p class="muted" style="color:#8A5A00;background:#FFF4D4;padding:10px 12px;border-radius:10px;">⚠️ 현재 로컬 체험 모드입니다. 친구가 이 링크를 열어도 모임 데이터를 불러오려면 <code>config.js</code>에 Supabase를 연결해야 합니다.</p>' : ''}
      <label class="field-label">고유 초대 URL</label>
      <input readonly value="${esc(inviteUrl())}">
      <div class="btn-group">
        ${btn('링크 복사', 'copyText(inviteUrl(), "초대 링크가 복사되었습니다!")')}
        <button class="oauth-btn kakao" onclick="shareToKakao()">💬 카카오톡 공유 메시지 복사</button>
        ${btn('기기 공유하기', 'shareInvite()', 'secondary')}
        ${btn('QR 코드 보기', 'showQR()', 'ghost')}
      </div>
      <div id="qr" style="flex-direction:column; align-items:center;"></div>
      <hr style="border:none;border-top:1px solid var(--line);margin:18px 0;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
        <div>
          <strong>초대 링크 재발급</strong>
          <div class="muted">링크가 외부에 노출되었을 때 기존 토큰을 무효화하고 새 링크를 만듭니다.</div>
        </div>
        ${btn('🔄 링크 재발급', 'renewToken()', 'danger', 'btn-sm')}
      </div>
      <div class="btn-group" style="margin-top:14px;">
        ${btn('모임 현황으로', "go('status')")}
      </div>
    </section>`;
  } else if (r) {
    const navTabs = [['status', '모임 현황'], ['schedule', '일정 조율'], ['settle', '차수별 정산'], ['result', '정산 결과']];
    h = `<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
      <h1 style="margin:0;">${esc(r.name)}</h1>
      ${isAdmin() ? `<div class="btn-group" style="margin:0;">${btn('이름 수정', 'editRoomName()', 'ghost', 'btn-sm')}${btn('초대 관리', "go('share')", 'secondary', 'btn-sm')}</div>` : ''}
    </div>
    <nav class="room-nav">${navTabs.map(([id, label]) => btn(label, `go('${id}')`, page === id ? 'primary' : 'ghost')).join('')}</nav>`;

    if (page === 'status') {
      h += `<section><h2>모임 현황</h2><p>확정 일정: <strong style="color:var(--blue);">${esc(r.confirmed || '조율 중')}</strong></p>
        <div>${r.people.map(p => `<span class="person">${avatarHtml(p.avatar)}${esc(p.name)}${p.id === r.owner ? ' 👑' : ''}</span>`).join('')}</div>
        <hr style="border:none;border-top:1px solid var(--line);margin:16px 0;">
        <h3>확정 참석자 (정산 자동 연동)</h3>
        <div>${r.people.map(p => `<label><input type="checkbox" ${r.attendees.includes(p.id) ? 'checked' : ''} ${isAdmin() ? '' : 'disabled'} onchange="toggleAttendee('${p.id}', this.checked)">${esc(p.name)}</label>`).join('')}</div>
        ${isAdmin() && r.confirmed && !r.rounds.length ? `<div class="btn-group">${btn('일정 재조율하기', 'reopenSchedule()', 'ghost', 'btn-sm')}</div>` : ''}
      </section>
      <section><h2>공지 및 준비물 체크리스트</h2>
        <div class="inline-form" style="margin-bottom:12px;"><input id="noticeInput" placeholder="예: 18시 강남역 집결">${btn('추가', 'addNotice()', 'secondary')}</div>
        ${r.notices.length ? r.notices.map(n => `<div class="notice-row-item"><label class="${n.done ? 'done' : ''}"><input type="checkbox" ${n.done ? 'checked' : ''} onchange="toggleNotice(${n.id})"><span>${esc(n.text)}</span></label>${btn('삭제', `removeNotice(${n.id})`, 'danger', 'btn-sm')}</div>`).join('') : '<p class="muted">등록된 공지가 없습니다.</p>'}
      </section>`;
    }
    if (page === 'schedule') {
      const me = r.people.find(p => p.id === uid);
      const counts = r.slots.map(s => r.people.filter(p => p.slots.includes(s)).length);
      const maxCount = counts.length ? Math.max(...counts) : 0;
      const bestSlots = maxCount > 0 ? r.slots.filter((_, i) => counts[i] === maxCount) : [];
      h += `<section><h2>일정 조율</h2>
        <p class="muted">참여 ${r.people.length}/${r.count}명 · 응답 ${r.people.filter(p => p.responded || p.slots.length).length}명</p>
        ${bestSlots.length ? `<div class="recommend-box">✨ <strong>추천 일정:</strong> ${bestSlots.map(esc).join(', ')} (${maxCount}명 가능)</div>` : ''}
        ${isAdmin() && !r.confirmed ? `<div class="grid-2" style="background:var(--cream);padding:12px;border-radius:14px;margin-bottom:14px;">
          <div><label class="field-label" for="date">후보 날짜</label><input type="date" id="date"></div>
          <div><label class="field-label" for="time">후보 시간</label><input type="time" id="time" value="18:00"></div>
          <div style="grid-column:1/-1;">${btn('+ 후보 일정 추가', 'addSlot()', 'secondary', 'btn-sm')}</div></div>` : ''}
        ${r.slots.length ? r.slots.map((s, i) => {
          const voters = r.people.filter(p => p.slots.includes(s));
          const pct = r.people.length ? Math.round((voters.length / r.people.length) * 100) : 0;
          const isBest = maxCount > 0 && voters.length === maxCount;
          return `<div class="slot ${isBest ? 'best' : ''}"><div class="slot-header">
            <label style="font-weight:700;"><input class="availability" type="checkbox" value="${esc(s)}" ${me?.slots.includes(s) ? 'checked' : ''} ${r.confirmed ? 'disabled' : ''}>${esc(s)} ${isBest ? '<span class="badge badge-yellow">추천</span>' : ''} ${r.confirmed === s ? '<span class="badge badge-mint">확정</span>' : ''}</label>
            <div class="btn-group" style="margin:0;">${isAdmin() && !r.confirmed ? btn('이 일정 확정', `confirmSlot(${i})`, 'primary', 'btn-sm') + btn('삭제', `removeSlot(${i})`, 'danger', 'btn-sm') : ''}</div>
          </div><div class="slot-bar"><div class="slot-bar-fill" style="width:${pct}%"></div></div>
          <div class="muted">${voters.length}명 가능: ${voters.map(p => esc(p.name)).join(', ') || '아직 없음'}</div></div>`;
        }).join('') : '<p class="muted">후보 일정을 추가해 주세요.</p>'}
        ${!r.confirmed && r.slots.length ? `<div class="btn-group">${btn('내 응답 저장하기', 'respondSlots()')}</div>` : ''}</section>`;
    }
    if (page === 'settle') {
      h += `<section><h2>차수별 정산</h2>
        ${!r.confirmed ? '<p class="muted">먼저 일정을 확정해 주세요.</p>' : isEditor() ? btn(`+ 차수 추가 (${r.rounds.length}/10)`, 'addRound()') : '<p class="muted">조회 전용</p>'}
        ${isAdmin() && r.people.length > 1 ? `<div style="margin-top:12px;padding:10px 12px;background:var(--cream);border-radius:12px;"><strong style="font-size:13px;">지정 결제자 권한</strong><br>${r.people.filter(p => p.id !== uid).map(p => `<label><input type="checkbox" ${r.editors.includes(p.id) ? 'checked' : ''} onchange="setEditor('${p.id}', this.checked)">${esc(p.name)}</label>`).join('')}</div>` : ''}</section>`;
      r.rounds.forEach((round, i) => {
        h += `<section class="round-card"><div style="display:flex;justify-content:space-between;align-items:center;"><h2 style="margin:0;">${esc(round.title || `${i + 1}차`)}</h2>${isEditor() ? btn('삭제', `removeRound(${i})`, 'danger', 'btn-sm') : ''}</div>
          <p class="muted">참석자</p><div>${r.people.map(p => `<label><input type="checkbox" ${round.members.includes(p.id) ? 'checked' : ''} ${isEditor() ? '' : 'disabled'} onchange="toggleRoundMember(${i}, '${p.id}', this.checked)">${esc(p.name)}</label>`).join('')}</div>
          <hr style="border:none;border-top:1px solid var(--line);margin:12px 0;">
          ${round.expenses.map((e, j) => `<div class="expense-row"><div><strong>${esc(e.name)}</strong> · ${money(e.amount)} · <span class="badge badge-blue">${personName(e.payer)} 결제</span><div class="muted">부담: ${e.members.map(personName).join(', ')}</div></div>${isEditor() ? btn('삭제', `removeExpense(${i}, ${j})`, 'danger', 'btn-sm') : ''}</div>`).join('') || '<p class="muted">등록된 지출이 없습니다.</p>'}
          ${isEditor() ? `<div style="background:var(--cream);padding:12px;border-radius:12px;margin-top:12px;"><div class="grid-2"><input id="item${i}" placeholder="지출 항목"><input id="amount${i}" type="number" min="1" placeholder="금액"></div><select id="payer${i}">${r.people.map(p => `<option value="${p.id}">${esc(p.name)} 결제</option>`).join('')}</select><div>${round.members.map(id => `<label><input class="cost${i}" type="checkbox" value="${id}" checked>${personName(id)}</label>`).join('')}</div><div class="btn-group">${btn('지출 등록', `addExpense(${i})`, 'secondary', 'btn-sm')}</div></div>` : ''}</section>`;
      });
      h += `<div class="btn-group">${btn('정산 결과 확인', "go('result')")}</div>`;
    }
    if (page === 'result') {
      const c = calculate();
      h += `<section><h2>전체 지출 ${money(c.total)}</h2>
        <table><thead><tr><th>이름</th><th>결제액</th><th>부담액</th><th>차액</th></tr></thead><tbody>
        ${r.people.map(p => { const d = c.balance[p.id]; return `<tr><td>${esc(p.name)}</td><td>${money(c.paid[p.id])}</td><td>${money(c.owed[p.id])}</td><td class="${d > 0 ? 'diff-plus' : d < 0 ? 'diff-minus' : ''}">${d > 0 ? '+' : ''}${money(d)}</td></tr>`; }).join('')}</tbody></table>
        <h3>최소 송금 안내</h3>
        ${c.transfers.map(t => `<div class="transfer-row"><span class="${r.paidMap[t.key] ? 'done' : ''}">${personName(t.from)} → ${personName(t.to)} <strong>${money(t.amount)}</strong></span>${btn(r.paidMap[t.key] ? '송금 완료 ✓' : '완료 체크', `togglePaid('${t.key}')`, r.paidMap[t.key] ? 'secondary' : 'ghost', 'btn-sm')}</div>`).join('') || '<p class="muted">추가 송금 없음</p>'}
        <div class="btn-group" style="margin-top:14px;">${btn('정산 결과 복사', 'copyResultSummary()', 'secondary')}${isAdmin() ? btn('결과 링크 복사', 'copyText(inviteUrl(true), "결과 링크 복사 완료!")', 'ghost') : ''}${isAdmin() && !r.done ? btn('정산 완료 확정', 'finishRoom()') : ''}${isEditor() ? btn('수정하기', "go('settle')", 'ghost') : ''}</div></section>`;
    }
  }
  if (page !== 'home') h += `<div class="btn-group" style="margin-top:8px;">${btn('← 홈으로', "go('home')", 'ghost', 'btn-sm')}</div>`;
  app.innerHTML = h;
}

initAuthAndLoad();
