/* =========================
   SELERIA FARM SPA ROUTER & VIEWS
========================= */

(function () {
  const VALID_VIEWS = new Set([
    "home",
    "notices",
    "events",
    "community",
    "support",
    "guide",
    "staff-guide",
    "admin"
  ]);

  const BOARD_META = {
    notices: {
      endpoint: "/api/notices",
      rootId: "spaNoticeRoot",
      label: "공지사항",
      staffOnly: true,
      categories: { GENERAL: "전체공지", POLICY: "서버운영방침", PATCH: "패치노트" }
    },
    events: {
      endpoint: "/api/events",
      rootId: "spaEventRoot",
      label: "이벤트",
      staffOnly: true,
      categories: { INGAME: "인게임이벤트", WEB: "홈페이지이벤트", SEASON: "시즌이벤트" }
    },
    community: {
      endpoint: "/api/community",
      rootId: "spaCommunityRoot",
      label: "유저소통",
      staffOnly: false,
      categories: { FREE: "자유게시판", IDEA: "아이디어게시판", QUESTION: "질문·팁" }
    }
  };

  const INQUIRY_TYPE_LABELS = {
    ETC: "기타",
    RECOVERY: "복구",
    EVENT: "이벤트",
    NOTICE: "공지",
    BUG: "버그",
    CASH: "캐시"
  };

  const state = {
    currentView: "home",
    user: null,
    activeBoardTag: {
      notices: "",
      events: "",
      community: ""
    },
    selectedInquiryId: null,
    chatTimer: null
  };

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

  async function apiFetch(url, options = {}) {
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
      throw new Error(data.error || `요청 실패 (${res.status})`);
    }
    return data;
  }

  function isGMUser(user) {
    if (!user) return false;
    return Boolean(user.isMasterGM || String(user.role || "").toUpperCase() === "GM");
  }

  function isManagerUser(user) {
    return Boolean(user && String(user.role || "").toUpperCase() === "MANAGER");
  }

  function isStaff(user) {
    return isGMUser(user) || isManagerUser(user);
  }

  function canAccessGuide(user) {
    if (!user) return false;
    const r = String(user.role || "").toUpperCase();
    return isGMUser(user) || r === "MANAGER" || r === "GUIDE";
  }

  async function refreshCurrentUser() {
    try {
      const data = await apiFetch("/api/me");
      state.user = data.loggedIn ? data.user : null;
    } catch {
      state.user = null;
    }
    applyRoleVisibility();
    return state.user;
  }

  function applyRoleVisibility() {
    const user = state.user;
    const guideAllowed = canAccessGuide(user);
    const staffAllowed = isStaff(user);
    const gmAllowed = isGMUser(user);

    const navGuide = document.getElementById("navGuideMenu");
    const navAdmin = document.getElementById("navAdminMenu");
    if (navGuide) navGuide.hidden = !guideAllowed;
    if (navAdmin) navAdmin.hidden = !gmAllowed;

    const staffSection = document.getElementById("staffQuickMenuSection");
    const archiveLink = document.getElementById("openArchiveLinkBtn");
    const statsLink = document.getElementById("openStatsLinkBtn");

    if (staffSection) staffSection.hidden = !staffAllowed;
    if (archiveLink) archiveLink.hidden = !gmAllowed;
    if (statsLink) statsLink.hidden = !(gmAllowed || user?.canViewStats);
  }

  function stopChatPolling() {
    if (state.chatTimer) {
      clearInterval(state.chatTimer);
      state.chatTimer = null;
    }
  }

  function getViewFromHash() {
    const raw = (window.location.hash || "#home").replace(/^#/, "").trim().toLowerCase();
    return VALID_VIEWS.has(raw) ? raw : "home";
  }

  async function navigateTo(viewName, updateHash = true) {
    const targetView = VALID_VIEWS.has(viewName) ? viewName : "home";
    state.currentView = targetView;
    stopChatPolling();

    if (updateHash) {
      const nextHash = `#${targetView}`;
      if (window.location.hash !== nextHash) {
        history.pushState({ view: targetView }, "", nextHash);
      }
    }

    document.querySelectorAll("[id^='view-']").forEach((el) => {
      const idView = el.id.replace(/^view-/, "");
      el.hidden = idView !== targetView;
    });

    document.querySelectorAll(".main-nav a[data-spa-view]").forEach((link) => {
      const isActive = link.getAttribute("data-spa-view") === targetView;
      link.classList.toggle("active", isActive);
    });

    const mainNav = document.getElementById("mainNav");
    const menuToggle = document.getElementById("menuToggle");
    if (mainNav && mainNav.classList.contains("open")) {
      mainNav.classList.remove("open");
      if (menuToggle) menuToggle.setAttribute("aria-expanded", "false");
    }

    window.scrollTo({ top: 0, behavior: "smooth" });

    await refreshCurrentUser();

    if (targetView === "home") {
      await renderHomeNotices();
    } else if (targetView === "notices" || targetView === "events" || targetView === "community") {
      await renderBoard(targetView);
    } else if (targetView === "support") {
      await renderSupportView();
    } else if (targetView === "staff-guide") {
      await renderStaffGuideView();
    } else if (targetView === "admin") {
      await renderAdminView();
    }
  }

  /* =========================
     HOME NOTICES PREVIEW
  ========================= */

  async function renderHomeNotices() {
    const container = document.getElementById("homeNoticePreviewList");
    if (!container) return;

    try {
      const data = await apiFetch("/api/notices");
      const posts = (data.posts || []).slice(0, 3);
      if (posts.length === 0) {
        container.innerHTML = `<div class="empty-state">등록된 공지사항이 없습니다.</div>`;
        return;
      }

      container.innerHTML = posts
        .map((p) => {
          const plainText = String(p.content || "").replace(/<[^>]+>/g, " ").trim();
          const preview = plainText.length > 90 ? `${plainText.slice(0, 90)}...` : plainText;
          return `
            <article class="content-card clickable-card" onclick="window.spaNavigate('notices')" role="button" tabindex="0">
              <span>${escapeHtml(p.categoryLabel || p.category)} · ${escapeHtml(formatDate(p.publishedAt || p.createdAt))}</span>
              <h3>${escapeHtml(p.title)}</h3>
              <p>${escapeHtml(preview || "상세 내용을 확인하세요.")}</p>
              <span class="card-more-hint">공지사항 보기 →</span>
            </article>
          `;
        })
        .join("");
    } catch {
      container.innerHTML = `<div class="empty-state">공지사항을 불러오지 못했습니다.</div>`;
    }
  }

  /* =========================
     BOARD (NOTICES / EVENTS / COMMUNITY)
  ========================= */

  async function renderBoard(boardKey) {
    const meta = BOARD_META[boardKey];
    const root = document.getElementById(meta.rootId);
    if (!root) return;

    const canWrite = meta.staffOnly ? isStaff(state.user) : Boolean(state.user);
    const activeTag = state.activeBoardTag[boardKey] || "";

    const categoryOptionsHtml = Object.entries(meta.categories)
      .map(([k, label]) => `<option value="${escapeHtml(k)}">${escapeHtml(label)}</option>`)
      .join("");

    root.innerHTML = `
      <div class="board-toolbar" style="display:flex;flex-wrap:wrap;gap:10px;justify-content:space-between;align-items:center;margin-bottom:18px;">
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <input
            type="text"
            id="${boardKey}TagFilterInput"
            value="${escapeHtml(activeTag)}"
            placeholder="#해시태그 검색 (예: 업데이트)"
            style="padding:8px 12px;border-radius:8px;border:1px solid var(--border);background:var(--surface);color:var(--text);"
          />
          <button type="button" class="header-button" id="${boardKey}TagFilterBtn">검색</button>
          ${
            activeTag
              ? `<button type="button" class="header-button" id="${boardKey}TagClearBtn">초기화</button>`
              : ""
          }
        </div>
        ${
          canWrite
            ? `<button type="button" class="submit-button" id="${boardKey}OpenWriteBtn" style="width:auto;margin-top:0;padding:9px 16px;">+ 글쓰기</button>`
            : ""
        }
      </div>

      ${
        canWrite
          ? `
        <form id="${boardKey}WriteForm" class="board-editor-box" hidden style="margin-bottom:22px;padding:18px;border-radius:12px;border:1px solid var(--border);background:var(--surface);">
          <h3 style="margin-bottom:12px;">새 ${escapeHtml(meta.label)} 작성</h3>
          <div style="display:grid;gap:10px;">
            <select id="${boardKey}CategoryInput" style="padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg);color:var(--text);">
              ${categoryOptionsHtml}
            </select>
            <input type="text" id="${boardKey}TitleInput" placeholder="제목을 입력하세요" maxlength="200" style="padding:10px;border-radius:8px;border:1px solid var(--border);background:var(--bg);color:var(--text);" required />
            <textarea id="${boardKey}ContentInput" rows="6" placeholder="내용을 입력하세요 (HTML 일부 태그 지원)" style="padding:10px;border-radius:8px;border:1px solid var(--border);background:var(--bg);color:var(--text);" required></textarea>
            <input type="text" id="${boardKey}HashtagsInput" placeholder="해시태그 (공백 또는 쉼표로 구분, 예: 공지, 이벤트)" style="padding:10px;border-radius:8px;border:1px solid var(--border);background:var(--bg);color:var(--text);" />
            ${
              meta.staffOnly
                ? `
              <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
                <select id="${boardKey}SendModeInput" style="padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg);color:var(--text);">
                  <option value="NOW">즉시 게시</option>
                  <option value="SCHEDULE">예약 발송</option>
                </select>
                <input type="datetime-local" id="${boardKey}ScheduledAtInput" style="padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg);color:var(--text);" />
              </div>
            `
                : ""
            }
            <div style="display:flex;gap:8px;justify-content:flex-end;">
              <button type="button" class="header-button" id="${boardKey}CancelWriteBtn">취소</button>
              <button type="submit" class="submit-button" style="width:auto;margin-top:0;padding:9px 18px;">등록</button>
            </div>
          </div>
        </form>
      `
          : ""
      }

      <div id="${boardKey}PostsContainer" class="board-post-list">
        <div class="empty-state">게시글을 불러오는 중입니다...</div>
      </div>
    `;

    const tagInput = document.getElementById(`${boardKey}TagFilterInput`);
    document.getElementById(`${boardKey}TagFilterBtn`)?.addEventListener("click", () => {
      state.activeBoardTag[boardKey] = String(tagInput?.value || "").trim();
      renderBoard(boardKey);
    });
    document.getElementById(`${boardKey}TagClearBtn`)?.addEventListener("click", () => {
      state.activeBoardTag[boardKey] = "";
      renderBoard(boardKey);
    });

    const openWriteBtn = document.getElementById(`${boardKey}OpenWriteBtn`);
    const writeForm = document.getElementById(`${boardKey}WriteForm`);
    const cancelWriteBtn = document.getElementById(`${boardKey}CancelWriteBtn`);

    openWriteBtn?.addEventListener("click", () => {
      if (writeForm) writeForm.hidden = !writeForm.hidden;
    });
    cancelWriteBtn?.addEventListener("click", () => {
      if (writeForm) writeForm.hidden = true;
    });

    writeForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const payload = {
          category: document.getElementById(`${boardKey}CategoryInput`)?.value,
          title: document.getElementById(`${boardKey}TitleInput`)?.value,
          content: document.getElementById(`${boardKey}ContentInput`)?.value,
          hashtags: document.getElementById(`${boardKey}HashtagsInput`)?.value,
          sendMode: document.getElementById(`${boardKey}SendModeInput`)?.value || "NOW",
          scheduledAt: document.getElementById(`${boardKey}ScheduledAtInput`)?.value || null
        };
        await apiFetch(meta.endpoint, { method: "POST", body: payload });
        writeForm.reset();
        writeForm.hidden = true;
        await renderBoard(boardKey);
      } catch (err) {
        alert(err.message);
      }
    });

    await loadBoardPosts(boardKey);
  }

  async function loadBoardPosts(boardKey) {
    const meta = BOARD_META[boardKey];
    const container = document.getElementById(`${boardKey}PostsContainer`);
    if (!container) return;

    try {
      const tagParam = state.activeBoardTag[boardKey]
        ? `?tag=${encodeURIComponent(state.activeBoardTag[boardKey])}`
        : "";
      const data = await apiFetch(`${meta.endpoint}${tagParam}`);
      const posts = data.posts || [];

      if (posts.length === 0) {
        container.innerHTML = `<div class="empty-state">표시할 게시글이 없습니다.</div>`;
        return;
      }

      container.innerHTML = posts
        .map((post) => {
          const canEditOrDelete = Boolean(
            state.user && (isStaff(state.user) || post.authorId === state.user.id)
          );
          const tagsHtml = (post.hashtags || [])
            .map((t) => `<span style="font-size:0.78rem;color:var(--accent);margin-right:6px;">#${escapeHtml(t)}</span>`)
            .join("");

          const alreadyRead = Boolean(post.hasReadByMe || post.isRead);
          const readBadgeHtml =
            boardKey === "notices" && state.user
              ? alreadyRead
                ? `<span style="font-size:0.75rem;opacity:0.75;">✓ 읽음 확인됨</span>`
                : `<button type="button" class="header-button" data-mark-read="${escapeHtml(post.id)}">읽음 확인</button>`
              : "";

          const readersInfoHtml =
            boardKey === "notices" && isGMUser(state.user) && Array.isArray(post.readers)
              ? `<div style="margin-top:8px;font-size:0.78rem;opacity:0.8;">열람자 (${post.readers.length}명): ${
                  post.readers.map((r) => `${escapeHtml(r.nickname)}(${escapeHtml(r.role)})`).join(", ") || "없음"
                }</div>`
              : "";

          return `
            <article class="board-post-card" style="padding:18px;border-radius:12px;border:1px solid var(--border);background:var(--surface);margin-bottom:14px;">
              <div style="display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:8px;">
                <span style="font-size:0.78rem;color:var(--accent);font-weight:700;">
                  [${escapeHtml(post.categoryLabel || post.category)}]
                  ${post.isScheduled ? " · 예약됨" : ""}
                </span>
                <span style="font-size:0.78rem;opacity:0.75;">
                  ${escapeHtml(post.authorName)} · ${escapeHtml(formatDate(post.publishedAt || post.createdAt))}
                </span>
              </div>

              <h3 style="margin-bottom:10px;">${escapeHtml(post.title)}</h3>
              <div class="board-post-body" style="line-height:1.65;margin-bottom:10px;">${post.content}</div>
              ${tagsHtml ? `<div style="margin-bottom:10px;">${tagsHtml}</div>` : ""}

              <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
                <div>${readBadgeHtml}</div>
                ${
                  canEditOrDelete
                    ? `<button type="button" class="header-button" data-delete-post="${escapeHtml(post.id)}">삭제</button>`
                    : ""
                }
              </div>
              ${readersInfoHtml}

              <div class="board-comments-box" data-comments-for="${escapeHtml(post.id)}" style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border);">
                <div class="comments-list" style="margin-bottom:8px;font-size:0.86rem;">댓글 불러오는 중...</div>
                ${
                  state.user
                    ? `
                  <form class="comment-create-form" data-post-id="${escapeHtml(post.id)}" style="display:flex;gap:8px;">
                    <input type="text" name="content" placeholder="댓글을 입력하세요" maxlength="2000" required style="flex:1;padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg);color:var(--text);" />
                    <button type="submit" class="header-button">등록</button>
                  </form>
                `
                    : ""
                }
              </div>
            </article>
          `;
        })
        .join("");

      container.querySelectorAll("[data-mark-read]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          try {
            await apiFetch(`/api/notices/${encodeURIComponent(btn.getAttribute("data-mark-read"))}/read`, {
              method: "POST"
            });
            await loadBoardPosts(boardKey);
          } catch (err) {
            alert(err.message);
          }
        });
      });

      container.querySelectorAll("[data-delete-post]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          if (!confirm("이 게시글을 삭제하시겠습니까?")) return;
          try {
            await apiFetch(`${meta.endpoint}/${encodeURIComponent(btn.getAttribute("data-delete-post"))}`, {
              method: "DELETE"
            });
            await loadBoardPosts(boardKey);
          } catch (err) {
            alert(err.message);
          }
        });
      });

      for (const post of posts) {
        await loadPostComments(boardKey, post.id);
      }

      container.querySelectorAll(".comment-create-form").forEach((form) => {
        form.addEventListener("submit", async (e) => {
          e.preventDefault();
          const postId = form.getAttribute("data-post-id");
          const input = form.querySelector("input[name='content']");
          const val = String(input?.value || "").trim();
          if (!val) return;
          try {
            await apiFetch(`${meta.endpoint}/${encodeURIComponent(postId)}/comments`, {
              method: "POST",
              body: { content: val }
            });
            input.value = "";
            await loadPostComments(boardKey, postId);
          } catch (err) {
            alert(err.message);
          }
        });
      });
    } catch (err) {
      container.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
    }
  }

  async function loadPostComments(boardKey, postId) {
    const meta = BOARD_META[boardKey];
    const box = document.querySelector(`[data-comments-for="${postId}"] .comments-list`);
    if (!box) return;

    try {
      const data = await apiFetch(`${meta.endpoint}/${encodeURIComponent(postId)}/comments`);
      const comments = data.comments || [];
      if (comments.length === 0) {
        box.innerHTML = `<div style="opacity:0.65;">등록된 댓글이 없습니다.</div>`;
        return;
      }

      box.innerHTML = comments
        .map(
          (c) => `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;">
            <div>
              <strong>${escapeHtml(c.authorNickname)}</strong>
              <span style="font-size:0.74rem;opacity:0.7;">[${escapeHtml(c.authorRole)}]</span>:
              <span>${escapeHtml(c.content)}</span>
            </div>
            ${
              c.canDelete
                ? `<button type="button" data-del-comment="${escapeHtml(c.id)}" data-post="${escapeHtml(postId)}" style="border:0;background:transparent;color:var(--accent);cursor:pointer;font-size:0.75rem;">삭제</button>`
                : ""
            }
          </div>
        `
        )
        .join("");

      box.querySelectorAll("[data-del-comment]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const cid = btn.getAttribute("data-del-comment");
          const pid = btn.getAttribute("data-post");
          try {
            await apiFetch(`${meta.endpoint}/${encodeURIComponent(pid)}/comments/${encodeURIComponent(cid)}`, {
              method: "DELETE"
            });
            await loadPostComments(boardKey, pid);
          } catch (err) {
            alert(err.message);
          }
        });
      });
    } catch {
      box.innerHTML = `<div style="opacity:0.65;">댓글을 불러오지 못했습니다.</div>`;
    }
  }

  /* =========================
     SUPPORT (INQUIRIES & CHAT)
  ========================= */

  async function renderSupportView() {
    const root = document.getElementById("spaSupportRoot");
    if (!root) return;

    if (!state.user) {
      root.innerHTML = `
        <div class="empty-state">
          1:1 문의를 작성하고 상담하려면 먼저 로그인해 주세요.<br />
          <button type="button" class="submit-button" id="supportPromptLoginBtn" style="width:auto;margin-top:12px;padding:10px 18px;">LOGIN</button>
        </div>
      `;
      document.getElementById("supportPromptLoginBtn")?.addEventListener("click", () => {
        document.getElementById("openAuthBtn")?.click();
      });
      return;
    }

    const typeOpts = Object.entries(INQUIRY_TYPE_LABELS)
      .map(([k, v]) => `<option value="${escapeHtml(k)}">${escapeHtml(v)}</option>`)
      .join("");

    root.innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:18px;">
        <form id="newInquiryForm" style="padding:18px;border-radius:12px;border:1px solid var(--border);background:var(--surface);">
          <h3 style="margin-bottom:12px;">새 문의 작성</h3>
          <div style="display:grid;gap:10px;">
            <label style="font-size:0.85rem;">문의 유형</label>
            <select id="inquiryTypeSelect" style="padding:9px;border-radius:8px;border:1px solid var(--border);background:var(--bg);color:var(--text);">
              ${typeOpts}
            </select>
            <label style="font-size:0.85rem;">문의 제목 (선택)</label>
            <input type="text" id="inquiryTitleInput" maxlength="200" placeholder="제목을 입력하지 않으면 유형으로 자동 지정됩니다." style="padding:9px;border-radius:8px;border:1px solid var(--border);background:var(--bg);color:var(--text);" />
            <label style="font-size:0.85rem;">문의 내용</label>
            <textarea id="inquiryContentInput" rows="5" maxlength="5000" required placeholder="문의하실 내용을 자세히 적어주세요." style="padding:10px;border-radius:8px;border:1px solid var(--border);background:var(--bg);color:var(--text);"></textarea>
            <button type="submit" class="submit-button" style="margin-top:4px;">문의 등록</button>
          </div>
        </form>

        <div style="padding:18px;border-radius:12px;border:1px solid var(--border);background:var(--surface);">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <h3>내 / 담당 문의 목록</h3>
            <button type="button" class="header-button" id="refreshSupportListBtn">새로고침</button>
          </div>
          <div id="supportInquiryList" style="max-height:240px;overflow-y:auto;margin-bottom:14px;">불러오는 중...</div>

          <div id="supportChatBox" hidden style="border-top:1px solid var(--border);padding-top:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
              <strong id="supportChatTitle">채팅방</strong>
              <div id="supportChatActions" style="display:flex;gap:6px;flex-wrap:wrap;"></div>
            </div>
            <div id="supportChatMessages" style="max-height:220px;overflow-y:auto;padding:8px;border-radius:8px;background:var(--bg);margin-bottom:8px;"></div>
            <form id="supportChatForm" style="display:flex;gap:8px;">
              <input type="text" id="supportChatInput" placeholder="메시지를 입력하세요" maxlength="4000" style="flex:1;padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg);color:var(--text);" />
              <button type="submit" class="header-button">전송</button>
            </form>
          </div>
        </div>
      </div>
    `;

    document.getElementById("newInquiryForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const inquiryType = document.getElementById("inquiryTypeSelect")?.value;
        const title = String(document.getElementById("inquiryTitleInput")?.value || "").trim();
        const content = String(document.getElementById("inquiryContentInput")?.value || "").trim();
        const res = await apiFetch("/api/inquiries", {
          method: "POST",
          body: { inquiryType, title, content }
        });
        document.getElementById("inquiryTitleInput").value = "";
        document.getElementById("inquiryContentInput").value = "";
        await loadSupportInquiries(res.inquiry?.id || null);
        await renderInquiryDrawer(
          document.querySelector("#inquiryTypeTabs button.active")?.getAttribute("data-type") || "ALL"
        );
      } catch (err) {
        alert(err.message);
      }
    });

    document.getElementById("refreshSupportListBtn")?.addEventListener("click", () => {
      loadSupportInquiries(state.selectedInquiryId);
    });

    document.getElementById("supportChatForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!state.selectedInquiryId) return;
      const input = document.getElementById("supportChatInput");
      const message = String(input?.value || "").trim();
      if (!message) return;
      try {
        await apiFetch(`/api/inquiries/${encodeURIComponent(state.selectedInquiryId)}/messages`, {
          method: "POST",
          body: { message }
        });
        input.value = "";
        await loadInquiryChat(state.selectedInquiryId);
      } catch (err) {
        alert(err.message);
      }
    });

    await loadSupportInquiries();
    await renderInquiryDrawer(
      document.querySelector("#inquiryTypeTabs button.active")?.getAttribute("data-type") || "ALL"
    );
  }

  async function loadSupportInquiries(focusId = null) {
    const listEl = document.getElementById("supportInquiryList");
    if (!listEl) return;

    try {
      const data = await apiFetch("/api/inquiries");
      const items = data.inquiries || [];

      if (items.length === 0) {
        state.selectedInquiryId = null;
        document.getElementById("supportChatBox")?.setAttribute("hidden", "");
        listEl.innerHTML = `<div class="empty-state">표시할 문의가 없습니다.</div>`;
        return;
      }

      listEl.innerHTML = items
        .map(
          (inq) => `
          <div data-open-inquiry="${escapeHtml(inq.id)}" style="padding:10px;border-radius:8px;border:1px solid var(--border);margin-bottom:8px;cursor:pointer;background:${
            state.selectedInquiryId === inq.id ? "rgba(255,255,255,0.06)" : "transparent"
          };">
            <div style="font-weight:700;font-size:0.9rem;">${escapeHtml(inq.displayTitle || inq.title)}</div>
            <div style="font-size:0.76rem;opacity:0.75;margin-top:4px;">
              상태: ${escapeHtml(inq.status)}
              ${inq.primaryHandlerName ? ` · 담당: ${escapeHtml(inq.primaryHandlerName)}` : ""}
              · ${escapeHtml(formatDate(inq.createdAt))}
            </div>
          </div>
        `
        )
        .join("");

      listEl.querySelectorAll("[data-open-inquiry]").forEach((el) => {
        el.addEventListener("click", () => {
          openInquiryChat(el.getAttribute("data-open-inquiry"));
        });
      });

      const targetId = focusId || state.selectedInquiryId || items[0].id;
      if (targetId) {
        await openInquiryChat(targetId);
      }
    } catch (err) {
      listEl.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
    }
  }

  async function openInquiryChat(inquiryId) {
    stopChatPolling();
    state.selectedInquiryId = inquiryId;

    const chatBox = document.getElementById("supportChatBox");
    const titleEl = document.getElementById("supportChatTitle");
    const actionsEl = document.getElementById("supportChatActions");
    const inputEl = document.getElementById("supportChatInput");
    if (!chatBox) return;

    try {
      const detail = await apiFetch(`/api/inquiries/${encodeURIComponent(inquiryId)}`);
      const inq = detail.inquiry;
      chatBox.hidden = false;
      if (titleEl) titleEl.textContent = inq.displayTitle || inq.title;
      if (inputEl) inputEl.disabled = !inq.canSpeakChat || inq.status === "ARCHIVED";

      if (actionsEl) {
        const btns = [];
        if (isStaff(state.user) && !inq.primaryHandlerId && inq.status !== "ARCHIVED") {
          btns.push(`<button type="button" class="header-button" id="claimInquiryBtn">담당하기</button>`);
        }
        if (isManagerUser(state.user) && inq.primaryHandlerId === state.user.id && inq.status !== "ARCHIVED") {
          btns.push(`<button type="button" class="header-button" id="callGmBtn">GM 호출</button>`);
        }
        if (isGMUser(state.user) && inq.status !== "ARCHIVED") {
          btns.push(`<button type="button" class="header-button" id="completeInquiryBtn">처리완료</button>`);
        }
        actionsEl.innerHTML = btns.join("");

        document.getElementById("claimInquiryBtn")?.addEventListener("click", async () => {
          try {
            await apiFetch(`/api/inquiries/${encodeURIComponent(inquiryId)}/claim`, { method: "POST" });
            await loadSupportInquiries(inquiryId);
          } catch (err) {
            alert(err.message);
          }
        });

        document.getElementById("callGmBtn")?.addEventListener("click", async () => {
          try {
            await apiFetch(`/api/inquiries/${encodeURIComponent(inquiryId)}/call-gm`, {
              method: "POST",
              body: {}
            });
            alert("GM에게 지원 요청을 보냈습니다.");
          } catch (err) {
            alert(err.message);
          }
        });

        document.getElementById("completeInquiryBtn")?.addEventListener("click", async () => {
          if (!confirm("문의를 처리 완료하고 비공개 기록지로 이관하시겠습니까?")) return;
          try {
            const res = await apiFetch(`/api/inquiries/${encodeURIComponent(inquiryId)}/complete`, {
              method: "POST"
            });
            alert(`처리 완료되었습니다. (기록번호: ${res.archiveNumber || "-"})`);
            state.selectedInquiryId = null;
            await loadSupportInquiries(null);
          } catch (err) {
            alert(err.message);
          }
        });
      }

      await loadInquiryChat(inquiryId);

      state.chatTimer = setInterval(() => {
        if (state.currentView === "support" && state.selectedInquiryId === inquiryId) {
          loadInquiryChat(inquiryId);
        }
      }, 4000);
    } catch (err) {
      alert(err.message);
    }
  }

  async function loadInquiryChat(inquiryId) {
    const msgsEl = document.getElementById("supportChatMessages");
    if (!msgsEl) return;

    try {
      const data = await apiFetch(`/api/inquiries/${encodeURIComponent(inquiryId)}/messages`);
      const messages = data.messages || [];
      if (messages.length === 0) {
        msgsEl.innerHTML = `<div style="opacity:0.65;font-size:0.84rem;">대화 내역이 없습니다.</div>`;
        return;
      }

      msgsEl.innerHTML = messages
        .map(
          (m) => `
          <div style="margin-bottom:8px;font-size:0.86rem;">
            <strong>${escapeHtml(m.senderNickname)}</strong>
            <span style="font-size:0.74rem;opacity:0.7;">[${escapeHtml(m.senderRole)}]</span>
            <span style="font-size:0.72rem;opacity:0.6;">· ${escapeHtml(formatDate(m.createdAt))}</span>
            <div style="margin-top:2px;">${escapeHtml(m.message)}</div>
          </div>
        `
        )
        .join("");
      msgsEl.scrollTop = msgsEl.scrollHeight;
    } catch {
      msgsEl.innerHTML = `<div style="opacity:0.65;font-size:0.84rem;">메시지를 불러오지 못했습니다.</div>`;
    }
  }

  /* =========================
     INQUIRY DRAWER
  ========================= */

  async function renderInquiryDrawer(filterType = "ALL") {
    const listEl = document.getElementById("inquiryDrawerList");
    const badgeEl = document.getElementById("inquiryDrawerCountBadge");
    if (!listEl) return;

    if (!state.user) {
      if (badgeEl) badgeEl.hidden = true;
      listEl.innerHTML = `<div class="empty-state">로그인 후 접근 가능한 문의 목록을 확인할 수 있습니다.</div>`;
      return;
    }

    try {
      const query = filterType && filterType !== "ALL" ? `?type=${encodeURIComponent(filterType)}` : "";
      const data = await apiFetch(`/api/inquiries${query}`);
      const list = data.inquiries || [];

      if (badgeEl) {
        badgeEl.textContent = String(list.length);
        badgeEl.hidden = list.length === 0;
      }

      if (list.length === 0) {
        listEl.innerHTML = `<div class="empty-state">해당 유형의 문의가 없습니다.</div>`;
        return;
      }

      listEl.innerHTML = list
        .map(
          (inq) => `
          <div class="drawer-inquiry-item" data-drawer-inquiry="${escapeHtml(inq.id)}" style="padding:12px;border-radius:10px;border:1px solid var(--border);margin-bottom:10px;cursor:pointer;">
            <div style="font-weight:700;font-size:0.88rem;">${escapeHtml(inq.displayTitle || inq.title)}</div>
            <div style="font-size:0.75rem;opacity:0.75;margin-top:4px;">${escapeHtml(inq.status)} · ${escapeHtml(formatDate(inq.createdAt))}</div>
          </div>
        `
        )
        .join("");

      listEl.querySelectorAll("[data-drawer-inquiry]").forEach((el) => {
        el.addEventListener("click", async () => {
          const id = el.getAttribute("data-drawer-inquiry");
          if (typeof window.closeInquiryDrawer === "function") window.closeInquiryDrawer();
          await navigateTo("support");
          await openInquiryChat(id);
        });
      });
    } catch {
      listEl.innerHTML = `<div class="empty-state">문의 목록을 불러오지 못했습니다.</div>`;
    }
  }

  /* =========================
     STAFF GUIDE VIEW
  ========================= */

  async function renderStaffGuideView() {
    const blocked = document.getElementById("spaGuideBlocked");
    const content = document.getElementById("spaGuideContent");
    if (!blocked || !content) return;

    if (!canAccessGuide(state.user)) {
      blocked.hidden = false;
      content.hidden = true;
      return;
    }

    blocked.hidden = true;
    content.hidden = false;

    try {
      const data = await apiFetch("/api/staff-guides");
      const guides = data.guides || [];
      const canWrite = Boolean(data.canWrite);

      content.innerHTML = `
        ${
          canWrite
            ? `
          <form id="staffGuideCreateForm" style="padding:18px;border-radius:12px;border:1px solid var(--border);background:var(--surface);margin-bottom:18px;">
            <h3 style="margin-bottom:10px;">새 안내 지침 등록</h3>
            <div style="display:grid;gap:10px;">
              <input type="text" id="guideTitleInput" placeholder="지침 제목" maxlength="200" required style="padding:9px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg);color:var(--text);" />
              <textarea id="guideContentInput" rows="4" placeholder="지침 내용을 입력하세요" required style="padding:9px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg);color:var(--text);"></textarea>
              <button type="submit" class="submit-button" style="width:auto;margin-top:0;padding:9px 18px;">등록</button>
            </div>
          </form>
        `
            : ""
        }
        ${
          guides.length === 0
            ? `<div class="empty-state">등록된 안내 지침이 없습니다.</div>`
            : guides
                .map(
                  (g) => `
              <article style="padding:18px;border-radius:12px;border:1px solid var(--border);background:var(--surface);margin-bottom:12px;">
                <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
                  <strong>${escapeHtml(g.title)}</strong>
                  <span style="font-size:0.78rem;opacity:0.75;">${escapeHtml(g.authorName)} · ${escapeHtml(formatDate(g.createdAt))}</span>
                </div>
                <div style="white-space:pre-line;line-height:1.6;margin-bottom:10px;">${escapeHtml(g.content)}</div>
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                  <span style="font-size:0.78rem;opacity:0.75;">확인 인원: ${(g.readers || []).length}명</span>
                  ${
                    g.hasReadByMe
                      ? `<span style="font-size:0.78rem;color:var(--accent);">✓ 확인 완료</span>`
                      : `<button type="button" class="header-button" data-guide-read="${escapeHtml(g.id)}">지침 확인</button>`
                  }
                </div>
              </article>
            `
                )
                .join("")
        }
      `;

      document.getElementById("staffGuideCreateForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          await apiFetch("/api/staff-guides", {
            method: "POST",
            body: {
              title: document.getElementById("guideTitleInput")?.value,
              content: document.getElementById("guideContentInput")?.value
            }
          });
          await renderStaffGuideView();
        } catch (err) {
          alert(err.message);
        }
      });

      content.querySelectorAll("[data-guide-read]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          try {
            await apiFetch(`/api/staff-guides/${encodeURIComponent(btn.getAttribute("data-guide-read"))}/read`, {
              method: "POST"
            });
            await renderStaffGuideView();
          } catch (err) {
            alert(err.message);
          }
        });
      });
    } catch (err) {
      content.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
    }
  }

  /* =========================
     ADMIN VIEW (ARCHIVES & STATS)
  ========================= */

  async function renderAdminView() {
    const blocked = document.getElementById("spaAdminBlocked");
    const content = document.getElementById("spaAdminContent");
    if (!blocked || !content) return;

    if (!isGMUser(state.user)) {
      blocked.hidden = false;
      content.hidden = true;
      return;
    }

    blocked.hidden = true;
    content.hidden = false;
    content.innerHTML = `<div class="empty-state">운영진 데이터를 불러오는 중입니다...</div>`;

    try {
      const [archivesRes, statsRes] = await Promise.all([
        apiFetch("/api/archives"),
        apiFetch("/api/stats/monthly")
      ]);

      const archives = archivesRes.archives || [];
      const statsItems = statsRes.items || [];

      content.innerHTML = `
        <div style="display:grid;gap:20px;">
          <section style="padding:18px;border-radius:12px;border:1px solid var(--border);background:var(--surface);">
            <h3 style="margin-bottom:12px;">월별 응대 실적 (${escapeHtml(statsRes.yearMonth || "")})</h3>
            ${
              statsItems.length === 0
                ? `<div class="empty-state">응대 실적 데이터가 없습니다.</div>`
                : `
              <div style="display:grid;gap:8px;">
                ${statsItems
                  .map(
                    (s) => `
                  <div style="display:flex;justify-content:space-between;padding:8px 10px;border-radius:8px;background:var(--bg);">
                    <span>${escapeHtml(s.operatorName)} (${escapeHtml(s.gamertag || "-")})</span>
                    <strong>${escapeHtml(String(s.totalCount ?? s.handledCount ?? 0))}건</strong>
                  </div>
                `
                  )
                  .join("")}
              </div>
            `
            }
          </section>

          <section style="padding:18px;border-radius:12px;border:1px solid var(--border);background:var(--surface);">
            <h3 style="margin-bottom:12px;">비공개 문의 기록지 (${archives.length}건)</h3>
            ${
              archives.length === 0
                ? `<div class="empty-state">보관된 비공개 기록지가 없습니다.</div>`
                : `
              <div style="display:grid;gap:10px;">
                ${archives
                  .map(
                    (a) => `
                  <div data-archive-id="${escapeHtml(a.id)}" style="padding:12px;border-radius:8px;border:1px solid var(--border);background:var(--bg);cursor:pointer;">
                    <div style="font-weight:700;">[${escapeHtml(a.archiveNumber)}] ${escapeHtml(a.title)}</div>
                    <div style="font-size:0.78rem;opacity:0.75;margin-top:4px;">
                      작성자: ${escapeHtml(a.authorGamertag)} · 처리자: ${escapeHtml(a.handledByNames || a.completedByName)} · ${escapeHtml(formatDate(a.completedAt))}
                    </div>
                  </div>
                `
                  )
                  .join("")}
              </div>
              <div id="archiveDetailPanel" hidden style="margin-top:14px;padding:14px;border-radius:10px;border:1px solid var(--border);background:var(--bg);"></div>
            `
            }
          </section>
        </div>
      `;

      content.querySelectorAll("[data-archive-id]").forEach((card) => {
        card.addEventListener("click", async () => {
          const aid = card.getAttribute("data-archive-id");
          const panel = document.getElementById("archiveDetailPanel");
          if (!panel || !aid) return;
          try {
            panel.hidden = false;
            panel.innerHTML = `<div style="font-size:0.84rem;opacity:0.75;">기록지 상세를 불러오는 중...</div>`;
            const res = await apiFetch(`/api/archives/${encodeURIComponent(aid)}`);
            const arc = res.archive || {};
            const msgs = Array.isArray(arc.messages) ? arc.messages : [];
            panel.innerHTML = `
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
                <strong>[${escapeHtml(arc.archiveNumber)}] ${escapeHtml(arc.title)}</strong>
                <button type="button" class="header-button" id="closeArchiveDetailBtn">닫기</button>
              </div>
              <div style="font-size:0.8rem;opacity:0.8;margin-bottom:10px;">
                작성자: ${escapeHtml(arc.authorGamertag || "-")} · 유형: ${escapeHtml(arc.inquiryType || "-")} · 처리자: ${escapeHtml(arc.handledByNames || arc.completedByName || "-")}
              </div>
              <div style="white-space:pre-line;font-size:0.86rem;line-height:1.6;padding:10px;border-radius:8px;background:var(--surface);margin-bottom:10px;">${escapeHtml(arc.content || "")}</div>
              <div style="font-size:0.82rem;font-weight:700;margin-bottom:6px;">대화 로그 (${msgs.length}건)</div>
              <div style="max-height:200px;overflow-y:auto;display:grid;gap:6px;">
                ${
                  msgs.length === 0
                    ? `<div style="font-size:0.8rem;opacity:0.65;">저장된 대화가 없습니다.</div>`
                    : msgs
                        .map(
                          (m) => `
                      <div style="font-size:0.82rem;padding:6px 8px;border-radius:6px;background:var(--surface);">
                        <strong>${escapeHtml(m.senderNickname || m.sender_nickname || "")}</strong>
                        <span style="font-size:0.72rem;opacity:0.65;">· ${escapeHtml(formatDate(m.createdAt || m.created_at))}</span>
                        <div>${escapeHtml(m.message || "")}</div>
                      </div>
                    `
                        )
                        .join("")
                }
              </div>
            `;
            document.getElementById("closeArchiveDetailBtn")?.addEventListener("click", () => {
              panel.hidden = true;
              panel.innerHTML = "";
            });
          } catch (err) {
            alert(err.message);
          }
        });
      });
    } catch (err) {
      content.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
    }
  }

  /* =========================
     INITIALIZATION & EVENTS
  ========================= */

  function bindGlobalEvents() {
    document.addEventListener("click", (e) => {
      const navLink = e.target.closest("[data-spa-view]");
      if (navLink) {
        const view = navLink.getAttribute("data-spa-view");
        if (VALID_VIEWS.has(view)) {
          e.preventDefault();
          navigateTo(view, true);
        }
      }
    });

    document.getElementById("inquiryTypeTabs")?.addEventListener("click", (e) => {
      const tabBtn = e.target.closest("button[data-type]");
      if (!tabBtn) return;
      document.querySelectorAll("#inquiryTypeTabs button").forEach((b) => b.classList.remove("active"));
      tabBtn.classList.add("active");
      renderInquiryDrawer(tabBtn.getAttribute("data-type"));
    });

    document.getElementById("openInquiryDrawerBtn")?.addEventListener("click", () => {
      renderInquiryDrawer(
        document.querySelector("#inquiryTypeTabs button.active")?.getAttribute("data-type") || "ALL"
      );
    });

    window.addEventListener("popstate", () => {
      navigateTo(getViewFromHash(), false);
    });

    window.addEventListener("seleria:auth-changed", async () => {
      await refreshCurrentUser();
      await renderInquiryDrawer(
        document.querySelector("#inquiryTypeTabs button.active")?.getAttribute("data-type") || "ALL"
      );
    });
  }

  window.spaNavigate = (view) => navigateTo(view, true);

  document.addEventListener("DOMContentLoaded", async () => {
    bindGlobalEvents();
    await refreshCurrentUser();
    await renderInquiryDrawer();
    await navigateTo(getViewFromHash(), false);
  });
})();
