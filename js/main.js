/* =========================================================
  01. SELERIA FARM — MAIN CLIENT SCRIPT (FULL REWRITE)
========================================================= */

const API_BASE_URL = '/api';
const NOTIFICATION_POLL_INTERVAL_MS = 20000;

const INQUIRY_TYPE_LABELS = {
  ALL: '전체',
  ETC: '기타',
  RECOVERY: '복구',
  EVENT: '이벤트',
  NOTICE: '공지',
  BUG: '버그',
  CASH: '캐시'
};

const INQUIRY_STATUS_LABELS = {
  UNASSIGNED: '미처리',
  IN_PROGRESS: '처리중',
  ARCHIVED: '처리완료'
};

const CONTENT_DETAILS = {
  farming: {
    code: '01 · FARMING',
    title: '농사 - FARMING',
    subtitle: '사계절 작물 재배와 농장 성장 콘텐츠',
    summary: '봄·여름·가을·겨울 계절 흐름에 맞춰 특산 작물을 파종하고 수확하여 농장을 확장하는 핵심 생활 콘텐츠입니다.',
    points: [
      '계절별 성장 조건과 수확 특성을 활용한 농장 운영',
      '수확물을 활용한 요리 재료 공급 및 상점 거래 연계',
      '세부 작물 목록, 성장 시간 및 수익 수치는 밸런스 확정 후 반영 예정'
    ]
  },
  mining: {
    code: '02 · MINING',
    title: '채광 - MINING',
    subtitle: '광맥 탐사와 희귀 광물·보석 채취',
    summary: '신비로운 광산 구역에서 각종 광석과 보석을 채굴하여 장비 제작·강화 및 공방 재료로 활용하는 콘텐츠입니다.',
    points: [
      '구역별 광물 분포 및 채광 숙련도 연계',
      '채굴 자원을 통한 도구·장비 제작 및 생활 아이템 가공',
      '세부 드롭률 및 채광 수치 가이드는 정식 오픈 전 업데이트 예정'
    ]
  },
  fishing: {
    code: '03 · FISHING',
    title: '낚시 - FISHING',
    subtitle: '시간대·날씨별 고유 어종 수집과 도감',
    summary: '낮과 밤, 날씨 변화에 따라 달라지는 낚시터에서 고유 어종을 낚아 도감을 채우고 보상을 얻는 콘텐츠입니다.',
    points: [
      '시간대·날씨·낚시터 조건에 따른 어종 출현 차이',
      '어종 도감 완성 및 요리·거래 연계 활용',
      '상세 어종 목록과 획득 수치는 추후 공지 및 가이드를 통해 안내 예정'
    ]
  },
  hunting: {
    code: '04 · HUNTING',
    title: '사냥 - HUNTING',
    subtitle: '필드 몬스터 토벌과 전리품 제작',
    summary: '위험 지역과 필드를 탐험하며 몬스터를 공략하고 전리품을 모아 모험 장비를 갖추는 전투·탐험 콘텐츠입니다.',
    points: [
      '필드 구역별 몬스터 패턴 및 전리품 드롭 구성',
      '생활 콘텐츠(요리·채광 등)와 결합한 안정적인 사냥 준비',
      '상세 몬스터 스펙 및 보상 수치는 테스트 후 확정 반영 예정'
    ]
  },
  cooking: {
    code: '05 · COOKING',
    title: '요리 - COOKING',
    subtitle: '농작물·어획물 조합과 플레이 버프',
    summary: '농사, 낚시, 사냥 등으로 얻은 재료를 조합해 다양한 요리를 만들고 모험에 도움이 되는 효과를 얻는 콘텐츠입니다.',
    points: [
      '직접 수확한 작물과 어획물을 활용한 레시피 제작',
      '요리 등급 및 조합에 따른 유용한 버프 효과 제공',
      '세부 레시피 목록 및 효과 수치는 추후 업데이트 예정'
    ]
  }
};

window.currentUser = null;
let isEmailVerified = false;
let currentDrawerType = 'ALL';
let cachedInquiries = [];
let notificationTimer = null;

// 비밀번호 찾기 상태
let resetEmailVerified = false;
let resetVerifiedEmail = '';

// 홈 히어로 & 서버 소개 상태
let cachedSiteContent = {
  heroEyebrow: 'MINECRAFT BEDROCK · LIFE & ADVENTURE SERVER',
  heroTitle: 'SELERIA',
  serverAddress: 'play.seleria.kr', // 기본 서버 주소
  serverPort: '19132',             // 기본 서버 포트
  heroSubtitle: 'FARM',
  heroDescription: '사계절이 흐르는 별빛 농장에서\n나만의 이야기와 모험을 시작하세요.',
  serverIntroTitle: '서버 소개',
  serverIntroLead: '사계절이 흐르는 별빛 농장 컨셉의 생활·탐험 서버입니다.',
  serverIntroBody: '셀레리아 팜 서버에 오신 것을 환영합니다. 농사, 채광, 낚시, 사냥, 요리 등 다양한 콘텐츠를 자유롭게 즐겨보세요.'
};
let isEditingSiteContent = false;

const elements = {
  themeToggle: document.getElementById('themeToggle'),
  menuToggle: document.getElementById('menuToggle'),
  mainNav: document.getElementById('mainNav'),
  openAuthBtn: document.getElementById('openAuthBtn'),
  openProfileBtn: document.getElementById('openProfileBtn'),
  notificationWrapper: document.getElementById('notificationWrapper'),
  notificationBellBtn: document.getElementById('notificationBellBtn'),
  notificationBadge: document.getElementById('notificationBadge'),
  notificationDropdown: document.getElementById('notificationDropdown'),
  notificationList: document.getElementById('notificationList'),
  markAllReadBtn: document.getElementById('markAllReadBtn'),
  enablePushBtn: document.getElementById('enablePushBtn'),
  supportBtn: document.getElementById('supportBtn'),
  openInquiryDrawerBtn: document.getElementById('openInquiryDrawerBtn'),
  inquiryDrawerCountBadge: document.getElementById('inquiryDrawerCountBadge'),
  inquiryDrawerBackdrop: document.getElementById('inquiryDrawerBackdrop'),
  inquiryDrawer: document.getElementById('inquiryDrawer'),
  closeInquiryDrawerBtn: document.getElementById('closeInquiryDrawerBtn'),
  inquiryTypeTabs: document.querySelectorAll('#inquiryTypeTabs button'),
  inquiryDrawerList: document.getElementById('inquiryDrawerList'),
  contentCards: document.querySelectorAll('.content-card[data-content-key]'),
  contentDetailModalOverlay: document.getElementById('contentDetailModalOverlay'),
  closeContentDetailBtn: document.getElementById('closeContentDetailBtn'),
  contentDetailCode: document.getElementById('contentDetailCode'),
  contentDetailTitle: document.getElementById('contentDetailTitle'),
  contentDetailSubtitle: document.getElementById('contentDetailSubtitle'),
  contentDetailBody: document.getElementById('contentDetailBody'),
  authModalOverlay: document.getElementById('authModalOverlay'),
  closeAuthModalBtn: document.getElementById('closeAuthModalBtn'),
  authModalTitle: document.getElementById('authModalTitle'),
  authModalDesc: document.getElementById('authModalDesc'),
  authTabs: document.querySelectorAll('.auth-tabs button'),
  loginForm: document.getElementById('loginForm'),
  registerForm: document.getElementById('registerForm'),
  loginMessage: document.getElementById('loginMessage'),
  registerMessage: document.getElementById('registerMessage'),
  loginSubmitBtn: document.getElementById('loginSubmitBtn'),
  registerSubmitBtn: document.getElementById('registerSubmitBtn'),
  regEmail: document.getElementById('regEmail'),
  sendCodeBtn: document.getElementById('sendCodeBtn'),
  verifyCodeBox: document.getElementById('verifyCodeBox'),
  verifyCodeInput: document.getElementById('verifyCodeInput'),
  verifyCodeBtn: document.getElementById('verifyCodeBtn'),
  emailVerifyMessage: document.getElementById('emailVerifyMessage'),
  regUsername: document.getElementById('regUsername'),
  regNickname: document.getElementById('regNickname'),
  regPassword: document.getElementById('regPassword'),
  regPasswordConfirm: document.getElementById('regPasswordConfirm'),
  profileBackdrop: document.getElementById('profileBackdrop'),
  profileSidebar: document.getElementById('profileSidebar'),
  closeProfileBtn: document.getElementById('closeProfileBtn'),
  profileNickname: document.getElementById('profileNickname'),
  profileRoleBadge: document.getElementById('profileRoleBadge'),
  profileUsername: document.getElementById('profileUsername'),
  profileNicknameText: document.getElementById('profileNicknameText'),
  profileCreatedAt: document.getElementById('profileCreatedAt'),
  logoutBtn: document.getElementById('logoutBtn'),
  staffQuickMenuSection: document.getElementById('staffQuickMenuSection'),
  openArchiveLinkBtn: document.getElementById('openArchiveLinkBtn'),
  openStatsLinkBtn: document.getElementById('openStatsLinkBtn'),
  toggleNicknameEditBtn: document.getElementById('toggleNicknameEditBtn'),
  nicknameEditBox: document.getElementById('nicknameEditBox'),
  newNicknameInput: document.getElementById('newNicknameInput'),
  saveNicknameBtn: document.getElementById('saveNicknameBtn'),
  adminMenuSection: document.getElementById('adminMenuSection'),
  openMemberModalBtn: document.getElementById('openMemberModalBtn'),
  memberModalOverlay: document.getElementById('memberModalOverlay'),
  closeMemberModalBtn: document.getElementById('closeMemberModalBtn'),
  memberModalMessage: document.getElementById('memberModalMessage'),
  memberListContainer: document.getElementById('memberListContainer')
};

document.addEventListener('DOMContentLoaded', async () => {
  initTheme();
  ensurePasswordResetUI();
  bindSiteContentEditor();
  ensureNotificationClearAllUI();
  initHeroStartModalAndButton();
  bindEvents();
  await restoreSession();
  await loadSiteContent();
}
});

function isMasterUser(user = window.currentUser) {
  if (!user) return false;
  return Boolean(user.isMasterGM) || String(user.username || '').toLowerCase() === 'gm';
}

function initTheme() {
  const savedTheme = localStorage.getItem('seleria_theme') || 'dark';
  applyTheme(savedTheme);
}

function applyTheme(theme) {
  const safeTheme = theme === 'light' ? 'light' : 'dark';
  document.body.setAttribute('data-theme', safeTheme);
  localStorage.setItem('seleria_theme', safeTheme);
  if (elements.themeToggle) {
    elements.themeToggle.textContent = safeTheme === 'dark' ? '☼' : '☾';
  }
}

async function apiRequest(endpoint, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers
  });

  let data = {};
  try {
    data = await response.json();
  } catch {
    data = {};
  }

  if (!response.ok) {
    throw new Error(data.error || data.message || '요청 처리 중 오류가 발생했습니다.');
  }

  return data;
}

function setMobileNavOpen(open) {
  if (!elements.mainNav) return;
  elements.mainNav.classList.toggle('active', Boolean(open));
  elements.menuToggle?.setAttribute('aria-expanded', String(Boolean(open)));
}

function initHeroStartModalAndButton() {
  const heroTitleEl = document.getElementById('homeHeroTitle');
  if (heroTitleEl && (!cachedSiteContent.heroTitle || cachedSiteContent.heroTitle === '셀레리아')) {
    cachedSiteContent.heroTitle = 'SELERIA';
    heroTitleEl.textContent = 'SELERIA';
  }
  
/* =========================
  02. 비밀번호 찾기 UI (가입 이메일 자동 인증번호 발송)
========================= */
function ensurePasswordResetUI() {
  if (!elements.loginForm || document.getElementById('openPasswordResetBtn')) return;

  const triggerWrap = document.createElement('div');
  triggerWrap.style.cssText = 'margin-top:10px;text-align:center;';
  triggerWrap.innerHTML = `
    <button type="button" id="openPasswordResetBtn" style="background:transparent;border:0;color:var(--accent);font-size:0.82rem;text-decoration:underline;cursor:pointer;">
      비밀번호 찾기 (가입 메일 인증)
    </button>
  `;
  elements.loginForm.appendChild(triggerWrap);

  const resetForm = document.createElement('form');
  resetForm.id = 'passwordResetForm';
  resetForm.hidden = true;
  resetForm.style.cssText = 'display:flex;flex-direction:column;gap:10px;margin-top:6px;';
  resetForm.innerHTML = `
    <div style="display:flex;gap:6px;">
      <input type="email" id="resetEmailInput" placeholder="회원가입 시 등록한 이메일" required style="flex:1;padding:10px 12px;border-radius:8px;border:1px solid var(--card-border);background:var(--input-bg);color:var(--text-main);" />
      <button type="button" id="sendResetCodeBtn" class="notice-cat-btn" style="white-space:nowrap;">인증번호 발송</button>
    </div>
    <div id="resetCodeVerifyRow" style="display:none;gap:6px;">
      <input type="text" id="resetCodeInput" maxlength="6" placeholder="인증번호 6자리" style="flex:1;padding:10px 12px;border-radius:8px;border:1px solid var(--card-border);background:var(--input-bg);color:var(--text-main);" />
      <button type="button" id="verifyResetCodeBtn" class="notice-cat-btn" style="white-space:nowrap;">번호 확인</button>
    </div>
    <div id="resetNewPwRow" style="display:none;flex-direction:column;gap:8px;">
      <input type="password" id="resetNewPasswordInput" placeholder="새 비밀번호 (8자 이상)" style="padding:10px 12px;border-radius:8px;border:1px solid var(--card-border);background:var(--input-bg);color:var(--text-main);" />
      <input type="password" id="resetNewPasswordConfirmInput" placeholder="새 비밀번호 확인" style="padding:10px 12px;border-radius:8px;border:1px solid var(--card-border);background:var(--input-bg);color:var(--text-main);" />
      <button type="submit" id="submitPasswordResetBtn" class="submit-button">비밀번호 변경하기</button>
    </div>
    <p id="passwordResetMessage" style="font-size:0.8rem;min-height:18px;color:var(--accent);"></p>
    <button type="button" id="backToLoginFromResetBtn" style="background:transparent;border:0;color:var(--text-muted);font-size:0.8rem;cursor:pointer;">← 로그인 화면으로 돌아가기</button>
  `;

  elements.loginForm.parentElement?.insertBefore(resetForm, elements.loginForm.nextSibling);

  document.getElementById('openPasswordResetBtn')?.addEventListener('click', () => {
    resetPasswordResetFlow();
    if (elements.loginForm) elements.loginForm.hidden = true;
    resetForm.hidden = false;
    if (elements.authModalTitle) elements.authModalTitle.textContent = 'FIND PASSWORD';
    if (elements.authModalDesc) elements.authModalDesc.textContent = '가입된 이메일로 인증번호를 받아 비밀번호를 재설정합니다.';
  });

  document.getElementById('backToLoginFromResetBtn')?.addEventListener('click', () => {
    resetForm.hidden = true;
    if (elements.loginForm) elements.loginForm.hidden = false;
    if (elements.authModalTitle) elements.authModalTitle.textContent = 'LOGIN';
    if (elements.authModalDesc) elements.authModalDesc.textContent = '셀레리아팜 계정으로 로그인하세요.';
  });

  document.getElementById('resetCodeInput')?.addEventListener('input', (e) => {
    e.target.value = e.target.value.replace(/[^0-9]/g, '');
  });

  document.getElementById('sendResetCodeBtn')?.addEventListener('click', handleSendPasswordResetCode);
  document.getElementById('verifyResetCodeBtn')?.addEventListener('click', handleVerifyPasswordResetCode);
  resetForm.addEventListener('submit', handleResetPasswordSubmit);
}

function resetPasswordResetFlow() {
  resetEmailVerified = false;
  resetVerifiedEmail = '';
  const form = document.getElementById('passwordResetForm');
  if (form) form.reset();

  const emailInp = document.getElementById('resetEmailInput');
  const sendBtn = document.getElementById('sendResetCodeBtn');
  const codeRow = document.getElementById('resetCodeVerifyRow');
  const codeInp = document.getElementById('resetCodeInput');
  const verifyBtn = document.getElementById('verifyResetCodeBtn');
  const pwRow = document.getElementById('resetNewPwRow');
  const msgEl = document.getElementById('passwordResetMessage');

  if (emailInp) emailInp.readOnly = false;
  if (sendBtn) {
    sendBtn.disabled = false;
    sendBtn.textContent = '인증번호 발송';
  }
  if (codeRow) codeRow.style.display = 'none';
  if (codeInp) codeInp.readOnly = false;
  if (verifyBtn) {
    verifyBtn.disabled = false;
    verifyBtn.textContent = '번호 확인';
  }
  if (pwRow) pwRow.style.display = 'none';
  if (msgEl) msgEl.textContent = '';
}

async function handleSendPasswordResetCode() {
  const emailInp = document.getElementById('resetEmailInput');
  const sendBtn = document.getElementById('sendResetCodeBtn');
  const codeRow = document.getElementById('resetCodeVerifyRow');
  const msgEl = document.getElementById('passwordResetMessage');
  const email = emailInp?.value.trim() || '';

  if (!email || !email.includes('@')) {
    if (msgEl) msgEl.textContent = '회원가입 시 사용한 이메일 주소를 입력해 주세요.';
    return;
  }

  if (sendBtn) {
    sendBtn.disabled = true;
    sendBtn.textContent = '발송 중...';
  }

  try {
    const res = await apiRequest('/password-reset/send-code', {
      method: 'POST',
      body: JSON.stringify({ email })
    });
    if (msgEl) msgEl.textContent = res.message || '가입된 메일 주소로 인증번호를 발송했습니다.';
    if (codeRow) codeRow.style.display = 'flex';
    if (sendBtn) {
      sendBtn.disabled = false;
      sendBtn.textContent = '재발송';
    }
  } catch (err) {
    if (msgEl) msgEl.textContent = err.message;
    if (sendBtn) {
      sendBtn.disabled = false;
      sendBtn.textContent = '인증번호 발송';
    }
  }
}

async function handleVerifyPasswordResetCode() {
  const emailInp = document.getElementById('resetEmailInput');
  const codeInp = document.getElementById('resetCodeInput');
  const verifyBtn = document.getElementById('verifyResetCodeBtn');
  const pwRow = document.getElementById('resetNewPwRow');
  const msgEl = document.getElementById('passwordResetMessage');

  const email = emailInp?.value.trim() || '';
  const code = codeInp?.value.trim() || '';

  if (!/^\d{6}$/.test(code)) {
    if (msgEl) msgEl.textContent = '6자리 인증번호를 입력해 주세요.';
    return;
  }

  if (verifyBtn) {
    verifyBtn.disabled = true;
    verifyBtn.textContent = '확인 중...';
  }

  try {
    const res = await apiRequest('/password-reset/verify-code', {
      method: 'POST',
      body: JSON.stringify({ email, code })
    });
    resetEmailVerified = true;
    resetVerifiedEmail = email;
    if (emailInp) emailInp.readOnly = true;
    if (codeInp) codeInp.readOnly = true;
    if (verifyBtn) verifyBtn.textContent = '확인됨';
    if (pwRow) pwRow.style.display = 'flex';
    if (msgEl) msgEl.textContent = res.message || '인증이 완료되었습니다. 새 비밀번호를 입력해 주세요.';
  } catch (err) {
    if (msgEl) msgEl.textContent = err.message;
    if (verifyBtn) {
      verifyBtn.disabled = false;
      verifyBtn.textContent = '번호 확인';
    }
  }
}

async function handleResetPasswordSubmit(e) {
  e.preventDefault();
  const msgEl = document.getElementById('passwordResetMessage');
  const newPassword = document.getElementById('resetNewPasswordInput')?.value || '';
  const passwordConfirm = document.getElementById('resetNewPasswordConfirmInput')?.value || '';

  if (!resetEmailVerified || !resetVerifiedEmail) {
    if (msgEl) msgEl.textContent = '이메일 인증번호 확인을 먼저 완료해 주세요.';
    return;
  }

  if (newPassword.length < 8) {
    if (msgEl) msgEl.textContent = '새 비밀번호는 8자 이상 입력해 주세요.';
    return;
  }

  if (newPassword !== passwordConfirm) {
    if (msgEl) msgEl.textContent = '새 비밀번호 확인이 일치하지 않습니다.';
    return;
  }

  try {
    const res = await apiRequest('/password-reset/reset', {
      method: 'POST',
      body: JSON.stringify({
        email: resetVerifiedEmail,
        newPassword,
        passwordConfirm
      })
    });

    const resetForm = document.getElementById('passwordResetForm');
    if (resetForm) resetForm.hidden = true;
    if (elements.loginForm) elements.loginForm.hidden = false;
    if (elements.authModalTitle) elements.authModalTitle.textContent = 'LOGIN';
    if (elements.authModalDesc) elements.authModalDesc.textContent = '셀레리아팜 계정으로 로그인하세요.';
    setMessage(elements.loginMessage, res.message || '비밀번호가 변경되었습니다. 다시 로그인해 주세요.', 'success');
  } catch (err) {
    if (msgEl) msgEl.textContent = err.message;
  }
}

/* =========================
  03. 홈 히어로 & 서버 소개 직접 수정 연동
========================= */
function ensureServerInfoModal() {
  if (document.getElementById('serverInfoModalOverlay')) return;

  const overlay = document.createElement('div');
  overlay.id = 'serverInfoModalOverlay';
  overlay.className = 'modal-overlay';
  overlay.style.cssText =
    'position:fixed;inset:0;background:rgba(0,0,0,0.65);display:none;align-items:center;justify-content:center;z-index:9999;padding:18px;';

  overlay.innerHTML = `
    <div class="modal-card" style="width:100%;max-width:420px;background:var(--card-bg, #1f1b18);color:var(--text-main, #fff);border:1px solid var(--card-border, rgba(255,255,255,0.15));border-radius:16px;padding:24px;box-shadow:0 24px 60px rgba(0,0,0,0.5);">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
        <div>
          <div style="font-size:0.75rem;color:var(--accent, #d97736);font-weight:700;">SERVER ACCESS</div>
          <h3 style="margin:2px 0 0;font-size:1.2rem;">SELERIA 서버 접속 정보</h3>
        </div>
        <button type="button" id="closeServerInfoModalBtn" aria-label="닫기" style="background:transparent;border:0;color:inherit;font-size:1.5rem;line-height:1;cursor:pointer;">×</button>
      </div>

      <div style="display:flex;flex-direction:column;gap:10px;">
        <div style="padding:12px 14px;border-radius:10px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.08);display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <div>
            <div style="font-size:0.75rem;color:var(--text-muted, #b8aea6);">서버 주소</div>
            <div id="serverModalAddressValue" style="font-size:1rem;font-weight:700;margin-top:2px;word-break:break-all;">-</div>
          </div>
          <button type="button" id="copyServerAddressBtn" style="padding:6px 10px;border-radius:8px;border:1px solid var(--card-border, rgba(255,255,255,0.2));background:transparent;color:inherit;font-size:0.78rem;cursor:pointer;white-space:nowrap;">복사</button>
        </div>

        <div style="padding:12px 14px;border-radius:10px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.08);display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <div>
            <div style="font-size:0.75rem;color:var(--text-muted, #b8aea6);">서버 포트</div>
            <div id="serverModalPortValue" style="font-size:1rem;font-weight:700;margin-top:2px;">-</div>
          </div>
          <button type="button" id="copyServerPortBtn" style="padding:6px 10px;border-radius:8px;border:1px solid var(--card-border, rgba(255,255,255,0.2));background:transparent;color:inherit;font-size:0.78rem;cursor:pointer;white-space:nowrap;">복사</button>
        </div>
      </div>

      <button type="button" id="confirmCloseServerInfoBtn" class="submit-button" style="width:100%;margin-top:16px;">닫기</button>
    </div>
  `;

  document.body.appendChild(overlay);

  const closeModal = () => {
    overlay.style.display = 'none';
  };

  document.getElementById('closeServerInfoModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('confirmCloseServerInfoBtn')?.addEventListener('click', closeModal);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeModal();
  });

  document.getElementById('copyServerAddressBtn')?.addEventListener('click', async () => {
    const addr = cachedSiteContent.serverAddress || '';
    if (!addr) return;
    await navigator.clipboard?.writeText(addr).catch(() => {});
    alert('서버 주소가 복사되었습니다.');
  });

  document.getElementById('copyServerPortBtn')?.addEventListener('click', async () => {
    const port = cachedSiteContent.serverPort || '';
    if (!port) return;
    await navigator.clipboard?.writeText(port).catch(() => {});
    alert('서버 포트가 복사되었습니다.');
  });
}

function openServerInfoModal() {
  ensureServerInfoModal();
  const addrEl = document.getElementById('serverModalAddressValue');
  const portEl = document.getElementById('serverModalPortValue');
  if (addrEl) addrEl.textContent = cachedSiteContent.serverAddress || '-';
  if (portEl) portEl.textContent = cachedSiteContent.serverPort || '-';

  const overlay = document.getElementById('serverInfoModalOverlay');
  if (overlay) overlay.style.display = 'flex';
}

function initHeroStartModalAndButton() {
  ensureServerInfoModal();
  const heroTitleEl = document.getElementById('homeHeroTitle');
  if (heroTitleEl && (!cachedSiteContent.heroTitle || cachedSiteContent.heroTitle === '셀레리아')) {
    cachedSiteContent.heroTitle = 'SELERIA';
    heroTitleEl.textContent = 'SELERIA';
  }

  const startBtn = document.getElementById('heroStartBtn');
  if (startBtn) {
    startBtn.textContent = 'START';
    startBtn.removeAttribute('href');
    startBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openServerInfoModal();
    }, true);
  }
}

/* =========================
  03. 홈 히어로 & 서버 소개 직접 수정 연동
========================= */
function bindSiteContentEditor() {
  document.getElementById('editSiteContentBtn')?.addEventListener('click', () => {
    if (!isMasterUser()) return;
    isEditingSiteContent = !isEditingSiteContent;
    const panel = document.getElementById('siteContentEditorPanel');
    if (panel) panel.hidden = !isEditingSiteContent;

    if (isEditingSiteContent) {
      const hE = document.getElementById('editHeroEyebrowInput');
      const hT = document.getElementById('editHeroTitleInput');
      const hS = document.getElementById('editHeroSubtitleInput');
      const hD = document.getElementById('editHeroDescriptionInput');
      const iT = document.getElementById('editServerIntroTitleInput');
      const iL = document.getElementById('editServerIntroLeadInput');
      const iB = document.getElementById('editServerIntroBodyInput');
      const sA = document.getElementById('editServerAddressInput');
      const sP = document.getElementById('editServerPortInput');

      if (hE) hE.value = cachedSiteContent.heroEyebrow;
      if (hT) hT.value = cachedSiteContent.heroTitle || 'SELERIA';
      if (hS) hS.value = cachedSiteContent.heroSubtitle;
      if (hD) hD.value = cachedSiteContent.heroDescription;
      if (iT) iT.value = cachedSiteContent.serverIntroTitle;
      if (iL) iL.value = cachedSiteContent.serverIntroLead;
      if (iB) iB.value = cachedSiteContent.serverIntroBody;
      if (sA) sA.value = cachedSiteContent.serverAddress || '';
      if (sP) sP.value = cachedSiteContent.serverPort || '';
    }
  });

  document.getElementById('cancelSiteContentBtn')?.addEventListener('click', () => {
    isEditingSiteContent = false;
    const panel = document.getElementById('siteContentEditorPanel');
    if (panel) panel.hidden = true;
  });

  document.getElementById('saveSiteContentBtn')?.addEventListener('click', handleSaveSiteContent);
}

async function loadSiteContent() {
  try {
    const res = await apiRequest('/site-content', { method: 'GET' });
    if (res.content) {
      cachedSiteContent = {
        heroEyebrow: res.content.heroEyebrow || cachedSiteContent.heroEyebrow,
        heroTitle: res.content.heroTitle || 'SELERIA',
        heroSubtitle: res.content.heroSubtitle || cachedSiteContent.heroSubtitle,
        heroDescription: res.content.heroDescription || cachedSiteContent.heroDescription,
        serverIntroTitle: res.content.serverIntroTitle || cachedSiteContent.serverIntroTitle,
        serverIntroLead: res.content.serverIntroLead || cachedSiteContent.serverIntroLead,
        serverIntroBody: res.content.serverIntroBody || cachedSiteContent.serverIntroBody,
        serverAddress: res.content.serverAddress || cachedSiteContent.serverAddress,
        serverPort: res.content.serverPort || cachedSiteContent.serverPort
      };
    }
  } catch {}
  renderSiteContentDisplay();
}

function renderSiteContentDisplay() {
  const hE = document.getElementById('homeHeroEyebrow');
  const hT = document.getElementById('homeHeroTitle');
  const hS = document.getElementById('homeHeroSubtitle');
  const hD = document.getElementById('homeHeroDescription');
  const iT = document.getElementById('homeServerIntroTitle');
  const iL = document.getElementById('homeServerIntroLead');
  const iB = document.getElementById('homeServerIntroBody');
  const editBtn = document.getElementById('editSiteContentBtn');

  if (hE) hE.textContent = cachedSiteContent.heroEyebrow;
  if (hT) hT.textContent = cachedSiteContent.heroTitle || 'SELERIA';
  if (hS) hS.textContent = cachedSiteContent.heroSubtitle;
  if (hD) hD.innerHTML = escapeHtml(cachedSiteContent.heroDescription).replace(/\n/g, '<br />');
  if (iT) iT.textContent = cachedSiteContent.serverIntroTitle;
  if (iL) iL.textContent = cachedSiteContent.serverIntroLead;
  if (iB) iB.textContent = cachedSiteContent.serverIntroBody;

  if (editBtn) {
    editBtn.hidden = !isMasterUser();
  }
  if (!isMasterUser()) {
    isEditingSiteContent = false;
    const panel = document.getElementById('siteContentEditorPanel');
    if (panel) panel.hidden = true;
  }
}

async function handleSaveSiteContent() {
  if (!isMasterUser()) return;
  const heroEyebrow = document.getElementById('editHeroEyebrowInput')?.value.trim() || '';
  const heroTitle = document.getElementById('editHeroTitleInput')?.value.trim() || 'SELERIA';
  const heroSubtitle = document.getElementById('editHeroSubtitleInput')?.value.trim() || '';
  const heroDescription = document.getElementById('editHeroDescriptionInput')?.value.trim() || '';
  const serverIntroTitle = document.getElementById('editServerIntroTitleInput')?.value.trim() || '';
  const serverIntroLead = document.getElementById('editServerIntroLeadInput')?.value.trim() || '';
  const serverIntroBody = document.getElementById('editServerIntroBodyInput')?.value.trim() || '';
  const serverAddress = document.getElementById('editServerAddressInput')?.value.trim() || '';
  const serverPort = document.getElementById('editServerPortInput')?.value.trim() || '';

  try {
    const res = await apiRequest('/site-content', {
      method: 'PUT',
      body: JSON.stringify({
        heroEyebrow,
        heroTitle,
        heroSubtitle,
        heroDescription,
        serverIntroTitle,
        serverIntroLead,
        serverIntroBody,
        serverAddress,
        serverPort
      })
    });
    if (res.content) {
      cachedSiteContent = {
        heroEyebrow: res.content.heroEyebrow || heroEyebrow,
        heroTitle: res.content.heroTitle || heroTitle,
        heroSubtitle: res.content.heroSubtitle || heroSubtitle,
        heroDescription: res.content.heroDescription || heroDescription,
        serverIntroTitle: res.content.serverIntroTitle || serverIntroTitle,
        serverIntroLead: res.content.serverIntroLead || serverIntroLead,
        serverIntroBody: res.content.serverIntroBody || serverIntroBody,
        serverAddress: res.content.serverAddress || serverAddress,
        serverPort: res.content.serverPort || serverPort
      };
    }
    isEditingSiteContent = false;
    const panel = document.getElementById('siteContentEditorPanel');
    if (panel) panel.hidden = true;
    renderSiteContentDisplay();
    alert(res.message || '홈 및 서버 소개가 저장되었습니다.');
  } catch (err) {
    alert(err.message);
  }
}

/* =========================
  04. 알림 전체 삭제 버튼 추가
========================= */
function ensureNotificationClearAllUI() {
  if (!elements.markAllReadBtn || document.getElementById('clearAllNotificationsBtn')) return;
  const clearAllBtn = document.createElement('button');
  clearAllBtn.type = 'button';
  clearAllBtn.id = 'clearAllNotificationsBtn';
  clearAllBtn.textContent = '전체삭제';
  clearAllBtn.style.cssText = 'margin-left:6px;padding:3px 8px;border-radius:6px;border:1px solid var(--danger);background:transparent;color:var(--danger);font-size:0.72rem;cursor:pointer;';
  clearAllBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (!window.currentUser) return;
    if (!confirm('모든 알림을 삭제하시겠습니까?')) return;
    try {
      await apiRequest('/notifications?all=1', {
        method: 'DELETE',
        body: JSON.stringify({ all: true })
      });
      await fetchNotifications();
    } catch (err) {
      alert(err.message);
    }
  });
  elements.markAllReadBtn.parentElement?.appendChild(clearAllBtn);
}

function bindEvents() {
  elements.themeToggle?.addEventListener('click', () => {
    const current = document.body.getAttribute('data-theme');
    applyTheme(current === 'dark' ? 'light' : 'dark');
  });

  elements.menuToggle?.addEventListener('click', (e) => {
    e.stopPropagation();
    const nextState = !elements.mainNav?.classList.contains('active');
    setMobileNavOpen(nextState);
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.notification-wrapper')) {
      closeNotificationDropdown();
    }
    if (!e.target.closest('#mainNav') && !e.target.closest('#menuToggle')) {
      setMobileNavOpen(false);
    }
  });

  elements.openInquiryDrawerBtn?.addEventListener('click', openInquiryDrawer);
  elements.closeInquiryDrawerBtn?.addEventListener('click', closeInquiryDrawer);
  elements.inquiryDrawerBackdrop?.addEventListener('click', closeInquiryDrawer);

  elements.inquiryTypeTabs?.forEach((tab) => {
    tab.addEventListener('click', () => {
      elements.inquiryTypeTabs.forEach((btn) => btn.classList.remove('active'));
      tab.classList.add('active');
      currentDrawerType = tab.dataset.type || 'ALL';
      renderDrawerInquiries();
    });
  });

  elements.contentCards?.forEach((card) => {
    card.addEventListener('click', () => openContentDetailModal(card.dataset.contentKey));
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openContentDetailModal(card.dataset.contentKey);
      }
    });
  });

  elements.closeContentDetailBtn?.addEventListener('click', closeContentDetailModal);
  elements.contentDetailModalOverlay?.addEventListener('click', (e) => {
    if (e.target === elements.contentDetailModalOverlay) closeContentDetailModal();
  });

  elements.notificationBellBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!elements.notificationDropdown) return;
    const isHidden = elements.notificationDropdown.hidden;
    elements.notificationDropdown.hidden = !isHidden;
    elements.notificationBellBtn.setAttribute('aria-expanded', String(isHidden));
    if (isHidden) {
      fetchNotifications();
    }
  });

  elements.markAllReadBtn?.addEventListener('click', handleMarkAllNotificationsRead);
  elements.enablePushBtn?.addEventListener('click', handleEnableBrowserPush);

  elements.openAuthBtn?.addEventListener('click', () => openAuthModal('login'));
  elements.closeAuthModalBtn?.addEventListener('click', closeAuthModal);
  elements.authModalOverlay?.addEventListener('click', (e) => {
    if (e.target === elements.authModalOverlay) closeAuthModal();
  });

  elements.authTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      switchAuthTab(tab.dataset.tab);
    });
  });

  elements.sendCodeBtn?.addEventListener('click', handleSendVerificationCode);
  elements.verifyCodeBtn?.addEventListener('click', handleVerifyEmailCode);
  elements.verifyCodeInput?.addEventListener('input', (e) => {
    e.target.value = e.target.value.replace(/[^0-9]/g, '');
  });

  elements.loginForm?.addEventListener('submit', handleLogin);
  elements.registerForm?.addEventListener('submit', handleRegister);

  elements.openProfileBtn?.addEventListener('click', openProfileSidebar);
  elements.closeProfileBtn?.addEventListener('click', closeProfileSidebar);
  elements.profileBackdrop?.addEventListener('click', closeProfileSidebar);

  elements.toggleNicknameEditBtn?.addEventListener('click', () => {
    if (!elements.nicknameEditBox || !elements.newNicknameInput) return;
    const isHidden = elements.nicknameEditBox.hidden;
    elements.nicknameEditBox.hidden = !isHidden;
    if (!isHidden) return;
    elements.newNicknameInput.value = window.currentUser?.nickname || '';
    elements.newNicknameInput.focus();
  });

  elements.saveNicknameBtn?.addEventListener('click', handleNicknameUpdate);
  elements.logoutBtn?.addEventListener('click', handleLogout);

  elements.openMemberModalBtn?.addEventListener('click', openMemberModal);
  elements.closeMemberModalBtn?.addEventListener('click', closeMemberModal);
  elements.memberModalOverlay?.addEventListener('click', (e) => {
    if (e.target === elements.memberModalOverlay) closeMemberModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      setMobileNavOpen(false);
      closeAuthModal();
      closeProfileSidebar();
      closeMemberModal();
      closeInquiryDrawer();
      closeContentDetailModal();
      closeNotificationDropdown();
    }
  });
}

function closeNotificationDropdown() {
  if (!elements.notificationDropdown) return;
  elements.notificationDropdown.hidden = true;
  elements.notificationBellBtn?.setAttribute('aria-expanded', 'false');
}

function openContentDetailModal(contentKey) {
  const detail = CONTENT_DETAILS[contentKey];
  if (!detail || !elements.contentDetailModalOverlay || !elements.contentDetailBody) return;

  if (elements.contentDetailCode) elements.contentDetailCode.textContent = detail.code;
  if (elements.contentDetailTitle) elements.contentDetailTitle.textContent = detail.title;
  if (elements.contentDetailSubtitle) elements.contentDetailSubtitle.textContent = detail.subtitle;

  const bulletsHtml = detail.points.map((pt) => `<li>${escapeHtml(pt)}</li>`).join('');
  elements.contentDetailBody.innerHTML = `
    <p class="content-detail-summary">${escapeHtml(detail.summary)}</p>
    <ul class="content-detail-list">${bulletsHtml}</ul>
    <button type="button" id="detailCloseCtaBtn" class="submit-button" style="width:100%;">닫기</button>
  `;

  document.getElementById('detailCloseCtaBtn')?.addEventListener('click', closeContentDetailModal);

  elements.contentDetailModalOverlay.classList.add('active');
}

function closeContentDetailModal() {
  elements.contentDetailModalOverlay?.classList.remove('active');
}

function openInquiryDrawer() {
  closeProfileSidebar();
  setMobileNavOpen(false);
  document.body.classList.add('inquiry-drawer-open');
  elements.inquiryDrawer?.setAttribute('aria-hidden', 'false');

  if (!window.currentUser) {
    if (elements.inquiryDrawerList) {
      elements.inquiryDrawerList.innerHTML = `
        <div class="empty-state">
          문의목록을 확인하려면 먼저 로그인해 주세요.<br />
          <button type="button" class="drawer-inline-login-btn" id="drawerLoginPromptBtn">로그인하기</button>
        </div>
      `;
      document.getElementById('drawerLoginPromptBtn')?.addEventListener('click', () => {
        closeInquiryDrawer();
        openAuthModal('login');
      });
    }
    return;
  }

  loadDrawerInquiries();
}

function closeInquiryDrawer() {
  document.body.classList.remove('inquiry-drawer-open');
  elements.inquiryDrawer?.setAttribute('aria-hidden', 'true');
}

async function loadDrawerInquiries() {
  if (!window.currentUser || !elements.inquiryDrawerList) return;
  elements.inquiryDrawerList.innerHTML = '<div class="empty-state">문의 목록을 불러오는 중...</div>';

  try {
    const data = await apiRequest('/inquiries', { method: 'GET' });
    cachedInquiries = Array.isArray(data.inquiries) ? data.inquiries : [];
    updateDrawerBadgeCount();
    renderDrawerInquiries();
  } catch (err) {
    elements.inquiryDrawerList.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
  }
}

function updateDrawerBadgeCount() {
  if (!elements.inquiryDrawerCountBadge) return;
  const count = cachedInquiries.length;
  elements.inquiryDrawerCountBadge.hidden = count === 0;
  elements.inquiryDrawerCountBadge.textContent = count > 99 ? '99+' : String(count);
}

function formatHandlerSuffix(item) {
  if (item.primaryHandlerName) {
    return ` &lt; 담당자 : ${escapeHtml(item.primaryHandlerName)} &gt;`;
  }
  return '';
}

function renderDrawerInquiries() {
  if (!elements.inquiryDrawerList) return;

  const filtered = cachedInquiries.filter((item) => {
    if (currentDrawerType === 'ALL') return true;
    return item.inquiryType === currentDrawerType;
  });

  if (filtered.length === 0) {
    const label = INQUIRY_TYPE_LABELS[currentDrawerType] || '선택한 유형';
    elements.inquiryDrawerList.innerHTML = `<div class="empty-state">표시할 ${escapeHtml(label)} 문의가 없습니다.</div>`;
    return;
  }

  elements.inquiryDrawerList.innerHTML = filtered
    .map((item) => {
      const titleText = `[${escapeHtml(item.inquiryTypeLabel || INQUIRY_TYPE_LABELS[item.inquiryType] || item.inquiryType)}] - ${escapeHtml(item.authorGamertag)}님의 문의입니다.`;
      const handlerSuffix = formatHandlerSuffix(item);
      const statusLabel = INQUIRY_STATUS_LABELS[item.status] || item.status;

      return `
        <div role="button" tabindex="0" data-open-chat-id="${escapeHtml(item.id)}" class="drawer-inquiry-card" style="cursor:pointer;">
          <div class="drawer-inquiry-meta">
            <span class="drawer-type-tag">${escapeHtml(item.inquiryTypeLabel || item.inquiryType)}</span>
            <span class="drawer-status-tag">${escapeHtml(statusLabel)}</span>
          </div>
          <div class="drawer-inquiry-title">${titleText}${handlerSuffix}</div>
          <small class="drawer-inquiry-date">${formatDate(item.createdAt)}</small>
        </div>
      `;
    })
    .join('');

  elements.inquiryDrawerList.querySelectorAll('[data-open-chat-id]').forEach((card) => {
    card.addEventListener('click', () => {
      const id = card.dataset.openChatId;
      if (id && typeof window.openFloatingChatPopup === 'function') {
        window.openFloatingChatPopup(id);
      }
    });
  });
}

function startNotificationPolling() {
  stopNotificationPolling();
  if (!window.currentUser) return;
  fetchNotifications();
  notificationTimer = setInterval(fetchNotifications, NOTIFICATION_POLL_INTERVAL_MS);
}

function stopNotificationPolling() {
  if (notificationTimer) {
    clearInterval(notificationTimer);
    notificationTimer = null;
  }
}

async function fetchNotifications() {
  if (!window.currentUser) return;
  try {
    const data = await apiRequest('/notifications', { method: 'GET' });
    const unreadCount = Number(data.unreadCount || 0);
    const items = Array.isArray(data.notifications) ? data.notifications : [];

    if (elements.notificationBadge) {
      elements.notificationBadge.hidden = unreadCount === 0;
      elements.notificationBadge.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
    }

    if (!elements.notificationList) return;
    if (items.length === 0) {
      elements.notificationList.innerHTML = '<div class="notification-empty">새로운 알림이 없습니다.</div>';
      return;
    }

    elements.notificationList.innerHTML = items
      .map((n) => `
        <div class="notification-item ${n.isRead ? 'is-read' : 'is-unread'}" data-id="${escapeHtml(n.id)}" data-inquiry-id="${escapeHtml(n.inquiryId || '')}" data-category="${escapeHtml(n.category || '')}" style="position:relative;padding-right:28px;">
          <button type="button" class="delete-single-notif-btn" data-delete-notif-id="${escapeHtml(n.id)}" title="알림 삭제" style="position:absolute;top:8px;right:8px;border:0;background:transparent;color:var(--text-muted);font-size:0.9rem;cursor:pointer;">×</button>
          <strong>${escapeHtml(n.title)}</strong>
          <p>${escapeHtml(n.body)}</p>
          <small>${formatDate(n.createdAt)}</small>
        </div>
      `)
      .join('');

    elements.notificationList.querySelectorAll('.delete-single-notif-btn').forEach((delBtn) => {
      delBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const targetId = delBtn.dataset.deleteNotifId;
        if (!targetId) return;
        try {
          await apiRequest(`/notifications/${encodeURIComponent(targetId)}`, {
            method: 'DELETE'
          });
          await fetchNotifications();
        } catch (err) {
          alert(err.message);
        }
      });
    });

    elements.notificationList.querySelectorAll('.notification-item').forEach((el) => {
      el.addEventListener('click', async () => {
        const notifId = el.dataset.id;
        const inquiryId = el.dataset.inquiryId;
        const category = el.dataset.category;
        closeNotificationDropdown();
        try {
          await apiRequest('/notifications/read', {
            method: 'POST',
            body: JSON.stringify({ id: notifId })
          });
          await fetchNotifications();
        } catch {}
        if (inquiryId && typeof window.openFloatingChatPopup === 'function') {
          window.openFloatingChatPopup(inquiryId);
        } else if (category === 'NEW_NOTICE' && typeof window.switchSpaView === 'function') {
          window.switchSpaView('notices', true);
        } else if (category === 'NEW_EVENT' && typeof window.switchSpaView === 'function') {
          window.switchSpaView('events', true);
        } else if (category === 'ROLE_CHANGE' || category === 'GAMERTAG_CHANGE') {
          openProfileSidebar();
        } else if (typeof window.switchSpaView === 'function') {
          window.switchSpaView('support', true);
        }
      });
    });
  } catch {}
}

async function handleMarkAllNotificationsRead() {
  if (!window.currentUser) return;
  try {
    await apiRequest('/notifications/read', {
      method: 'POST',
      body: JSON.stringify({ all: true })
    });
    await fetchNotifications();
  } catch (err) {
    alert(err.message);
  }
}

async function handleEnableBrowserPush() {
  if (!window.currentUser) return;
  if (!('Notification' in window)) {
    alert('이 브라우저는 알림 기능을 지원하지 않습니다.');
    return;
  }

  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      alert('브라우저 알림 권한이 허용되지 않았습니다.');
      return;
    }

    const endpoint = `browser-push://${window.currentUser.id}/${Date.now()}`;
    await apiRequest('/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({
        subscription: { endpoint, permission, userAgent: navigator.userAgent }
      })
    });

    alert('브라우저 알림 설정이 저장되었습니다.');
  } catch (err) {
    alert(err.message || '브라우저 푸시 설정 중 오류가 발생했습니다.');
  }
}

function openAuthModal(defaultTab = 'login') {
  setMobileNavOpen(false);
  resetRegisterVerification();
  resetPasswordResetFlow();
  const resetForm = document.getElementById('passwordResetForm');
  if (resetForm) resetForm.hidden = true;
  switchAuthTab(defaultTab);
  elements.authModalOverlay?.classList.add('active');
}

function closeAuthModal() {
  elements.authModalOverlay?.classList.remove('active');
  setMessage(elements.loginMessage, '');
  setMessage(elements.registerMessage, '');
}

function switchAuthTab(tabName) {
  elements.authTabs.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });

  const isLogin = tabName === 'login';
  const resetForm = document.getElementById('passwordResetForm');
  if (resetForm) resetForm.hidden = true;
  if (elements.loginForm) elements.loginForm.hidden = !isLogin;
  if (elements.registerForm) elements.registerForm.hidden = isLogin;

  if (elements.authModalTitle) elements.authModalTitle.textContent = isLogin ? 'LOGIN' : 'REGISTER';
  if (elements.authModalDesc) {
    elements.authModalDesc.textContent = isLogin
      ? '셀레리아팜 계정으로 로그인하세요.'
      : '이메일 인증 후 새로운 계정을 생성하세요.';
  }

  setMessage(elements.loginMessage, '');
  setMessage(elements.registerMessage, '');
}

function resetRegisterVerification() {
  isEmailVerified = false;
  if (!elements.registerForm) return;

  elements.registerForm.reset();
  if (elements.regEmail) elements.regEmail.readOnly = false;
  if (elements.sendCodeBtn) {
    elements.sendCodeBtn.disabled = false;
    elements.sendCodeBtn.textContent = '인증받기';
  }
  if (elements.verifyCodeBox) elements.verifyCodeBox.style.display = 'none';
  if (elements.verifyCodeInput) elements.verifyCodeInput.readOnly = false;
  if (elements.verifyCodeBtn) {
    elements.verifyCodeBtn.disabled = false;
    elements.verifyCodeBtn.textContent = '인증완료';
  }

  setMessage(elements.emailVerifyMessage, '');

  if (elements.regUsername) elements.regUsername.disabled = true;
  if (elements.regNickname) elements.regNickname.disabled = true;
  if (elements.regPassword) elements.regPassword.disabled = true;
  if (elements.regPasswordConfirm) elements.regPasswordConfirm.disabled = true;
  if (elements.registerSubmitBtn) {
    elements.registerSubmitBtn.disabled = true;
    elements.registerSubmitBtn.textContent = '이메일 인증 후 가입 가능';
  }
}

async function handleSendVerificationCode() {
  const email = elements.regEmail?.value.trim() || '';
  if (!email || !email.includes('@')) {
    setMessage(elements.emailVerifyMessage, '올바른 이메일 주소를 입력해 주세요.');
    elements.regEmail?.focus();
    return;
  }

  if (elements.sendCodeBtn) {
    elements.sendCodeBtn.disabled = true;
    elements.sendCodeBtn.textContent = '발송 중...';
  }
  setMessage(elements.emailVerifyMessage, '');

  try {
    const data = await apiRequest('/send-code', {
      method: 'POST',
      body: JSON.stringify({ email })
    });

    setMessage(elements.emailVerifyMessage, data.message || '인증번호를 보냈습니다.', 'success');
    if (elements.verifyCodeBox) elements.verifyCodeBox.style.display = 'flex';
    if (elements.verifyCodeInput) {
      elements.verifyCodeInput.value = '';
      elements.verifyCodeInput.focus();
    }
    if (elements.sendCodeBtn) {
      elements.sendCodeBtn.textContent = '재발송';
      elements.sendCodeBtn.disabled = false;
    }
  } catch (err) {
    setMessage(elements.emailVerifyMessage, err.message);
    if (elements.sendCodeBtn) {
      elements.sendCodeBtn.textContent = '인증받기';
      elements.sendCodeBtn.disabled = false;
    }
  }
}

async function handleVerifyEmailCode() {
  const email = elements.regEmail?.value.trim() || '';
  const code = elements.verifyCodeInput?.value.trim() || '';

  if (!/^\d{6}$/.test(code)) {
    setMessage(elements.emailVerifyMessage, '인증번호 6자리 숫자를 입력해 주세요.');
    elements.verifyCodeInput?.focus();
    return;
  }

  if (elements.verifyCodeBtn) {
    elements.verifyCodeBtn.disabled = true;
    elements.verifyCodeBtn.textContent = '확인 중...';
  }

  try {
    const data = await apiRequest('/verify-code', {
      method: 'POST',
      body: JSON.stringify({ email, code })
    });

    isEmailVerified = true;
    setMessage(elements.emailVerifyMessage, data.message || '인증이 완료되었습니다.', 'success');

    if (elements.regEmail) elements.regEmail.readOnly = true;
    if (elements.sendCodeBtn) elements.sendCodeBtn.disabled = true;
    if (elements.verifyCodeInput) elements.verifyCodeInput.readOnly = true;
    if (elements.verifyCodeBtn) elements.verifyCodeBtn.textContent = '완료됨';

    if (elements.regUsername) elements.regUsername.disabled = false;
    if (elements.regNickname) elements.regNickname.disabled = false;
    if (elements.regPassword) elements.regPassword.disabled = false;
    if (elements.regPasswordConfirm) elements.regPasswordConfirm.disabled = false;
    if (elements.registerSubmitBtn) {
      elements.registerSubmitBtn.disabled = false;
      elements.registerSubmitBtn.textContent = 'REGISTER';
    }

    elements.regUsername?.focus();
  } catch (err) {
    setMessage(elements.emailVerifyMessage, err.message);
    if (elements.verifyCodeBtn) {
      elements.verifyCodeBtn.disabled = false;
      elements.verifyCodeBtn.textContent = '인증완료';
    }
  }
}

async function handleLogin(e) {
  e.preventDefault();
  const username = document.getElementById('loginUsername')?.value.trim() || '';
  const password = document.getElementById('loginPassword')?.value || '';

  if (!username || !password) {
    setMessage(elements.loginMessage, '게이머태그(아이디)와 비밀번호를 모두 입력해 주세요.');
    return;
  }

  if (elements.loginSubmitBtn) elements.loginSubmitBtn.disabled = true;
  setMessage(elements.loginMessage, '로그인 확인 중...', 'info');

  try {
    await apiRequest('/login', {
      method: 'POST',
      body: JSON.stringify({ username, password })
    });

    await restoreSession();
    elements.loginForm?.reset();
    closeAuthModal();
  } catch (err) {
    setMessage(elements.loginMessage, err.message);
  } finally {
    if (elements.loginSubmitBtn) elements.loginSubmitBtn.disabled = false;
  }
}

async function handleRegister(e) {
  e.preventDefault();

  if (!isEmailVerified) {
    setMessage(elements.registerMessage, '먼저 이메일 인증을 완료해 주세요.');
    return;
  }

  const email = elements.regEmail?.value.trim() || '';
  const username = elements.regUsername?.value.trim() || '';
  const nickname = elements.regNickname?.value.trim() || '';
  const password = elements.regPassword?.value || '';
  const passwordConfirm = elements.regPasswordConfirm?.value || '';

  if (password !== passwordConfirm) {
    setMessage(elements.registerMessage, '비밀번호가 일치하지 않습니다.');
    return;
  }

  if (password.length < 8) {
    setMessage(elements.registerMessage, '비밀번호는 8자 이상이어야 합니다.');
    return;
  }

  if (elements.registerSubmitBtn) elements.registerSubmitBtn.disabled = true;
  setMessage(elements.registerMessage, '회원가입 처리 중...', 'info');

  try {
    await apiRequest('/register', {
      method: 'POST',
      body: JSON.stringify({ email, username, nickname, password, passwordConfirm })
    });

    resetRegisterVerification();
    switchAuthTab('login');
    const loginUserInput = document.getElementById('loginUsername');
    if (loginUserInput) loginUserInput.value = username;
    setMessage(elements.loginMessage, '회원가입이 완료되었습니다. 로그인해 주세요.', 'success');
  } catch (err) {
    setMessage(elements.registerMessage, err.message);
    if (elements.registerSubmitBtn) elements.registerSubmitBtn.disabled = false;
  }
}

async function restoreSession() {
  try {
    const data = await apiRequest('/me', { method: 'GET' });
    window.currentUser = data.loggedIn ? data.user : null;
  } catch {
    window.currentUser = null;
  }

  updateAuthUI();
  renderSiteContentDisplay();

  if (window.currentUser) {
    startNotificationPolling();
    loadDrawerInquiries();
  } else {
    stopNotificationPolling();
    cachedInquiries = [];
    updateDrawerBadgeCount();
  }
}

async function handleLogout() {
  try {
    await apiRequest('/logout', { method: 'POST' });
  } catch {}
  window.currentUser = null;
  stopNotificationPolling();
  closeNotificationDropdown();
  closeProfileSidebar();
  updateAuthUI();
  renderSiteContentDisplay();
  if (elements.inquiryDrawerList) {
    elements.inquiryDrawerList.innerHTML = '<div class="empty-state">로그인 후 접근 가능한 문의 목록을 확인할 수 있습니다.</div>';
  }
  cachedInquiries = [];
  updateDrawerBadgeCount();
}

window.updateAuthUI = function updateAuthUI() {
  const user = window.currentUser;
  const isLoggedIn = Boolean(user);
  const navGuideMenu = document.getElementById('navGuideMenu');
  const navAdminMenu = document.getElementById('navAdminMenu');

  if (elements.openAuthBtn) elements.openAuthBtn.hidden = isLoggedIn;
  if (elements.openProfileBtn) elements.openProfileBtn.hidden = !isLoggedIn;
  if (elements.notificationWrapper) elements.notificationWrapper.hidden = !isLoggedIn;

  if (!isLoggedIn) {
    if (navGuideMenu) navGuideMenu.hidden = true;
    if (navAdminMenu) navAdminMenu.hidden = true;
    if (elements.adminMenuSection) elements.adminMenuSection.hidden = true;
    if (elements.staffQuickMenuSection) elements.staffQuickMenuSection.hidden = true;
    if (elements.openArchiveLinkBtn) elements.openArchiveLinkBtn.hidden = true;
    if (elements.openStatsLinkBtn) elements.openStatsLinkBtn.hidden = true;
    return;
  }

  const displayNick = user.nickname || user.username;
  const role = String(user.role || 'USER').toUpperCase();
  const isGMOrMaster = role === 'gm' || isMasterUser(user);

  if (navGuideMenu) {
    navGuideMenu.hidden = !(role === 'GUIDE' || role === 'MANAGER' || isGMOrMaster);
  }
  if (navAdminMenu) {
    navAdminMenu.hidden = !isGMOrMaster;
  }

  if (elements.profileNickname) elements.profileNickname.textContent = displayNick;
  if (elements.profileRoleBadge) elements.profileRoleBadge.textContent = user.roleName || role;
  if (elements.profileUsername) elements.profileUsername.textContent = user.username || '-';
  if (elements.profileNicknameText) elements.profileNicknameText.textContent = displayNick;
  if (elements.profileCreatedAt) elements.profileCreatedAt.textContent = formatDate(user.createdAt || user.created_at);

  if (elements.staffQuickMenuSection) elements.staffQuickMenuSection.hidden = !isGMOrMaster;
  if (elements.openArchiveLinkBtn) elements.openArchiveLinkBtn.hidden = !user.canViewArchive;
  if (elements.openStatsLinkBtn) elements.openStatsLinkBtn.hidden = !user.canViewStats;
  if (elements.adminMenuSection) elements.adminMenuSection.hidden = !user.canManageRoles;
};

function openProfileSidebar() {
  if (!window.currentUser) return;
  closeInquiryDrawer();
  setMobileNavOpen(false);
  if (elements.nicknameEditBox) elements.nicknameEditBox.hidden = true;
  document.body.classList.add('profile-panel-open');
  elements.profileSidebar?.setAttribute('aria-hidden', 'false');
}

function closeProfileSidebar() {
  document.body.classList.remove('profile-panel-open');
  elements.profileSidebar?.setAttribute('aria-hidden', 'true');
  if (elements.nicknameEditBox) elements.nicknameEditBox.hidden = true;
}

async function handleNicknameUpdate() {
  const newNickname = elements.newNicknameInput?.value.trim() || '';
  if (!newNickname) {
    alert('변경할 닉네임을 입력해 주세요.');
    return;
  }

  if (elements.saveNicknameBtn) elements.saveNicknameBtn.disabled = true;
  try {
    const data = await apiRequest('/profile/nickname', {
      method: 'POST',
      body: JSON.stringify({ nickname: newNickname })
    });
    if (window.currentUser) {
      window.currentUser.nickname = data.user?.nickname || newNickname;
    }
    window.updateAuthUI();
    if (elements.nicknameEditBox) elements.nicknameEditBox.hidden = true;
    alert('닉네임이 성공적으로 변경되었습니다.');
  } catch (err) {
    alert(err.message);
  } finally {
    if (elements.saveNicknameBtn) elements.saveNicknameBtn.disabled = false;
  }
}

async function openMemberModal() {
  closeProfileSidebar();
  elements.memberModalOverlay?.classList.add('active');
  if (elements.memberListContainer) elements.memberListContainer.innerHTML = '';
  setMessage(elements.memberModalMessage, '회원 목록을 불러오는 중...', 'info');

  try {
    const data = await apiRequest('/admin/members', { method: 'GET' });
    const members = Array.isArray(data.members) ? data.members : [];
    setMessage(elements.memberModalMessage, '');
    renderMemberList(members);
  } catch (err) {
    setMessage(elements.memberModalMessage, err.message);
  }
}

function closeMemberModal() {
  elements.memberModalOverlay?.classList.remove('active');
}

function renderMemberList(users) {
  if (!elements.memberListContainer) return;
  if (!Array.isArray(users) || users.length === 0) {
    elements.memberListContainer.innerHTML = '<div class="empty-state">등록된 회원이 없습니다.</div>';
    return;
  }

  const isMaster = isMasterUser();

  elements.memberListContainer.innerHTML = users
    .map((user) => {
      const currentRole = String(user.role || 'USER').toUpperCase();
      const deleteBtnHtml = (isMaster && !user.isMasterGM)
        ? `<button type="button" class="delete-member-btn" style="border-color:var(--danger);color:var(--danger);">삭제</button>`
        : '';

      const gamertagEditHtml = isMaster
        ? `
          <div class="member-gamertag-area" style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap;">
            <input type="text" class="edit-gamertag-input" value="${escapeHtml(user.username)}" placeholder="새 게이머태그" style="padding:5px 9px;border-radius:6px;border:1px solid var(--card-border);background:var(--input-bg);color:var(--text-main);font-size:0.8rem;max-width:170px;" />
            <button type="button" class="save-gamertag-btn" style="padding:5px 10px;border-radius:6px;border:1px solid var(--accent);background:transparent;color:var(--accent);font-size:0.78rem;cursor:pointer;">게이머태그 저장</button>
          </div>
        `
        : '';

      return `
        <div class="member-card" data-user-id="${escapeHtml(String(user.id))}" data-user-name="${escapeHtml(user.nickname || user.username)}">
          <div class="member-card-info">
            <strong>${escapeHtml(user.nickname || user.username)}</strong>
            <p class="member-gamertag-text">게이머태그: ${escapeHtml(user.username)}</p>
            <small>가입일: ${formatDate(user.createdAt || user.created_at)}</small>
            ${gamertagEditHtml}
          </div>
          <div class="member-role-area">
            <select aria-label="회원 등급 선택" ${user.isMasterGM ? 'disabled' : ''}>
              <option value="USER" ${currentRole === 'USER' ? 'selected' : ''}>USER</option>
              <option value="GUIDE" ${currentRole === 'GUIDE' ? 'selected' : ''}>GUIDE</option>
              <option value="MANAGER" ${currentRole === 'MANAGER' ? 'selected' : ''}>MANAGER</option>
              <option value="GM" ${currentRole === 'gm' ? 'selected' : ''}>GM</option>
            </select>
            <button type="button" class="save-role-btn" ${user.isMasterGM ? 'disabled' : ''}>저장</button>
            ${deleteBtnHtml}
          </div>
        </div>
      `;
    })
    .join('');

  elements.memberListContainer.querySelectorAll('.save-gamertag-btn').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      if (!isMasterUser()) return;
      const card = e.target.closest('.member-card');
      const userId = card?.dataset.userId;
      const tagInput = card?.querySelector('.edit-gamertag-input');
      const newGamertag = tagInput?.value.trim() || '';
      if (!userId || !newGamertag) return;

      btn.disabled = true;
      try {
        const res = await apiRequest('/admin/members/gamertag', {
          method: 'POST',
          body: JSON.stringify({ userId, gamertag: newGamertag })
        });
        const updatedTag = res.user?.username || newGamertag;
        const tagLabel = card?.querySelector('.member-gamertag-text');
        if (tagLabel) tagLabel.textContent = `게이머태그: ${updatedTag}`;
        if (window.currentUser && window.currentUser.id === userId) {
          window.currentUser.username = updatedTag;
          window.updateAuthUI();
        }
        setMessage(elements.memberModalMessage, res.message || '게이머태그가 변경되었습니다.', 'success');
      } catch (err) {
        setMessage(elements.memberModalMessage, err.message);
      } finally {
        btn.disabled = false;
      }
    });
  });

  elements.memberListContainer.querySelectorAll('.save-role-btn').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      const card = e.target.closest('.member-card');
      const userId = card?.dataset.userId;
      const newRole = card?.querySelector('select')?.value;
      if (!userId || !newRole) return;

      btn.disabled = true;
      try {
        await apiRequest('/admin/members/role', {
          method: 'POST',
          body: JSON.stringify({ userId, role: newRole })
        });
        setMessage(elements.memberModalMessage, '회원 권한이 변경되었습니다.', 'success');
      } catch (err) {
        setMessage(elements.memberModalMessage, err.message);
      } finally {
        btn.disabled = false;
      }
    });
  });

  elements.memberListContainer.querySelectorAll('.delete-member-btn').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      const card = e.target.closest('.member-card');
      const userId = card?.dataset.userId;
      const userName = card?.dataset.userName;
      if (!userId) return;

      if (!confirm(`정말로 [${userName}] 회원의 계정을 영구 삭제하시겠습니까?\n삭제 후에는 복구할 수 없습니다.`)) {
        return;
      }

      btn.disabled = true;
      try {
        const res = await apiRequest(`/admin/members/${encodeURIComponent(userId)}`, {
          method: 'DELETE'
        });
        card.remove();
        setMessage(elements.memberModalMessage, res.message || '회원 정보가 삭제되었습니다.', 'success');
      } catch (err) {
        setMessage(elements.memberModalMessage, err.message);
        btn.disabled = false;
      }
    });
  });
}

function setMessage(el, text, type = 'error') {
  if (!el) return;
  el.textContent = text;
  el.dataset.type = type;
}

function formatDate(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/* =========================
   05. FLOATING CHAT POPUP
========================= */
let activeFloatingInquiryId = null;
let floatingChatTimer = null;
let floatingChatAttachUrls = [];

window.openFloatingChatPopup = async function (inquiryId) {
  if (!window.currentUser) {
    openAuthModal('login');
    return;
  }

  closeInquiryDrawer();
  activeFloatingInquiryId = inquiryId;
  floatingChatAttachUrls = [];

  let popup = document.getElementById('floatingChatPopup');
  if (!popup) {
    popup = document.createElement('div');
    popup.id = 'floatingChatPopup';
    popup.className = 'floating-chat-popup';
    document.body.appendChild(popup);
  }

  popup.hidden = false;
  popup.innerHTML = `
    <div class="chat-popup-header">
      <div class="chat-popup-title-wrap">
        <span class="chat-popup-badge">실시간 1:1 상담</span>
        <span class="chat-popup-title">불러오는 중...</span>
      </div>
      <button type="button" class="chat-popup-close" id="fpCloseInitBtn" aria-label="채팅창 닫기">×</button>
    </div>
    <div class="chat-popup-messages"><div class="empty-state">대화 내역을 불러오는 중...</div></div>
  `;
  document.getElementById('fpCloseInitBtn')?.addEventListener('click', window.closeFloatingChatPopup);

  await refreshFloatingChatPopup(true);

  if (floatingChatTimer) clearInterval(floatingChatTimer);
  floatingChatTimer = setInterval(() => {
    if (activeFloatingInquiryId && !popup.hidden) {
      refreshFloatingChatPopup(false);
    }
  }, 5000);
};

window.closeFloatingChatPopup = function () {
  activeFloatingInquiryId = null;
  if (floatingChatTimer) {
    clearInterval(floatingChatTimer);
    floatingChatTimer = null;
  }
  const popup = document.getElementById('floatingChatPopup');
  if (popup) popup.remove();
};

async function refreshFloatingChatPopup(initialRender = false) {
  const popup = document.getElementById('floatingChatPopup');
  if (!popup || !activeFloatingInquiryId || !window.currentUser) return;

  try {
    const [dRes, mRes] = await Promise.all([
      apiRequest(`/inquiries/${encodeURIComponent(activeFloatingInquiryId)}`, { method: 'GET' }),
      apiRequest(`/inquiries/${encodeURIComponent(activeFloatingInquiryId)}/messages`, { method: 'GET' })
    ]);

    const item = dRes.inquiry;
    const msgs = Array.isArray(mRes.messages) ? mRes.messages : [];
    const role = String(window.currentUser?.role || '').toUpperCase();
    const isMaster = isMasterUser();
    const isGM = role === 'gm' || isMaster;
    const isStaff = role === 'MANAGER' || isGM;

    if (initialRender) {
      let staffControls = '';
      if (isStaff) {
        if (!item.primaryHandlerId) {
          staffControls += `<button type="button" id="fpClaimBtn">담당하기</button>`;
        } else {
          staffControls += `<span style="font-size:0.72rem;color:var(--accent);padding:4px 6px;">담당자: ${escapeHtml(item.primaryHandlerName)}</span>`;
        }
        if (role === 'MANAGER' && item.primaryHandlerId === window.currentUser.id) {
          staffControls += `<button type="button" id="fpCallGmBtn">GM 호출</button>`;
        }
        if (isGM) {
          staffControls += `<button type="button" id="fpCompleteBtn">처리완료</button>`;
        }
        if (isMaster) {
          staffControls += `<button type="button" id="fpDeleteBtn" style="color:var(--danger);border-color:var(--danger);">삭제</button>`;
        }
      }

      popup.innerHTML = `
        <div class="chat-popup-header">
          <div class="chat-popup-title-wrap">
            <span class="chat-popup-badge">[${escapeHtml(item.inquiryTypeLabel)}] · ${escapeHtml(INQUIRY_STATUS_LABELS[item.status] || item.status)}</span>
            <span class="chat-popup-title">${escapeHtml(item.displayTitle || item.title)}</span>
          </div>
          <button type="button" class="chat-popup-close" id="fpCloseHeaderBtn" aria-label="채팅창 닫기">×</button>
        </div>
        ${staffControls ? `<div class="chat-popup-staff-bar">${staffControls}</div>` : ''}
        <div class="chat-popup-messages" id="fpMessagesBox"></div>
        <div class="chat-popup-input-area">
          <div id="fpAttachPreview" style="font-size:0.72rem;color:var(--accent);" hidden></div>
          <form class="chat-popup-form" id="fpSendForm">
            <input type="file" id="fpFileInput" accept="image/*" multiple hidden />
            <button type="button" class="chat-popup-icon-btn" id="fpAttachBtn" title="이미지 첨부">+</button>
            <textarea id="fpMsgInput" rows="1" placeholder="메시지 입력 (Enter 전송)"></textarea>
            <button type="submit" class="chat-popup-send-btn">전송</button>
          </form>
        </div>
      `;

      document.getElementById('fpCloseHeaderBtn')?.addEventListener('click', window.closeFloatingChatPopup);
      bindFloatingChatControls(item.id);
    }

    const msgBox = document.getElementById('fpMessagesBox');
    if (!msgBox) return;

    const wasAtBottom = msgBox.scrollHeight - msgBox.scrollTop - msgBox.clientHeight < 60;

    msgBox.innerHTML = msgs.map((m) => {
      const isMine = m.senderGamertag === window.currentUser.username;
      const timeStr = new Date(m.createdAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
      const imgsHtml = Array.isArray(m.attachments) && m.attachments.length > 0
        ? `<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:6px;">${m.attachments.map((u) => `<a href="${escapeHtml(u)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHtml(u)}" style="width:76px;height:76px;object-fit:cover;border-radius:8px;" /></a>`).join('')}</div>`
        : '';

      return `
        <div class="chat-bubble-row ${isMine ? 'is-mine' : 'is-other'}">
          ${!isMine ? `<span class="chat-sender-name">${escapeHtml(m.senderNickname)} (${escapeHtml(m.senderRole)})</span>` : ''}
          <div class="chat-bubble">${escapeHtml(m.message || '')}${imgsHtml}</div>
          <span class="chat-bubble-time">${timeStr}</span>
        </div>
      `;
    }).join('');

    if (initialRender || wasAtBottom) {
      msgBox.scrollTop = msgBox.scrollHeight;
    }
  } catch (err) {
    if (initialRender) {
      alert(err.message);
      window.closeFloatingChatPopup();
    }
  }
}

function bindFloatingChatControls(inquiryId) {
  const form = document.getElementById('fpSendForm');
  const input = document.getElementById('fpMsgInput');
  const fileBtn = document.getElementById('fpAttachBtn');
  const fileInput = document.getElementById('fpFileInput');
  const preview = document.getElementById('fpAttachPreview');

  input?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      form?.requestSubmit();
    }
  });

  fileBtn?.addEventListener('click', () => fileInput?.click());
  fileInput?.addEventListener('change', async (e) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    fileInput.value = '';
    for (const file of files) {
      if (preview) {
        preview.hidden = false;
        preview.textContent = '이미지 업로드 중...';
      }
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/upload/inquiry-image', { method: 'POST', body: fd });
      const data = await res.json();
      if (res.ok && data.url) floatingChatAttachUrls.push(data.url);
    }
    if (preview) {
      if (floatingChatAttachUrls.length > 0) {
        preview.hidden = false;
        preview.textContent = `첨부 이미지 ${floatingChatAttachUrls.length}장 준비됨`;
      } else {
        preview.hidden = true;
      }
    }
  });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input?.value.trim() || '';
    if (!text && floatingChatAttachUrls.length === 0) return;
    const sendUrls = [...floatingChatAttachUrls];
    if (input) input.value = '';
    floatingChatAttachUrls = [];
    if (preview) preview.hidden = true;

    try {
      await apiRequest(`/inquiries/${encodeURIComponent(inquiryId)}/messages`, {
        method: 'POST',
        body: JSON.stringify({ message: text, attachments: sendUrls })
      });
      await refreshFloatingChatPopup(false);
    } catch (err) {
      alert(err.message || '메시지 전송에 실패했습니다.');
    }
  });

  document.getElementById('fpClaimBtn')?.addEventListener('click', async () => {
    try {
      await apiRequest(`/inquiries/${encodeURIComponent(inquiryId)}/claim`, { method: 'POST' });
      await refreshFloatingChatPopup(true);
      loadDrawerInquiries();
    } catch (err) {
      alert(err.message);
    }
  });

  document.getElementById('fpCallGmBtn')?.addEventListener('click', async () => {
    try {
      const res = await apiRequest(`/inquiries/${encodeURIComponent(inquiryId)}/call-gm`, { method: 'POST' });
      alert(res.message || 'GM 호출 완료');
    } catch (err) {
      alert(err.message);
    }
  });

  document.getElementById('fpCompleteBtn')?.addEventListener('click', async () => {
    if (!confirm('처리 완료 및 비공개 기록지로 이관하시겠습니까?')) return;
    try {
      await apiRequest(`/inquiries/${encodeURIComponent(inquiryId)}/complete`, { method: 'POST' });
      window.closeFloatingChatPopup();
      loadDrawerInquiries();
    } catch (err) {
      alert(err.message);
    }
  });

  document.getElementById('fpDeleteBtn')?.addEventListener('click', async () => {
    if (!confirm('이 문의를 영구 삭제하시겠습니까?')) return;
    try {
      await apiRequest(`/inquiries/${encodeURIComponent(inquiryId)}`, { method: 'DELETE' });
      window.closeFloatingChatPopup();
      loadDrawerInquiries();
    } catch (err) {
      alert(err.message);
    }
  });
}
