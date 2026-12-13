/* =========================
   SELERIA FARM MAIN SCRIPT
   (THEME · AUTH · FORGOT PW · PROFILE · NOTIFICATIONS · DRAWER · MODALS)
========================= */

(function () {
  const CONTENT_DETAILS = {
    farming: {
      code: "01 · FARMING",
      title: "계절 농사",
      subtitle: "사계절 변화에 맞춰 특산 작물을 재배하고 농장을 성장시키는 핵심 생활 콘텐츠입니다.",
      items: [
        "봄·여름·가을·겨울 계절별로 재배 가능한 고유 씨앗과 작물이 달라집니다.",
        "물주기, 비료 사용, 농기구 업그레이드를 통해 수확 등급과 생산량을 높일 수 있습니다.",
        "수확한 작물은 상점 판매, 요리 제작, 유저 거래 등 다양한 경제 활동에 활용됩니다."
      ]
    },
    mining: {
      code: "02 · MINING",
      title: "광물 채광",
      subtitle: "신비로운 광산에서 희귀 광석과 보석을 채굴해 장비를 제작하고 강화하세요.",
      items: [
        "광산 층수가 깊어질수록 더 희귀한 광물과 보석이 등장합니다.",
        "채굴한 광물을 제련하여 곡괭이·도끼 등 생활 도구와 전투 장비를 강화할 수 있습니다.",
        "특별 광맥 이벤트 시간에는 추가 보석 드롭 기회를 얻을 수 있습니다."
      ]
    },
    fishing: {
      code: "03 · FISHING",
      title: "별빛 낚시",
      subtitle: "시간대와 날씨에 따라 달라지는 고유 어종을 낚아 도감을 완성하세요.",
      items: [
        "아침·낮·밤 시간대와 맑음·비 날씨 조건에 따라 출현하는 물고기가 달라집니다.",
        "물고기 크기와 등급에 따라 도감 보상을 획득하고 칭호를 해금할 수 있습니다.",
        "희귀 어종은 고급 요리 재료나 수집품으로 높은 가치를 지닙니다."
      ]
    },
    hunting: {
      code: "04 · HUNTING",
      title: "필드 사냥",
      subtitle: "필드 몬스터를 공략하고 전리품을 모아 모험 장비를 갖추세요.",
      items: [
        "사냥터 구역마다 난이도와 출현 몬스터가 다르게 구성되어 있습니다.",
        "몬스터 전리품으로 무기·방어구 제작 재료 및 강화석을 획득할 수 있습니다.",
        "보스 몬스터 토벌 시 희귀 장비 도안과 특별 보상을 얻을 수 있습니다."
      ]
    },
    cooking: {
      code: "05 · COOKING",
      title: "미식 요리",
      subtitle: "직접 수확한 재료로 요리를 제작하고 모험에 도움이 되는 버프를 얻으세요.",
      items: [
        "농작물, 어획물, 사냥 재료를 조합해 다양한 레시피의 요리를 만들 수 있습니다.",
        "요리 섭취 시 이동 속도, 채광 효율, 전투 능력치 등 유용한 버프가 적용됩니다.",
        "고등급 요리는 마을 상점 납품 및 유저 간 거래에서 인기가 높습니다."
      ]
    }
  };

  let currentUser = null;
  let emailVerified = false;
  let notificationTimer = null;

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatDate(isoStr) {
    if (!isoStr) return "-";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return String(isoStr);
    return d.toLocaleString("ko-KR", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  async function apiRequest(url, options = {}) {
    const fetchOptions = {
      credentials: "same-origin",
      ...options,
      headers: {
        ...(options.headers || {})
      }
    };

    if (
      fetchOptions.body &&
      typeof fetchOptions.body === "object" &&
      !(fetchOptions.body instanceof FormData)
    ) {
      fetchOptions.headers["Content-Type"] = "application/json";
      fetchOptions.body = JSON.stringify(fetchOptions.body);
    }

    const res = await fetch(url, fetchOptions);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) {
      throw new Error(data.error || `요청 처리 중 오류가 발생했습니다. (${res.status})`);
    }
    return data;
  }

  function setFormMessage(el, text, isError = false) {
    if (!el) return;
    el.textContent = text || "";
    el.style.color = text ? (isError ? "#f87171" : "var(--accent)") : "";
  }

  function openOverlay(overlayEl) {
    if (!overlayEl) return;
    overlayEl.classList.add("is-open", "active");
    overlayEl.style.display = "flex";
  }

  function closeOverlay(overlayEl) {
    if (!overlayEl) return;
    overlayEl.classList.remove("is-open", "active");
    overlayEl.style.display = "none";
  }

  function notifyAuthChanged() {
    window.dispatchEvent(new CustomEvent("seleria:auth-changed", { detail: { user: currentUser } }));
  }

  /* =========================
     01. THEME & MOBILE MENU
  ========================= */
  function initThemeAndNav() {
    const themeToggle = document.getElementById("themeToggle");
    const savedTheme = localStorage.getItem("seleria_theme") || "dark";
    document.body.setAttribute("data-theme", savedTheme);

    if (themeToggle) {
      themeToggle.textContent = savedTheme === "dark" ? "☼" : "☾";
      themeToggle.addEventListener("click", () => {
        const current = document.body.getAttribute("data-theme") === "light" ? "light" : "dark";
        const next = current === "dark" ? "light" : "dark";
        document.body.setAttribute("data-theme", next);
        localStorage.setItem("seleria_theme", next);
        themeToggle.textContent = next === "dark" ? "☼" : "☾";
      });
    }

    const menuToggle = document.getElementById("menuToggle");
    const mainNav = document.getElementById("mainNav");
    if (menuToggle && mainNav) {
      menuToggle.addEventListener("click", () => {
        const isOpen = mainNav.classList.toggle("open");
        menuToggle.setAttribute("aria-expanded", String(isOpen));
      });
    }
  }

  /* =========================
     02. SESSION & PROFILE UI
  ========================= */
  function isGM(user) {
    if (!user) return false;
    return Boolean(user.isMasterGM || String(user.role || "").toUpperCase() === "GM");
  }

  function isStaff(user) {
    if (!user) return false;
    const role = String(user.role || "").toUpperCase();
    return isGM(user) || role === "MANAGER";
  }

  function canAccessGuide(user) {
    if (!user) return false;
    const role = String(user.role || "").toUpperCase();
    return isGM(user) || role === "MANAGER" || role === "GUIDE";
  }

  function stopNotificationPolling() {
    if (notificationTimer) {
      clearInterval(notificationTimer);
      notificationTimer = null;
    }
  }

  function updateUIForUser(user) {
    currentUser = user || null;

    const openAuthBtn = document.getElementById("openAuthBtn");
    const openProfileBtn = document.getElementById("openProfileBtn");
    const notificationWrapper = document.getElementById("notificationWrapper");

    const navGuideMenu = document.getElementById("navGuideMenu");
    const navAdminMenu = document.getElementById("navAdminMenu");

    const staffQuickMenuSection = document.getElementById("staffQuickMenuSection");
    const openArchiveLinkBtn = document.getElementById("openArchiveLinkBtn");
    const openStatsLinkBtn = document.getElementById("openStatsLinkBtn");
    const adminMenuSection = document.getElementById("adminMenuSection");

    if (currentUser) {
      if (openAuthBtn) openAuthBtn.hidden = true;
      if (openProfileBtn) {
        openProfileBtn.hidden = false;
        openProfileBtn.textContent = currentUser.nickname || "MY PAGE";
      }
      if (notificationWrapper) notificationWrapper.hidden = false;

      if (navGuideMenu) navGuideMenu.hidden = !canAccessGuide(currentUser);
      if (navAdminMenu) navAdminMenu.hidden = !isGM(currentUser);

      if (staffQuickMenuSection) staffQuickMenuSection.hidden = !isStaff(currentUser);
      if (openArchiveLinkBtn) openArchiveLinkBtn.hidden = !isGM(currentUser);
      if (openStatsLinkBtn) openStatsLinkBtn.hidden = !(isGM(currentUser) || currentUser.canViewStats);
      if (adminMenuSection) adminMenuSection.hidden = !Boolean(currentUser.canManageRoles || isGM(currentUser));

      const pNick = document.getElementById("profileNickname");
      const pRole = document.getElementById("profileRoleBadge");
      const pUser = document.getElementById("profileUsername");
      const pNickText = document.getElementById("profileNicknameText");
      const pCreated = document.getElementById("profileCreatedAt");

      if (pNick) pNick.textContent = currentUser.nickname || "모험가";
      if (pRole) pRole.textContent = currentUser.roleName || currentUser.role || "USER";
      if (pUser) pUser.textContent = currentUser.username || "-";
      if (pNickText) pNickText.textContent = currentUser.nickname || "-";
      if (pCreated) pCreated.textContent = formatDate(currentUser.createdAt);

      loadNotifications();
      startNotificationPolling();
    } else {
      stopNotificationPolling();
      if (openAuthBtn) openAuthBtn.hidden = false;
      if (openProfileBtn) openProfileBtn.hidden = true;
      if (notificationWrapper) notificationWrapper.hidden = true;
      if (navGuideMenu) navGuideMenu.hidden = true;
      if (navAdminMenu) navAdminMenu.hidden = true;
      if (staffQuickMenuSection) staffQuickMenuSection.hidden = true;
      if (adminMenuSection) adminMenuSection.hidden = true;
    }

    notifyAuthChanged();
  }

  async function checkSession() {
    try {
      const data = await apiRequest("/api/me");
      updateUIForUser(data.loggedIn ? data.user : null);
    } catch {
      updateUIForUser(null);
    }
  }

  /* =========================
     03. AUTH MODAL (LOGIN / REGISTER / FORGOT PW)
  ========================= */
  function initAuthModal() {
    const authOverlay = document.getElementById("authModalOverlay");
    const openAuthBtn = document.getElementById("openAuthBtn");
    const closeAuthBtn = document.getElementById("closeAuthModalBtn");
    const tabs = document.querySelectorAll(".auth-tabs button");

    const loginForm = document.getElementById("loginForm");
    const registerForm = document.getElementById("registerForm");
    const forgotForm = document.getElementById("forgotPwForm");

    const modalTitle = document.getElementById("authModalTitle");
    const modalDesc = document.getElementById("authModalDesc");

    const loginMsg = document.getElementById("loginMessage");
    const registerMsg = document.getElementById("registerMessage");
    const emailVerifyMsg = document.getElementById("emailVerifyMessage");
    const resetPwMsg = document.getElementById("resetPwMessage");

    const sendCodeBtn = document.getElementById("sendCodeBtn");
    const verifyCodeBox = document.getElementById("verifyCodeBox");
    const verifyCodeBtn = document.getElementById("verifyCodeBtn");
    const registerSubmitBtn = document.getElementById("registerSubmitBtn");

    const openForgotBtn = document.getElementById("openForgotPwBtn");
    const backToLoginBtn = document.getElementById("backToLoginBtn");
    const sendResetCodeBtn = document.getElementById("sendResetCodeBtn");

    function setRegisterFieldsEnabled(enabled) {
      ["regUsername", "regNickname", "regPassword", "regPasswordConfirm"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.disabled = !enabled;
      });
      if (registerSubmitBtn) {
        registerSubmitBtn.disabled = !enabled;
        registerSubmitBtn.textContent = enabled ? "REGISTER" : "이메일 인증 후 가입 가능";
      }
    }

    function switchAuthTab(tabName) {
      tabs.forEach((btn) => btn.classList.toggle("active", btn.getAttribute("data-tab") === tabName));
      if (forgotForm) forgotForm.hidden = true;
      setFormMessage(loginMsg, "");
      setFormMessage(registerMsg, "");
      setFormMessage(resetPwMsg, "");

      if (tabName === "register") {
        if (loginForm) loginForm.hidden = true;
        if (registerForm) registerForm.hidden = false;
        if (modalTitle) modalTitle.textContent = "REGISTER";
        if (modalDesc) modalDesc.textContent = "이메일 인증 후 셀레리아팜 계정을 생성하세요.";
      } else {
        if (registerForm) registerForm.hidden = true;
        if (loginForm) loginForm.hidden = false;
        if (modalTitle) modalTitle.textContent = "LOGIN";
        if (modalDesc) modalDesc.textContent = "셀레리아팜 계정으로 로그인하세요.";
      }
    }

    function showForgotPasswordForm() {
      tabs.forEach((btn) => btn.classList.remove("active"));
      if (loginForm) loginForm.hidden = true;
      if (registerForm) registerForm.hidden = true;
      if (forgotForm) forgotForm.hidden = false;
      if (modalTitle) modalTitle.textContent = "RESET PASSWORD";
      if (modalDesc) modalDesc.textContent = "가입한 이메일로 인증번호를 받아 새 비밀번호를 설정하세요.";
      setFormMessage(resetPwMsg, "");
    }

    openAuthBtn?.addEventListener("click", () => {
      switchAuthTab("login");
      openOverlay(authOverlay);
    });

    closeAuthBtn?.addEventListener("click", () => closeOverlay(authOverlay));
    authOverlay?.addEventListener("click", (e) => {
      if (e.target === authOverlay) closeOverlay(authOverlay);
    });

    tabs.forEach((btn) => {
      btn.addEventListener("click", () => switchAuthTab(btn.getAttribute("data-tab")));
    });

    openForgotBtn?.addEventListener("click", showForgotPasswordForm);
    backToLoginBtn?.addEventListener("click", () => switchAuthTab("login"));

    loginForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const username = String(document.getElementById("loginUsername")?.value || "").trim();
      const password = String(document.getElementById("loginPassword")?.value || "");

      try {
        setFormMessage(loginMsg, "로그인 중...");
        const data = await apiRequest("/api/login", {
          method: "POST",
          body: { username, password }
        });
        setFormMessage(loginMsg, "");
        loginForm.reset();
        closeOverlay(authOverlay);
        updateUIForUser(data.user);
      } catch (err) {
        setFormMessage(loginMsg, err.message, true);
      }
    });

    sendCodeBtn?.addEventListener("click", async () => {
      const email = String(document.getElementById("regEmail")?.value || "").trim();
      if (!email) {
        setFormMessage(emailVerifyMsg, "이메일을 입력해 주세요.", true);
        return;
      }
      try {
        setFormMessage(emailVerifyMsg, "인증번호 발송 중...");
        const data = await apiRequest("/api/send-code", {
          method: "POST",
          body: { email }
        });
        emailVerified = false;
        setRegisterFieldsEnabled(false);
        if (verifyCodeBox) verifyCodeBox.style.display = "flex";
        setFormMessage(emailVerifyMsg, data.message || "인증번호가 발송되었습니다.");
      } catch (err) {
        setFormMessage(emailVerifyMsg, err.message, true);
      }
    });

    verifyCodeBtn?.addEventListener("click", async () => {
      const email = String(document.getElementById("regEmail")?.value || "").trim();
      const code = String(document.getElementById("verifyCodeInput")?.value || "").trim();
      if (!code) {
        setFormMessage(emailVerifyMsg, "인증번호 6자리를 입력해 주세요.", true);
        return;
      }
      try {
        const data = await apiRequest("/api/verify-code", {
          method: "POST",
          body: { email, code }
        });
        emailVerified = true;
        setRegisterFieldsEnabled(true);
        setFormMessage(emailVerifyMsg, data.message || "이메일 인증이 완료되었습니다.");
      } catch (err) {
        emailVerified = false;
        setRegisterFieldsEnabled(false);
        setFormMessage(emailVerifyMsg, err.message, true);
      }
    });

    registerForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!emailVerified) {
        setFormMessage(registerMsg, "먼저 이메일 인증을 완료해 주세요.", true);
        return;
      }

      const email = String(document.getElementById("regEmail")?.value || "").trim();
      const username = String(document.getElementById("regUsername")?.value || "").trim();
      const nickname = String(document.getElementById("regNickname")?.value || "").trim();
      const password = String(document.getElementById("regPassword")?.value || "");
      const passwordConfirm = String(document.getElementById("regPasswordConfirm")?.value || "");

      if (password !== passwordConfirm) {
        setFormMessage(registerMsg, "비밀번호 확인이 일치하지 않습니다.", true);
        return;
      }

      try {
        setFormMessage(registerMsg, "가입 처리 중...");
        await apiRequest("/api/register", {
          method: "POST",
          body: { email, username, nickname, password, passwordConfirm }
        });
        setFormMessage(registerMsg, "");
        registerForm.reset();
        emailVerified = false;
        setRegisterFieldsEnabled(false);
        if (verifyCodeBox) verifyCodeBox.style.display = "none";
        setFormMessage(emailVerifyMsg, "");
        alert("회원가입이 완료되었습니다. 로그인해 주세요.");
        switchAuthTab("login");
      } catch (err) {
        setFormMessage(registerMsg, err.message, true);
      }
    });

    sendResetCodeBtn?.addEventListener("click", async () => {
      const email = String(document.getElementById("resetEmail")?.value || "").trim();
      if (!email) {
        setFormMessage(resetPwMsg, "가입한 이메일을 입력해 주세요.", true);
        return;
      }
      try {
        setFormMessage(resetPwMsg, "인증번호 발송 중...");
        const data = await apiRequest("/api/reset-password/send-code", {
          method: "POST",
          body: { email }
        });
        setFormMessage(resetPwMsg, data.message || "인증번호가 발송되었습니다.");
      } catch (err) {
        setFormMessage(resetPwMsg, err.message, true);
      }
    });

    forgotForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = String(document.getElementById("resetEmail")?.value || "").trim();
      const code = String(document.getElementById("resetCode")?.value || "").trim();
      const newPassword = String(document.getElementById("resetNewPassword")?.value || "");
      const newPasswordConfirm = String(document.getElementById("resetNewPasswordConfirm")?.value || "");

      try {
        setFormMessage(resetPwMsg, "비밀번호 변경 중...");
        const data = await apiRequest("/api/reset-password/confirm", {
          method: "POST",
          body: { email, code, newPassword, newPasswordConfirm }
        });
        alert(data.message || "비밀번호가 변경되었습니다. 새 비밀번호로 로그인해 주세요.");
        forgotForm.reset();
        switchAuthTab("login");
      } catch (err) {
        setFormMessage(resetPwMsg, err.message, true);
      }
    });
  }

  /* =========================
     04. PROFILE SIDEBAR & ADMIN MEMBERS
  ========================= */
  function openProfileSidebar() {
    const sidebar = document.getElementById("profileSidebar");
    const backdrop = document.getElementById("profileBackdrop");
    if (sidebar) {
      sidebar.classList.add("open");
      sidebar.setAttribute("aria-hidden", "false");
    }
    if (backdrop) backdrop.classList.add("open");
  }

  function closeProfileSidebar() {
    const sidebar = document.getElementById("profileSidebar");
    const backdrop = document.getElementById("profileBackdrop");
    const editBox = document.getElementById("nicknameEditBox");
    if (sidebar) {
      sidebar.classList.remove("open");
      sidebar.setAttribute("aria-hidden", "true");
    }
    if (backdrop) backdrop.classList.remove("open");
    if (editBox) editBox.hidden = true;
  }

  window.closeProfileSidebar = closeProfileSidebar;

  function initProfileAndAdmin() {
    document.getElementById("openProfileBtn")?.addEventListener("click", openProfileSidebar);
    document.getElementById("closeProfileBtn")?.addEventListener("click", closeProfileSidebar);
    document.getElementById("profileBackdrop")?.addEventListener("click", closeProfileSidebar);

    const toggleNickBtn = document.getElementById("toggleNicknameEditBtn");
    const nickEditBox = document.getElementById("nicknameEditBox");
    const newNickInput = document.getElementById("newNicknameInput");
    const saveNickBtn = document.getElementById("saveNicknameBtn");

    toggleNickBtn?.addEventListener("click", () => {
      if (!nickEditBox) return;
      nickEditBox.hidden = !nickEditBox.hidden;
      if (!nickEditBox.hidden && newNickInput) {
        newNickInput.value = currentUser?.nickname || "";
        newNickInput.focus();
      }
    });

    saveNickBtn?.addEventListener("click", async () => {
      const nickname = String(newNickInput?.value || "").trim();
      if (!nickname) return alert("새 닉네임을 입력해 주세요.");
      try {
        const data = await apiRequest("/api/profile/nickname", {
          method: "POST",
          body: { nickname }
        });
        updateUIForUser(data.user || { ...currentUser, nickname });
        if (nickEditBox) nickEditBox.hidden = true;
        alert("닉네임이 변경되었습니다.");
      } catch (err) {
        alert(err.message);
      }
    });

    document.getElementById("logoutBtn")?.addEventListener("click", async () => {
      try {
        await apiRequest("/api/logout", { method: "POST" });
      } catch {
        // 무시
      }
      closeProfileSidebar();
      updateUIForUser(null);
    });

    const memberOverlay = document.getElementById("memberModalOverlay");
    const closeMemberBtn = document.getElementById("closeMemberModalBtn");
    const openMemberBtn = document.getElementById("openMemberModalBtn");

    closeMemberBtn?.addEventListener("click", () => closeOverlay(memberOverlay));
    memberOverlay?.addEventListener("click", (e) => {
      if (e.target === memberOverlay) closeOverlay(memberOverlay);
    });

    openMemberBtn?.addEventListener("click", async () => {
      closeProfileSidebar();
      openOverlay(memberOverlay);
      await loadMembersList();
    });
  }

  async function loadMembersList() {
    const container = document.getElementById("memberListContainer");
    const msgEl = document.getElementById("memberModalMessage");
    if (!container) return;

    setFormMessage(msgEl, "");
    container.innerHTML = `<div class="empty-state">회원 목록을 불러오는 중입니다...</div>`;

    try {
      const data = await apiRequest("/api/admin/members");
      const users = data.members || data.users || [];
      if (users.length === 0) {
        container.innerHTML = `<div class="empty-state">등록된 회원이 없습니다.</div>`;
        return;
      }

      const canDeleteMember = Boolean(currentUser?.isMasterGM);

      container.innerHTML = users
        .map(
          (u) => `
          <div class="member-item" style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px;border-radius:8px;border:1px solid var(--border);margin-bottom:8px;flex-wrap:wrap;">
            <div>
              <strong>${escapeHtml(u.nickname)}</strong>
              <span style="font-size:0.8rem;opacity:0.75;">(${escapeHtml(u.username)})</span>
              <div style="font-size:0.75rem;opacity:0.7;">${escapeHtml(u.email || "-")}</div>
            </div>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
              <select data-role-select="${escapeHtml(u.id)}" style="padding:6px 8px;border-radius:6px;background:var(--bg);color:var(--text);border:1px solid var(--border);" ${u.isMasterGM ? "disabled" : ""}>
                <option value="USER" ${u.role === "USER" ? "selected" : ""}>USER</option>
                <option value="GUIDE" ${u.role === "GUIDE" ? "selected" : ""}>GUIDE</option>
                <option value="MANAGER" ${u.role === "MANAGER" ? "selected" : ""}>MANAGER</option>
                <option value="GM" ${u.role === "GM" ? "selected" : ""}>GM</option>
              </select>
              <button type="button" class="header-button" data-save-role="${escapeHtml(u.id)}" ${u.isMasterGM ? "disabled" : ""}>적용</button>
              ${
                canDeleteMember && !u.isMasterGM
                  ? `<button type="button" class="header-button" data-delete-member="${escapeHtml(u.id)}" data-member-name="${escapeHtml(u.nickname)}" style="border-color:rgba(248,113,113,0.5);color:#fca5a5;">삭제</button>`
                  : ""
              }
            </div>
          </div>
        `
        )
        .join("");

      container.querySelectorAll("[data-save-role]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const uid = btn.getAttribute("data-save-role");
          const selectEl = container.querySelector(`[data-role-select="${uid}"]`);
          const role = selectEl?.value;
          try {
            await apiRequest("/api/admin/members/role", {
              method: "POST",
              body: { userId: uid, role }
            });
            setFormMessage(msgEl, "권한이 변경되었습니다.");
          } catch (err) {
            setFormMessage(msgEl, err.message, true);
          }
        });
      });

      container.querySelectorAll("[data-delete-member]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const uid = btn.getAttribute("data-delete-member");
          const mName = btn.getAttribute("data-member-name") || "회원";
          if (!confirm(`${mName} 계정을 영구 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다.`)) return;
          try {
            const res = await apiRequest(`/api/admin/members/${encodeURIComponent(uid)}`, {
              method: "DELETE"
            });
            setFormMessage(msgEl, res.message || "회원 계정이 삭제되었습니다.");
            await loadMembersList();
          } catch (err) {
            setFormMessage(msgEl, err.message, true);
          }
        });
      });
    } catch (err) {
      setFormMessage(msgEl, err.message, true);
      container.innerHTML = "";
    }
  }

  /* =========================
     05. NOTIFICATIONS & PUSH
  ========================= */
  async function loadNotifications() {
    if (!currentUser) return;
    const badge = document.getElementById("notificationBadge");
    const listEl = document.getElementById("notificationList");
    if (!listEl) return;

    try {
      const data = await apiRequest("/api/notifications");
      const items = data.notifications || [];
      const unreadCount = Number(data.unreadCount ?? items.filter((n) => !n.isRead).length);

      if (badge) {
        badge.textContent = String(unreadCount);
        badge.hidden = unreadCount <= 0;
      }

      if (items.length === 0) {
        listEl.innerHTML = `<div class="notification-empty">새로운 알림이 없습니다.</div>`;
        return;
      }

      listEl.innerHTML = items
        .map((n) => {
          const targetView = n.targetView || (n.inquiryId ? "support" : "");
          return `
            <div class="notification-item ${n.isRead ? "" : "unread"}" data-notif-id="${escapeHtml(n.id)}" data-notif-view="${escapeHtml(targetView)}" style="padding:10px;border-bottom:1px solid var(--border);cursor:pointer;">
              <div style="font-size:0.84rem;font-weight:${n.isRead ? "400" : "700"};">${escapeHtml(n.title || n.body || n.message || "")}</div>
              ${n.body && n.title ? `<div style="font-size:0.76rem;opacity:0.8;margin-top:2px;">${escapeHtml(n.body)}</div>` : ""}
              <div style="font-size:0.72rem;opacity:0.7;margin-top:2px;">${escapeHtml(formatDate(n.createdAt))}</div>
            </div>
          `;
        })
        .join("");

      listEl.querySelectorAll("[data-notif-id]").forEach((el) => {
        el.addEventListener("click", async () => {
          const id = el.getAttribute("data-notif-id");
          const view = el.getAttribute("data-notif-view");
          try {
            await apiRequest("/api/notifications/read", {
              method: "POST",
              body: { id }
            });
            await loadNotifications();
          } catch {
            // 무시
          }
          if (view && typeof window.spaNavigate === "function") {
            window.spaNavigate(view);
          }
        });
      });
    } catch {
      // 무시
    }
  }

  function startNotificationPolling() {
    stopNotificationPolling();
    notificationTimer = setInterval(() => {
      if (currentUser) loadNotifications();
    }, 15000);
  }

  function initNotifications() {
    const bellBtn = document.getElementById("notificationBellBtn");
    const dropdown = document.getElementById("notificationDropdown");
    const markAllBtn = document.getElementById("markAllReadBtn");
    const enablePushBtn = document.getElementById("enablePushBtn");

    bellBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!dropdown) return;
      const isHidden = dropdown.hidden;
      dropdown.hidden = !isHidden;
      bellBtn.setAttribute("aria-expanded", String(isHidden));
      if (isHidden) loadNotifications();
    });

    document.addEventListener("click", (e) => {
      if (dropdown && !dropdown.hidden && !e.target.closest("#notificationWrapper")) {
        dropdown.hidden = true;
        bellBtn?.setAttribute("aria-expanded", "false");
      }
    });

    markAllBtn?.addEventListener("click", async () => {
      try {
        await apiRequest("/api/notifications/read", {
          method: "POST",
          body: { all: true }
        });
        await loadNotifications();
      } catch (err) {
        alert(err.message);
      }
    });

    enablePushBtn?.addEventListener("click", async () => {
      if (!("Notification" in window)) {
        return alert("이 브라우저는 알림 기능을 지원하지 않습니다.");
      }
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        return alert("알림 권한이 허용되지 않았습니다.");
      }

      if (currentUser && "serviceWorker" in navigator && "PushManager" in window) {
        try {
          const reg = await navigator.serviceWorker.ready;
          const sub = await reg.pushManager.getSubscription();
          if (sub) {
            await apiRequest("/api/push/subscribe", {
              method: "POST",
              body: { subscription: sub.toJSON() }
            });
          }
        } catch {
          // 서비스 워커 구독 미설정 시 브라우저 알림 허용만 안내
        }
      }

      alert("브라우저 알림이 허용되었습니다.");
    });
  }

  /* =========================
     06. INQUIRY DRAWER & SUPPORT BTN
  ========================= */
  function openInquiryDrawer() {
    const drawer = document.getElementById("inquiryDrawer");
    const backdrop = document.getElementById("inquiryDrawerBackdrop");
    if (drawer) {
      drawer.classList.add("open");
      drawer.setAttribute("aria-hidden", "false");
    }
    if (backdrop) backdrop.classList.add("open");
  }

  function closeInquiryDrawer() {
    const drawer = document.getElementById("inquiryDrawer");
    const backdrop = document.getElementById("inquiryDrawerBackdrop");
    if (drawer) {
      drawer.classList.remove("open");
      drawer.setAttribute("aria-hidden", "true");
    }
    if (backdrop) backdrop.classList.remove("open");
  }

  window.closeInquiryDrawer = closeInquiryDrawer;

  function initInquiryDrawer() {
    document.getElementById("openInquiryDrawerBtn")?.addEventListener("click", openInquiryDrawer);
    document.getElementById("closeInquiryDrawerBtn")?.addEventListener("click", closeInquiryDrawer);
    document.getElementById("inquiryDrawerBackdrop")?.addEventListener("click", closeInquiryDrawer);

    document.getElementById("supportBtn")?.addEventListener("click", () => {
      if (typeof window.spaNavigate === "function") {
        window.spaNavigate("support");
      } else {
        window.location.hash = "#support";
      }
    });
  }

  /* =========================
     07. CONTENT DETAIL MODAL
  ========================= */
  function initContentDetailModal() {
    const overlay = document.getElementById("contentDetailModalOverlay");
    const closeBtn = document.getElementById("closeContentDetailBtn");
    const codeEl = document.getElementById("contentDetailCode");
    const titleEl = document.getElementById("contentDetailTitle");
    const subEl = document.getElementById("contentDetailSubtitle");
    const bodyEl = document.getElementById("contentDetailBody");

    function openContent(key) {
      const info = CONTENT_DETAILS[key];
      if (!info || !overlay) return;
      if (codeEl) codeEl.textContent = info.code;
      if (titleEl) titleEl.textContent = info.title;
      if (subEl) subEl.textContent = info.subtitle;
      if (bodyEl) {
        bodyEl.innerHTML = `<ul style="padding-left:18px;line-height:1.7;margin-top:12px;">${info.items
          .map((item) => `<li style="margin-bottom:8px;">${escapeHtml(item)}</li>`)
          .join("")}</ul>`;
      }
      openOverlay(overlay);
    }

    document.querySelectorAll("[data-content-key]").forEach((card) => {
      const key = card.getAttribute("data-content-key");
      card.addEventListener("click", () => openContent(key));
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openContent(key);
        }
      });
    });

    closeBtn?.addEventListener("click", () => closeOverlay(overlay));
    overlay?.addEventListener("click", (e) => {
      if (e.target === overlay) closeOverlay(overlay);
    });
  }

  window.seleriaAuth = {
    getUser: () => currentUser,
    refresh: checkSession,
    isGM: () => isGM(currentUser),
    isStaff: () => isStaff(currentUser),
    canAccessGuide: () => canAccessGuide(currentUser)
  };

  /* =========================
     08. BOOT
  ========================= */
  document.addEventListener("DOMContentLoaded", async () => {
    initThemeAndNav();
    initAuthModal();
    initProfileAndAdmin();
    initNotifications();
    initInquiryDrawer();
    initContentDetailModal();
    await checkSession();
  });
})();
