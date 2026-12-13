/* =========================================================
   SELERIA FARM — UNIFIED SPA ROUTER (js/spa-router.js)
========================================================= */
(function () {
  const SPA_VIEWS = ['home', 'notices', 'support', 'events', 'community', 'guide', 'staff-guide', 'admin'];
  let activeView = 'home';
  let hasCheckedInitialNoticeAlert = false;

  document.addEventListener('DOMContentLoaded', () => {
    bindSpaNavigation();
    bindMainJsHooks();
    const initialHash = window.location.hash.replace('#', '');
    const startView = SPA_VIEWS.includes(initialHash) ? initialHash : 'home';
    switchSpaView(startView, false);
  });

  window.addEventListener('hashchange', () => {
    const hash = window.location.hash.replace('#', '');
    if (SPA_VIEWS.includes(hash) && hash !== activeView) {
      switchSpaView(hash, false);
    }
  });

  function bindSpaNavigation() {
    document.addEventListener('click', (e) => {
      const trigger = e.target.closest('[data-spa-view]');
      if (!trigger) return;
      e.preventDefault();
      const targetView = trigger.dataset.spaView;
      if (SPA_VIEWS.includes(targetView)) {
        document.getElementById('mainNav')?.classList.remove('active');
        switchSpaView(targetView, true);
      }
    });

    const supportBtn = document.getElementById('supportBtn');
    if (supportBtn) {
      supportBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        switchSpaView('support', true);
      }, true);
    }
  }

  function bindMainJsHooks() {
    if (typeof window.updateAuthUI === 'function') {
      const origUpdate = window.updateAuthUI;
      window.updateAuthUI = function () {
        origUpdate.apply(this, arguments);
        syncActiveSpaView();
      };
    }
  }

  window.switchSpaView = function (viewName, pushHash = true) {
    if (!SPA_VIEWS.includes(viewName)) viewName = 'home';
    activeView = viewName;

    SPA_VIEWS.forEach((v) => {
      const el = document.getElementById(`view-${v}`);
      if (el) el.hidden = v !== viewName;
    });

    document.querySelectorAll('#mainNav a[data-spa-view]').forEach((a) => {
      a.classList.toggle('active', a.dataset.spaView === viewName);
    });

    if (pushHash && window.location.hash !== `#${viewName}`) {
      history.replaceState(null, '', `#${viewName}`);
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
    syncActiveSpaView();
  };

  async function syncActiveSpaView() {
    if (activeView === 'home') await renderHomeNoticePreview();
    else if (activeView === 'notices') await renderRichCafeBoard('notice', 'spaNoticeRoot');
    else if (activeView === 'events') await renderRichCafeBoard('event', 'spaEventRoot');
    else if (activeView === 'community') await renderRichCafeBoard('community', 'spaCommunityRoot');
    else if (activeView === 'support') await renderSpaSupport('spaSupportRoot');
    else if (activeView === 'staff-guide') await renderSpaStaffGuide();
    else if (activeView === 'admin') await renderSpaAdmin();
  }

  function getUserSafe() {
    return typeof currentUser !== 'undefined' ? currentUser : null;
  }

  function isStaffSafe(user) {
    if (!user) return false;
    const role = (user.role || '').toUpperCase();
    return role === 'MANAGER' || role === 'GM' || Boolean(user.isMasterGM);
  }

  function isMasterSafe(user) {
    if (!user) return false;
    return Boolean(user.isMasterGM) || String(user.username || '').toLowerCase() === 'hwarin1824';
  }

  function makeEl(tag, styles, text) {
    const el = document.createElement(tag);
    if (styles) el.style.cssText = styles;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function stripHtmlToText(rawHtml) {
    const div = document.createElement('div');
    div.innerHTML = String(rawHtml || '');
    return (div.textContent || div.innerText || '').trim();
  }

  /* =========================
     01. HOME NOTICE PREVIEW
  ========================= */
  async function renderHomeNoticePreview() {
    const container = document.getElementById('homeNoticePreviewList');
    if (!container) return;
    try {
      const data = await apiRequest('/notices', { method: 'GET' });
      const allPosts = Array.isArray(data.posts) ? data.posts : [];

      if (!hasCheckedInitialNoticeAlert && allPosts.length > 0 && typeof window.checkNoticeBannerAlerts === 'function') {
        hasCheckedInitialNoticeAlert = true;
        window.checkNoticeBannerAlerts(allPosts);
      }

      const list = allPosts.slice(0, 3);
      if (list.length === 0) {
        container.innerHTML = '<div class="empty-state">등록된 공지사항이 없습니다.</div>';
        return;
      }
      container.innerHTML = '';
      list.forEach((n) => {
        const card = makeEl('div', 'padding:1.25rem 1.5rem;');
        card.className = 'content-card clickable-card';
        card.dataset.spaView = 'notices';
        const top = makeEl('div', 'display:flex;justify-content:space-between;margin-bottom:4px;');
        top.appendChild(makeEl('span', 'font-size:0.74rem;font-weight:700;color:var(--accent);', `[${n.categoryLabel}]`));
        top.appendChild(makeEl('small', 'font-size:0.72rem;color:var(--text-muted);', formatDate(n.publishedAt)));
        card.appendChild(top);
        card.appendChild(makeEl('h3', 'margin:0.2rem 0;font-size:1rem;', n.title));
        card.appendChild(makeEl('p', 'font-size:0.84rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;', stripHtmlToText(n.content)));
        container.appendChild(card);
      });
    } catch (err) {
      container.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
    }
  }

  /* =========================
     02. STAFF GUIDE (GUIDE 안내 지침 + 읽음 확인)
  ========================= */
  let staffGuideTab = 'list';

  async function renderSpaStaffGuide() {
    const user = getUserSafe();
    const role = (user?.role || '').toUpperCase();
    const allowed = Boolean(user && (role === 'GUIDE' || role === 'MANAGER' || role === 'GM' || isMasterSafe(user)));
    const canWrite = isStaffSafe(user);

    const subEl = document.getElementById('spaGuideSubtitle');
    const blockEl = document.getElementById('spaGuideBlocked');
    const contentEl = document.getElementById('spaGuideContent');
    if (!subEl || !blockEl || !contentEl) return;

    if (!allowed) {
      subEl.textContent = '접근이 제한된 공간입니다.';
      blockEl.hidden = false;
      contentEl.hidden = true;
      return;
    }

    subEl.textContent = `${user.nickname} (${user.username}) · 등급: ${user.roleName}`;
    blockEl.hidden = true;
    contentEl.hidden = false;
    contentEl.className = 'notice-board-shell';
    contentEl.innerHTML = '';

    const tabRow = makeEl('div', 'display:flex;justify-content:center;gap:10px;margin-bottom:1.5rem;');
    const listTabBtn = makeEl('button', '', '안내 지침 목록');
    listTabBtn.type = 'button';
    listTabBtn.className = `notice-cat-btn ${staffGuideTab === 'list' ? 'active' : ''}`;
    listTabBtn.onclick = () => {
      staffGuideTab = 'list';
      renderSpaStaffGuide();
    };
    tabRow.appendChild(listTabBtn);

    if (canWrite) {
      const writeTabBtn = makeEl('button', '', '+ 새 지침 작성');
      writeTabBtn.type = 'button';
      writeTabBtn.className = `notice-cat-btn ${staffGuideTab === 'write' ? 'active' : ''}`;
      writeTabBtn.onclick = () => {
        staffGuideTab = 'write';
        renderSpaStaffGuide();
      };
      tabRow.appendChild(writeTabBtn);
    }
    contentEl.appendChild(tabRow);

    if (canWrite && staffGuideTab === 'write') {
      const form = makeEl('form', '');
      form.className = 'notice-write-box';

      const formTitle = makeEl('strong', '', 'GUIDE 지침 작성');
      formTitle.id = 'sgFormTitle';
      const editIdInput = makeEl('input', '');
      editIdInput.type = 'hidden';
      editIdInput.id = 'sgEditId';

      const titleInput = makeEl('input', '');
      titleInput.type = 'text';
      titleInput.id = 'sgTitleInput';
      titleInput.placeholder = '지침 제목을 입력하세요 (예: 신규 유저 응대 및 안내 수칙)';
      titleInput.required = true;

      const bodyInput = makeEl('textarea', '');
      bodyInput.id = 'sgContentInput';
      bodyInput.rows = 8;
      bodyInput.placeholder = 'GUIDE에게 전달할 상세 안내 지침 내용을 입력하세요.';
      bodyInput.required = true;

      const btnRow = makeEl('div', 'display:flex;gap:10px;');
      const submitBtn = makeEl('button', 'flex:1;', '등록하기');
      submitBtn.type = 'submit';
      submitBtn.id = 'sgSubmitBtn';
      submitBtn.className = 'submit-button';

      const cancelBtn = makeEl('button', '', '취소');
      cancelBtn.type = 'button';
      cancelBtn.className = 'header-button';
      cancelBtn.onclick = () => {
        staffGuideTab = 'list';
        renderSpaStaffGuide();
      };

      btnRow.append(submitBtn, cancelBtn);
      form.append(formTitle, editIdInput, titleInput, bodyInput, btnRow);

      form.onsubmit = async (e) => {
        e.preventDefault();
        const editId = editIdInput.value;
        try {
          const res = await apiRequest(editId ? `/staff-guides/${encodeURIComponent(editId)}` : '/staff-guides', {
            method: editId ? 'PUT' : 'POST',
            body: JSON.stringify({
              title: titleInput.value.trim(),
              content: bodyInput.value.trim()
            })
          });
          alert(res.message || '저장되었습니다.');
          staffGuideTab = 'list';
          await renderSpaStaffGuide();
        } catch (err) {
          alert(err.message);
        }
      };

      contentEl.appendChild(form);
      return;
    }

    const listWrap = makeEl('div', '');
    listWrap.innerHTML = '<div class="empty-state">GUIDE 안내 지침을 불러오는 중...</div>';
    contentEl.appendChild(listWrap);

    try {
      const data = await apiRequest('/staff-guides', { method: 'GET' });
      const guides = Array.isArray(data.guides) ? data.guides : [];

      if (guides.length === 0) {
        listWrap.innerHTML = '<div class="empty-state">등록된 GUIDE 안내 지침이 없습니다.</div>';
        return;
      }

      listWrap.innerHTML = '';
      guides.forEach((g) => {
        const card = makeEl('div', 'padding:1.5rem;margin-bottom:14px;');
        card.className = 'content-card';

        const top = makeEl('div', 'display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px;flex-wrap:wrap;');
        top.appendChild(makeEl('span', 'font-size:0.76rem;font-weight:700;color:var(--accent);', `작성자: ${g.authorName} (${g.authorRole}) · ${new Date(g.createdAt).toLocaleString('ko-KR')}`));

        if (canWrite) {
          const actBtns = makeEl('div', 'display:flex;gap:6px;');
          const editBtn = makeEl('button', '', '수정');
          editBtn.type = 'button';
          editBtn.className = 'notice-cat-btn';
          editBtn.onclick = async () => {
            staffGuideTab = 'write';
            await renderSpaStaffGuide();
            const titleEl = document.getElementById('sgFormTitle');
            const idEl = document.getElementById('sgEditId');
            const tInp = document.getElementById('sgTitleInput');
            const cInp = document.getElementById('sgContentInput');
            const sBtn = document.getElementById('sgSubmitBtn');
            if (titleEl) titleEl.textContent = 'GUIDE 안내 지침 수정';
            if (idEl) idEl.value = g.id;
            if (tInp) tInp.value = g.title;
            if (cInp) cInp.value = g.content;
            if (sBtn) sBtn.textContent = '수정 완료';
          };

          const delBtn = makeEl('button', 'border-color:var(--danger);color:var(--danger);', '삭제');
          delBtn.type = 'button';
          delBtn.className = 'notice-cat-btn';
          delBtn.onclick = async () => {
            if (!confirm('이 안내 지침을 삭제하시겠습니까?')) return;
            try {
              await apiRequest(`/staff-guides/${encodeURIComponent(g.id)}`, { method: 'DELETE' });
              await renderSpaStaffGuide();
            } catch (err) {
              alert(err.message);
            }
          };
          actBtns.append(editBtn, delBtn);
          top.appendChild(actBtns);
        }

        const titleEl = makeEl('h3', 'font-size:1.12rem;color:var(--text-main);margin-bottom:10px;', g.title);
        const bodyEl = makeEl('div', 'font-size:0.9rem;color:var(--text-sub);white-space:pre-wrap;line-height:1.75;padding-bottom:14px;border-bottom:1px solid var(--card-border);margin-bottom:12px;', g.content);

        const footer = makeEl('div', 'display:flex;flex-direction:column;gap:10px;');
        const readActionRow = makeEl('div', 'display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;');

        const readers = Array.isArray(g.readers) ? g.readers : [];
        const guideReaders = readers.filter((r) => r.role === 'GUIDE');

        readActionRow.appendChild(makeEl('strong', 'font-size:0.8rem;color:var(--accent);', `지침 확인 완료 인원: 총 ${readers.length}명 (GUIDE ${guideReaders.length}명)`));

        const readBtn = makeEl('button', 'padding:6px 16px;border-radius:999px;font-size:0.78rem;font-weight:700;', g.hasReadByMe ? '지침 읽음 확인됨' : '지침을 모두 읽었습니다 (확인 버튼)');
        readBtn.type = 'button';
        readBtn.className = g.hasReadByMe ? 'notice-cat-btn active' : 'submit-button';
        readBtn.style.marginTop = '0';
        readBtn.onclick = async () => {
          try {
            await apiRequest(`/staff-guides/${encodeURIComponent(g.id)}/read`, { method: 'POST' });
            await renderSpaStaffGuide();
          } catch (err) {
            alert(err.message);
          }
        };
        readActionRow.appendChild(readBtn);
        footer.appendChild(readActionRow);

        if (readers.length > 0) {
          const badgeBox = makeEl('div', 'display:flex;flex-wrap:wrap;gap:6px;padding:10px 12px;border-radius:8px;background:var(--surface-elevated);');
          readers.forEach((rd) => {
            const readTime = new Date(rd.readAt).toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
            const tag = makeEl('span', `padding:3px 9px;border-radius:999px;font-size:0.74rem;border:1px solid var(--card-border);background:var(--input-bg);color:${rd.role === 'GUIDE' ? 'var(--success)' : 'var(--text-sub)'};`, `${rd.nickname}(${rd.gamertag}) [${rd.role}] · ${readTime}`);
            badgeBox.appendChild(tag);
          });
          footer.appendChild(badgeBox);
        } else {
          footer.appendChild(makeEl('small', 'font-size:0.75rem;color:var(--text-muted);', '아직 읽음 확인 버튼을 누른 인원이 없습니다.'));
        }

        card.append(top, titleEl, bodyEl, footer);
        listWrap.appendChild(card);
      });
    } catch (err) {
      listWrap.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
    }
  }

  /* =========================
     03. ADMIN DASHBOARD (응대 실적 · 비공개 기록지 · HWARIN1824 전용 모드)
  ========================= */
  let masterOnlyToggleMode = false;

  async function renderSpaAdmin() {
    const user = getUserSafe();
    const master = isMasterSafe(user);
    const isGM = Boolean(user && ((user.role || '').toUpperCase() === 'GM' || master));
    const subEl = document.getElementById('spaAdminSubtitle');
    const blockEl = document.getElementById('spaAdminBlocked');
    const contentEl = document.getElementById('spaAdminContent');
    if (!subEl || !blockEl || !contentEl) return;

    if (!isGM) {
      subEl.textContent = '접근이 제한된 공간입니다.';
      blockEl.hidden = false;
      contentEl.hidden = true;
      return;
    }

    subEl.textContent = `${user.nickname} (${user.username}) · 등급: ${user.roleName}`;
    blockEl.hidden = true;
    contentEl.hidden = false;
    contentEl.innerHTML = '';

    if (master) {
      const toggleBar = makeEl('div', 'display:flex;justify-content:space-between;align-items:center;padding:12px 16px;margin-bottom:1.5rem;border-radius:12px;background:var(--surface-elevated);border:1px solid var(--accent);flex-wrap:wrap;gap:10px;');
      const labelWrap = makeEl('div', 'display:flex;flex-direction:column;');
      labelWrap.append(
        makeEl('strong', 'font-size:0.86rem;color:var(--accent);', masterOnlyToggleMode ? '최초 관리자(HWARIN1824) 전용 열람 모드 ON' : '일반 GM 공용 보기 모드'),
        makeEl('small', 'font-size:0.74rem;color:var(--text-muted);', masterOnlyToggleMode ? '감사 로그 · 1년 누적 실적표 · 퇴사/변경자 내역 · 캐시 선택 삭제 · 영구삭제 권한이 활성화되었습니다.' : '전용 토글을 켜면 감사 로그, 1년 누적 실적표, 전직 운영진 기록이 표시됩니다.')
      );

      const actionGroup = makeEl('div', 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;');

      const cacheBtn = makeEl('button', 'padding:7px 14px;border-radius:999px;font-size:0.78rem;font-weight:700;border:1px solid var(--danger);background:transparent;color:var(--danger);', '캐시 선택 삭제');
      cacheBtn.type = 'button';
      cacheBtn.onclick = () => {
        if (typeof window.openMasterGmCacheClearModal === 'function') {
          window.openMasterGmCacheClearModal();
        }
      };

      const toggleBtn = makeEl('button', 'padding:7px 16px;border-radius:999px;font-size:0.78rem;font-weight:700;', masterOnlyToggleMode ? '전용 모드 끄기' : 'HWARIN1824 전용 모드 켜기');
      toggleBtn.type = 'button';
      toggleBtn.className = masterOnlyToggleMode ? 'notice-cat-btn' : 'submit-button';
      toggleBtn.style.marginTop = '0';
      toggleBtn.onclick = () => {
        masterOnlyToggleMode = !masterOnlyToggleMode;
        renderSpaAdmin();
      };

      actionGroup.append(cacheBtn, toggleBtn);
      toggleBar.append(labelWrap, actionGroup);
      contentEl.appendChild(toggleBar);
    }

    if (isGM || user.canViewStats) {
      const statsSec = makeEl('div', 'margin-bottom:2.2rem;');
      const now = new Date();
      const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const defaultYear = String(now.getFullYear());

      const toolbar = makeEl('div', 'display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;');
      toolbar.className = 'notice-toolbar';
      const showAnnualTable = master && masterOnlyToggleMode;
      toolbar.appendChild(makeEl('strong', '', showAnnualTable ? '연간(1~12월) 전체 운영진 누적 실적표 (전직자 포함)' : 'MANAGER 월별 응대 실적'));

      const ctrl = makeEl('div', 'display:flex;align-items:center;gap:8px;');
      const dateInput = makeEl('input', 'padding:6px 10px;border-radius:6px;border:1px solid var(--card-border);background:var(--input-bg);color:var(--text-main);font-size:0.82rem;');
      if (showAnnualTable) {
        dateInput.type = 'number';
        dateInput.min = '2024';
        dateInput.max = '2099';
        dateInput.value = defaultYear;
        dateInput.style.width = '96px';
      } else {
        dateInput.type = 'month';
        dateInput.value = defaultMonth;
      }

      const loadStatsBtn = makeEl('button', '', '조회');
      loadStatsBtn.type = 'button';
      loadStatsBtn.className = 'notice-cat-btn';
      ctrl.append(dateInput, loadStatsBtn);
      toolbar.appendChild(ctrl);

      const statsContainer = makeEl('div', '');
      statsSec.append(toolbar, statsContainer);
      contentEl.appendChild(statsSec);

      const fetchAndDrawStats = async () => {
        statsContainer.innerHTML = '<div class="empty-state">실적 데이터를 불러오는 중...</div>';
        try {
          const query = showAnnualTable
            ? `/stats/monthly?year=${encodeURIComponent(dateInput.value)}&month=${encodeURIComponent(`${dateInput.value}-01`)}`
            : `/stats/monthly?month=${encodeURIComponent(dateInput.value)}`;
          const res = await apiRequest(query, { method: 'GET' });
          const items = Array.isArray(res.items) ? res.items : [];

          if (items.length === 0) {
            statsContainer.innerHTML = '<div class="empty-state">표시할 응대 실적이 없습니다.</div>';
            return;
          }

          if (showAnnualTable) {
            const tableWrap = makeEl('div', 'overflow-x:auto;border-radius:12px;border:1px solid var(--card-border);background:var(--card-bg);');
            const table = makeEl('table', 'width:100%;border-collapse:collapse;font-size:0.8rem;text-align:center;min-width:760px;');

            const thead = document.createElement('thead');
            const headRow = makeEl('tr', 'background:var(--surface-elevated);border-bottom:1px solid var(--card-border);color:var(--accent);');
            ['운영진 (게이머태그)', '구분', '1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월', '연간누계'].forEach((h) => {
              headRow.appendChild(makeEl('th', 'padding:10px 6px;font-weight:700;white-space:nowrap;', h));
            });
            thead.appendChild(headRow);
            table.appendChild(thead);

            const tbody = document.createElement('tbody');
            items.forEach((row) => {
              const tr = makeEl('tr', 'border-bottom:1px solid var(--card-border);');
              if (row.isFormer) tr.style.background = 'rgba(232, 165, 184, 0.08)';

              const nameTd = makeEl('td', 'padding:9px 10px;text-align:left;font-weight:600;white-space:nowrap;', `${row.operatorName} (${row.gamertag})`);
              const roleTd = makeEl('td', `padding:9px 6px;font-size:0.72rem;font-weight:700;color:${row.isFormer ? 'var(--danger)' : 'var(--accent)'};white-space:nowrap;`, row.roleLabel || row.role);
              tr.append(nameTd, roleTd);

              (row.months || Array(12).fill(0)).forEach((cnt) => {
                tr.appendChild(makeEl('td', `padding:9px 4px;color:${cnt > 0 ? 'var(--text-main)' : 'var(--text-muted)'};`, cnt > 0 ? `${cnt}` : '-'));
              });

              tr.appendChild(makeEl('td', 'padding:9px 8px;font-weight:700;color:var(--success);', `${row.totalCount || 0}건`));
              tbody.appendChild(tr);
            });
            table.appendChild(tbody);
            tableWrap.appendChild(table);
            statsContainer.innerHTML = '';
            statsContainer.appendChild(tableWrap);
            return;
          }

          const grid = makeEl('div', 'display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;');
          items.forEach((st) => {
            const card = makeEl('div', 'padding:1.2rem;display:flex;flex-direction:column;gap:4px;');
            card.className = 'content-card';
            card.append(
              makeEl('span', 'font-size:0.72rem;font-weight:700;color:var(--accent);', `MANAGER · ${st.yearMonth}`),
              makeEl('h4', 'font-size:0.98rem;color:var(--text-main);', `${st.operatorName} (${st.gamertag})`),
              makeEl('strong', 'font-size:1.25rem;color:var(--success);margin-top:4px;', `처리 완료: ${st.handledCount}건`)
            );
            grid.appendChild(card);
          });
          statsContainer.innerHTML = '';
          statsContainer.appendChild(grid);
        } catch (err) {
          statsContainer.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
        }
      };

      loadStatsBtn.onclick = fetchAndDrawStats;
      await fetchAndDrawStats();
    }

    if (isGM) {
      const archiveSec = makeEl('div', 'margin-bottom:2.2rem;');
      const toolbar = makeEl('div', 'display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;');
      toolbar.className = 'notice-toolbar';
      toolbar.appendChild(makeEl('strong', '', '문의 대응 기록지'));
      const refreshArchBtn = makeEl('button', '', '새로고침');
      refreshArchBtn.type = 'button';
      refreshArchBtn.className = 'notice-cat-btn';
      toolbar.appendChild(refreshArchBtn);

      let selectedArcType = 'ALL';
      const arcTabsRow = makeEl('div', 'display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;');
      const arcTypes = [
        { k: 'ALL', l: '전체' },
        { k: 'ETC', l: '기타' },
        { k: 'RECOVERY', l: '복구' },
        { k: 'EVENT', l: '이벤트' },
        { k: 'NOTICE', l: '공지' },
        { k: 'BUG', l: '버그' },
        { k: 'CASH', l: '캐시' }
      ];

      const archListBox = makeEl('div', '');
      archiveSec.append(toolbar, arcTabsRow, archListBox);
      contentEl.appendChild(archiveSec);

      let allArchivesCache = [];

      const renderArchiveCards = () => {
        const filtered = allArchivesCache.filter((a) => selectedArcType === 'ALL' || a.inquiryType === selectedArcType);
        if (filtered.length === 0) {
          archListBox.innerHTML = '<div class="empty-state">해당 섹션에 보관된 비공개 기록지가 없습니다.</div>';
          return;
        }
        archListBox.innerHTML = '';
        filtered.forEach((arc) => {
          const card = makeEl('div', 'padding:1rem 1.25rem;margin-bottom:10px;cursor:pointer;');
          card.className = 'content-card';

          const top = makeEl('div', 'display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;gap:8px;flex-wrap:wrap;');
          top.appendChild(makeEl('span', 'font-size:0.74rem;font-weight:700;color:var(--accent);', `[${arc.archiveNumber}] · ${arc.inquiryTypeLabel}`));

          const right = makeEl('div', 'display:flex;align-items:center;gap:8px;');
          right.appendChild(makeEl('small', 'font-size:0.72rem;color:var(--text-muted);', `처리자: ${arc.completedByName} · ${new Date(arc.completedAt).toLocaleString('ko-KR')}`));

          if (master && masterOnlyToggleMode) {
            const delBtn = makeEl('button', 'border:1px solid var(--danger);background:transparent;color:var(--danger);border-radius:6px;padding:2px 8px;font-size:0.72rem;', '영구삭제');
            delBtn.type = 'button';
            delBtn.onclick = async (e) => {
              e.stopPropagation();
              if (!confirm(`기록지 [${arc.archiveNumber}]를 영구 삭제하시겠습니까?`)) return;
              try {
                await apiRequest(`/archives/${encodeURIComponent(arc.archiveNumber)}`, { method: 'DELETE' });
                await fetchAndDrawArchives();
              } catch (err) {
                alert(err.message);
              }
            };
            right.appendChild(delBtn);
          }

          top.appendChild(right);
          const titleEl = makeEl('h4', 'font-size:0.95rem;color:var(--text-main);margin-bottom:4px;', `${arc.title} (${arc.authorGamertag})`);
          const detailBox = makeEl('div', 'margin-top:10px;padding-top:10px;border-top:1px solid var(--card-border);');
          detailBox.hidden = true;

          const msgs = Array.isArray(arc.messages) ? arc.messages : [];
          if (msgs.length === 0) {
            detailBox.appendChild(makeEl('p', 'font-size:0.84rem;color:var(--text-sub);white-space:pre-wrap;', arc.content || ''));
          } else {
            msgs.forEach((m) => {
              const mRow = makeEl('div', 'padding:8px 12px;border-radius:8px;background:var(--surface-elevated);margin-bottom:6px;font-size:0.82rem;');
              mRow.append(
                makeEl('strong', 'color:var(--accent);display:block;margin-bottom:2px;', `${m.sender_nickname || m.senderNickname} (${m.sender_role || m.senderRole}) · ${new Date(m.created_at || m.createdAt).toLocaleString('ko-KR')}`),
                makeEl('div', 'color:var(--text-main);white-space:pre-wrap;', m.message || '')
              );
              detailBox.appendChild(mRow);
            });
          }

          card.onclick = () => { detailBox.hidden = !detailBox.hidden; };
          card.append(top, titleEl, makeEl('small', 'font-size:0.72rem;color:var(--accent);', '클릭하여 대응 내역 펼치기/접기'), detailBox);
          archListBox.appendChild(card);
        });
      };

      const drawArcTabs = () => {
        arcTabsRow.innerHTML = '';
        arcTypes.forEach((t) => {
          const btn = makeEl('button', '', t.l);
          btn.type = 'button';
          btn.className = `notice-cat-btn ${selectedArcType === t.k ? 'active' : ''}`;
          btn.onclick = () => {
            selectedArcType = t.k;
            drawArcTabs();
            renderArchiveCards();
          };
          arcTabsRow.appendChild(btn);
        });
      };

      const fetchAndDrawArchives = async () => {
        archListBox.innerHTML = '<div class="empty-state">비공개 기록지를 불러오는 중...</div>';
        try {
          const res = await apiRequest('/archives', { method: 'GET' });
          allArchivesCache = Array.isArray(res.archives) ? res.archives : [];
          drawArcTabs();
          renderArchiveCards();
        } catch (err) {
          archListBox.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
        }
      };

      refreshArchBtn.onclick = fetchAndDrawArchives;
      await fetchAndDrawArchives();
    }

    if (master && masterOnlyToggleMode) {
      const auditSec = makeEl('div', '');
      const toolbar = makeEl('div', 'display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;');
      toolbar.className = 'notice-toolbar';
      toolbar.appendChild(makeEl('strong', '', '관리자 감사 로그'));
      const btnWrap = makeEl('div', 'display:flex;gap:8px;');
      const refBtn = makeEl('button', '', '새로고침');
      refBtn.type = 'button';
      refBtn.className = 'notice-cat-btn';
      const clearBtn = makeEl('button', 'color:var(--danger);border-color:var(--danger);', '전체 삭제');
      clearBtn.type = 'button';
      clearBtn.className = 'notice-cat-btn';
      btnWrap.append(refBtn, clearBtn);
      toolbar.appendChild(btnWrap);

      const logListContainer = makeEl('div', '');
      logListContainer.id = 'spaAuditLogListContainer';
      auditSec.append(toolbar, logListContainer);
      contentEl.appendChild(auditSec);

      refBtn.onclick = loadSpaAuditLogs;
      clearBtn.onclick = async () => {
        if (!confirm('모든 감사 로그를 일괄 영구 삭제하시겠습니까?')) return;
        try {
          await apiRequest('/audit-logs', { method: 'DELETE' });
          await loadSpaAuditLogs();
        } catch (err) {
          alert(err.message);
        }
      };
      await loadSpaAuditLogs();
    }
  }

  let selectedAuditSection = 'ALL';

  async function loadSpaAuditLogs() {
    const container = document.getElementById('spaAuditLogListContainer');
    if (!container) return;
    container.innerHTML = '<div class="empty-state">감사 로그를 불러오는 중...</div>';

    try {
      const data = await apiRequest('/audit-logs', { method: 'GET' });
      const logs = Array.isArray(data.logs) ? data.logs : [];

      const sections = [
        { k: 'ALL', l: '전체 이력' },
        { k: 'INQUIRY', l: '문의 등록/담당/완료/삭제' },
        { k: 'BOARD', l: '공지 · 이벤트 · 지침 작성/수정/삭제' },
        { k: 'COMMENT', l: '댓글 삭제 · 관리' },
        { k: 'ROLE', l: '회원 권한 변경' }
      ];

      const matchSection = (log, secKey) => {
        if (secKey === 'ALL') return true;
        const act = String(log.action || '');
        const tgt = String(log.targetType || '');
        if (secKey === 'INQUIRY') return tgt.includes('INQUIRY') || act.includes('INQUIRY') || act.includes('ARCHIVE') || act.includes('GM_DIRECT');
        if (secKey === 'BOARD') return tgt === 'NOTICE' || tgt === 'EVENT' || tgt === 'STAFF_GUIDE' || act.startsWith('NOTICE_') || act.startsWith('EVENT_') || act.startsWith('STAFF_GUIDE_');
        if (secKey === 'COMMENT') return tgt === 'COMMENT' || act.includes('COMMENT');
        if (secKey === 'ROLE') return tgt === 'USER' || act.includes('ROLE');
        return true;
      };

      container.innerHTML = '';
      const tabRow = makeEl('div', 'display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;');
      sections.forEach((sec) => {
        const btn = makeEl('button', '', sec.l);
        btn.type = 'button';
        btn.className = `notice-cat-btn ${selectedAuditSection === sec.k ? 'active' : ''}`;
        btn.onclick = () => {
          selectedAuditSection = sec.k;
          loadSpaAuditLogs();
        };
        tabRow.appendChild(btn);
      });
      container.appendChild(tabRow);

      const filtered = logs.filter((l) => matchSection(l, selectedAuditSection));
      if (filtered.length === 0) {
        const emptyEl = makeEl('div', '', '해당 섹션에 기록된 감사 로그가 없습니다.');
        emptyEl.className = 'empty-state';
        container.appendChild(emptyEl);
        return;
      }

      filtered.forEach((log) => {
        const card = makeEl('div', 'margin-bottom:10px;padding:1rem 1.2rem;cursor:pointer;');
        card.className = 'content-card';

        const top = makeEl('div', 'display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;gap:8px;');
        top.appendChild(makeEl('span', 'font-size:0.75rem;font-weight:700;color:var(--accent);', `[${log.action}] · 대상: ${log.targetType}`));

        const right = makeEl('div', 'display:flex;align-items:center;gap:10px;');
        right.appendChild(makeEl('small', 'font-size:0.72rem;color:var(--text-muted);', new Date(log.createdAt).toLocaleString('ko-KR')));

        const delBtn = makeEl('button', 'border:1px solid var(--danger);background:transparent;color:var(--danger);border-radius:6px;padding:2px 8px;font-size:0.72rem;', '삭제');
        delBtn.type = 'button';
        delBtn.onclick = async (e) => {
          e.stopPropagation();
          if (!confirm('이 감사 로그를 영구 삭제하시겠습니까?')) return;
          try {
            await apiRequest(`/audit-logs/${encodeURIComponent(log.id)}`, { method: 'DELETE' });
            await loadSpaAuditLogs();
          } catch (err) {
            alert(err.message);
          }
        };
        right.appendChild(delBtn);
        top.appendChild(right);

        const summaryEl = makeEl('div', 'font-size:0.86rem;color:var(--text-main);font-weight:600;', `수행자: ${log.actorName} (${log.actorRole}) · ID: ${log.targetId}`);
        const detailPanel = makeEl('div', 'margin-top:10px;padding-top:10px;border-top:1px solid var(--card-border);');
        detailPanel.hidden = true;
        detailPanel.appendChild(makeEl('pre', 'font-size:0.76rem;color:var(--text-sub);background:var(--input-bg);padding:10px 12px;border-radius:8px;overflow-x:auto;white-space:pre-wrap;', JSON.stringify(log.detail, null, 2)));

        card.onclick = () => {
          detailPanel.hidden = !detailPanel.hidden;
        };

        card.append(top, summaryEl, makeEl('small', 'font-size:0.72rem;color:var(--accent);', '클릭하여 수정/처리 상세 내용 펼치기'), detailPanel);
        container.appendChild(card);
      });
    } catch (err) {
      container.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
    }
  }

  /* =========================
     04. NAVER BLOG & CAFE STYLE BOARD (공지 · 이벤트 · 유저소통)
  ========================= */
  const richBoardState = {
    notice: { posts: [], selectedId: null, tab: 'list', searchTag: '', openSections: { GENERAL: true, POLICY: true, PATCH: true } },
    event: { posts: [], selectedId: null, tab: 'list', searchTag: '', openSections: { INGAME: true, WEB: true, SEASON: true } },
    community: { posts: [], selectedId: null, tab: 'list', searchTag: '', openSections: { FREE: true, IDEA: true, QUESTION: true } }
  };

  const RICH_BOARD_META = {
    notice: {
      endpoint: '/notices',
      categories: [
        { k: 'GENERAL', l: '전체공지' },
        { k: 'POLICY', l: '서버운영방침' },
        { k: 'PATCH', l: '패치노트' }
      ],
      allowSchedule: true
    },
    event: {
      endpoint: '/events',
      categories: [
        { k: 'INGAME', l: '인게임이벤트' },
        { k: 'WEB', l: '홈페이지이벤트' },
        { k: 'SEASON', l: '시즌이벤트' }
      ],
      allowSchedule: true
    },
    community: {
      endpoint: '/community',
      categories: [
        { k: 'FREE', l: '자유게시판' },
        { k: 'IDEA', l: '아이디어 게시판' },
        { k: 'QUESTION', l: '질문 · 팁' }
      ],
      allowSchedule: false
    }
  };

  async function renderRichCafeBoard(boardType, rootId) {
    const root = document.getElementById(rootId);
    if (!root) return;
    const user = getUserSafe();
    const staff = isStaffSafe(user);
    const meta = RICH_BOARD_META[boardType];
    const state = richBoardState[boardType];
    const canWrite = boardType === 'community' ? Boolean(user) : staff;

    root.innerHTML = '';

    const topBar = makeEl('div', 'display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:1.5rem;padding:12px 16px;border-radius:12px;background:var(--surface-elevated);border:1px solid var(--card-border);');
    const leftTabs = makeEl('div', 'display:flex;gap:8px;');
    const viewBtn = makeEl('button', '', '글목록');
    viewBtn.type = 'button';
    viewBtn.className = `notice-cat-btn ${state.tab === 'list' ? 'active' : ''}`;
    viewBtn.onclick = () => { state.tab = 'list'; renderRichCafeBoard(boardType, rootId); };
    leftTabs.appendChild(viewBtn);

    if (canWrite) {
      const writeBtn = makeEl('button', '', '글작성');
      writeBtn.type = 'button';
      writeBtn.className = `notice-cat-btn ${state.tab === 'write' ? 'active' : ''}`;
      writeBtn.onclick = () => { state.tab = 'write'; renderRichCafeBoard(boardType, rootId); };
      leftTabs.appendChild(writeBtn);
    }
    topBar.appendChild(leftTabs);

    const searchWrap = makeEl('form', 'display:flex;align-items:center;gap:6px;');
    const tagInput = makeEl('input', 'padding:7px 12px;border-radius:999px;border:1px solid var(--card-border);background:var(--input-bg);color:var(--text-main);font-size:0.82rem;width:200px;');
    tagInput.type = 'text';
    tagInput.placeholder = '#해시태그 검색 (최신순)';
    tagInput.value = state.searchTag;
    const tagSearchBtn = makeEl('button', '', '검색');
    tagSearchBtn.type = 'submit';
    tagSearchBtn.className = 'notice-cat-btn';
    searchWrap.append(tagInput, tagSearchBtn);
    if (state.searchTag) {
      const resetTagBtn = makeEl('button', '', '초기화');
      resetTagBtn.type = 'button';
      resetTagBtn.className = 'notice-cat-btn';
      resetTagBtn.onclick = () => { state.searchTag = ''; renderRichCafeBoard(boardType, rootId); };
      searchWrap.appendChild(resetTagBtn);
    }
    searchWrap.onsubmit = (e) => {
      e.preventDefault();
      state.searchTag = tagInput.value.trim().replace(/^#+/, '');
      state.tab = 'list';
      renderRichCafeBoard(boardType, rootId);
    };
    topBar.appendChild(searchWrap);
    root.appendChild(topBar);

    if (state.tab === 'write' && canWrite) {
      renderRichBlogEditor(root, boardType, rootId, null);
      return;
    }

    const layout = makeEl('div', 'display:grid;grid-template-columns:280px 1fr;gap:22px;align-items:start;');
    if (window.innerWidth < 820) layout.style.gridTemplateColumns = '1fr';

    const sidebar = makeEl('aside', 'position:sticky;top:90px;padding:14px;border-radius:14px;background:var(--surface-elevated);border:1px solid var(--card-border);display:flex;flex-direction:column;gap:10px;');
    sidebar.id = `${boardType}SidebarBox`;
    sidebar.innerHTML = '<div class="empty-state">목록 불러오는 중...</div>';

    const articleViewer = makeEl('article', 'padding:2rem;border-radius:16px;background:var(--card-bg);border:1px solid var(--card-border);min-height:420px;');
    articleViewer.id = `${boardType}ArticleBox`;
    articleViewer.innerHTML = '<div class="empty-state">좌측 목록에서 게시글을 선택해 주세요.</div>';

    layout.append(sidebar, articleViewer);
    root.appendChild(layout);

    try {
      const query = state.searchTag ? `${meta.endpoint}?tag=${encodeURIComponent(state.searchTag)}` : meta.endpoint;
      const data = await apiRequest(query, { method: 'GET' });
      state.posts = Array.isArray(data.posts) ? data.posts : [];
      drawCafeSidebarAccordion(boardType, rootId);

      const targetId = state.selectedId && state.posts.some((p) => p.id === state.selectedId)
        ? state.selectedId
        : (state.posts[0]?.id || null);

      if (targetId) {
        await drawBlogArticleViewer(boardType, rootId, targetId);
      } else {
        articleViewer.innerHTML = `<div class="empty-state">${state.searchTag ? `#${escapeHtml(state.searchTag)} 태그가 달린 게시글이 없습니다.` : '등록된 게시글이 없습니다.'}</div>`;
      }
    } catch (err) {
      sidebar.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
    }
  }

  function renderRichBlogEditor(root, boardType, rootId, editPost) {
    const meta = RICH_BOARD_META[boardType];
    const state = richBoardState[boardType];

    const form = makeEl('form', 'padding:1.75rem;border-radius:16px;background:var(--surface-elevated);border:1px solid var(--card-border);display:flex;flex-direction:column;gap:12px;');
    form.appendChild(makeEl('strong', 'font-size:1.05rem;color:var(--accent);', editPost ? '글 수정' : '새 글 작성'));

    const topFields = makeEl('div', 'display:flex;gap:10px;flex-wrap:wrap;');
    const catSelect = makeEl('select', 'padding:10px 12px;border-radius:8px;border:1px solid var(--card-border);background:var(--input-bg);color:var(--text-main);');
    meta.categories.forEach((c) => {
      const opt = makeEl('option', '', c.l);
      opt.value = c.k;
      if (editPost && editPost.category === c.k) opt.selected = true;
      catSelect.appendChild(opt);
    });

    const titleInput = makeEl('input', 'flex:1;min-width:220px;padding:10px 14px;border-radius:8px;border:1px solid var(--card-border);background:var(--input-bg);color:var(--text-main);font-size:0.95rem;font-weight:600;');
    titleInput.type = 'text';
    titleInput.placeholder = '제목을 입력하세요';
    titleInput.required = true;
    if (editPost) titleInput.value = editPost.title;
    topFields.append(catSelect, titleInput);
    form.appendChild(topFields);

    const toolbar = makeEl('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:8px 10px;border-radius:10px;background:var(--input-bg);border:1px solid var(--card-border);');

    const sizeSel = makeEl('select', 'padding:4px 8px;border-radius:6px;border:1px solid var(--card-border);background:var(--surface);color:var(--text-main);font-size:0.78rem;');
    [['3', '기본 크기'], ['2', '작게'], ['4', '조금 크게'], ['5', '크게'], ['6', '제목 크기']].forEach(([v, l]) => {
      const o = makeEl('option', '', l);
      o.value = v;
      sizeSel.appendChild(o);
    });
    sizeSel.onchange = () => { document.execCommand('fontSize', false, sizeSel.value); editorDiv.focus(); };

    const colorInput = makeEl('input', 'width:30px;height:28px;border:0;background:transparent;cursor:pointer;');
    colorInput.type = 'color';
    colorInput.title = '글자 색상';
    colorInput.value = '#D8B4FE';
    colorInput.oninput = () => { document.execCommand('foreColor', false, colorInput.value); editorDiv.focus(); };

    const makeToolBtn = (label, title, cmd) => {
      const b = makeEl('button', 'padding:4px 9px;border-radius:6px;border:1px solid var(--card-border);background:var(--surface);color:var(--text-main);font-size:0.78rem;', label);
      b.type = 'button';
      b.title = title;
      b.onclick = () => { document.execCommand(cmd, false, null); editorDiv.focus(); };
      return b;
    };

    const imgFileInput = makeEl('input', 'display:none;');
    imgFileInput.type = 'file';
    imgFileInput.accept = 'image/*';
    const imgBtn = makeEl('button', 'padding:4px 10px;border-radius:6px;border:1px solid var(--accent);background:transparent;color:var(--accent);font-size:0.78rem;font-weight:700;', '사진첨부');
    imgBtn.type = 'button';
    imgBtn.onclick = () => imgFileInput.click();

    imgFileInput.onchange = async (e) => {
      const file = e.target.files ? e.target.files[0] : null;
      imgFileInput.value = '';
      if (!file) return;
      try {
        const fd = new FormData();
        fd.append('file', file);
        const res = await fetch('/api/upload/inquiry-image', { method: 'POST', body: fd });
        const data = await res.json();
        if (res.ok && data.url) {
          editorDiv.focus();
          document.execCommand('insertHTML', false, `<div style="margin:12px 0;"><img src="${escapeHtml(data.url)}" style="max-width:100%;border-radius:10px;" /></div>`);
        } else {
          alert(data.error || '이미지 업로드 실패');
        }
      } catch (err) {
        alert(err.message || '이미지 업로드 중 오류가 발생했습니다.');
      }
    };

    toolbar.append(
      sizeSel,
      colorInput,
      makeToolBtn('B', '굵게', 'bold'),
      makeToolBtn('I', '기울임', 'italic'),
      makeToolBtn('U', '밑줄', 'underline'),
      makeToolBtn('왼쪽정렬', '왼쪽 정렬', 'justifyLeft'),
      makeToolBtn('가운데정렬', '가운데 정렬', 'justifyCenter'),
      makeToolBtn('오른쪽정렬', '오른쪽 정렬', 'justifyRight'),
      imgFileInput,
      imgBtn
    );
    form.appendChild(toolbar);

    const editorDiv = makeEl('div', 'min-height:260px;padding:16px;border-radius:10px;border:1px solid var(--card-border);background:var(--input-bg);color:var(--text-main);font-size:0.95rem;line-height:1.8;outline:none;overflow-y:auto;');
    editorDiv.contentEditable = 'true';
    if (editPost) editorDiv.innerHTML = editPost.content;
    form.appendChild(editorDiv);

    const tagField = makeEl('input', 'padding:10px 12px;border-radius:8px;border:1px solid var(--card-border);background:var(--input-bg);color:var(--text-main);font-size:0.84rem;');
    tagField.type = 'text';
    tagField.placeholder = '해시태그 입력 (예: #패치노트 #농사팁 #이벤트 — 띄어쓰기나 쉼표로 구분)';
    if (editPost && Array.isArray(editPost.hashtags)) {
      tagField.value = editPost.hashtags.map((t) => `#${t}`).join(' ');
    }
    form.appendChild(tagField);

    let sendMode = 'NOW';
    let schedInput = null;
    if (!editPost && meta.allowSchedule) {
      const sendBox = makeEl('div', 'display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:10px 12px;border-radius:8px;background:var(--input-bg);border:1px solid var(--card-border);');
      const nowBtn = makeEl('button', '', '저장');
      nowBtn.type = 'button';
      nowBtn.className = 'notice-cat-btn active';

      const schedBtn = makeEl('button', '', '예약전송');
      schedBtn.type = 'button';
      schedBtn.className = 'notice-cat-btn';

      schedInput = makeEl('input', 'padding:6px 10px;border-radius:6px;border:1px solid var(--card-border);background:var(--surface);color:var(--text-main);font-size:0.82rem;');
      schedInput.type = 'datetime-local';
      schedInput.hidden = true;

      nowBtn.onclick = () => {
        sendMode = 'NOW';
        schedInput.hidden = true;
        nowBtn.classList.add('active');
        schedBtn.classList.remove('active');
      };
      schedBtn.onclick = () => {
        sendMode = 'SCHEDULE';
        schedInput.hidden = false;
        schedBtn.classList.add('active');
        nowBtn.classList.remove('active');
      };

      sendBox.append(nowBtn, schedBtn, schedInput);
      form.appendChild(sendBox);
    }

    const bottomBtns = makeEl('div', 'display:flex;gap:10px;');
    const submitBtn = makeEl('button', 'flex:1;', editPost ? '수정 완료' : '게시글 등록');
    submitBtn.type = 'submit';
    submitBtn.className = 'submit-button';

    const cancelBtn = makeEl('button', '', '취소');
    cancelBtn.type = 'button';
    cancelBtn.className = 'header-button';
    cancelBtn.onclick = () => { state.tab = 'list'; renderRichCafeBoard(boardType, rootId); };

    bottomBtns.append(submitBtn, cancelBtn);
    form.appendChild(bottomBtns);

    form.onsubmit = async (e) => {
      e.preventDefault();
      let scheduledAt = '';
      if (sendMode === 'SCHEDULE' && schedInput) {
        if (!schedInput.value) {
          alert('예약발송 날짜와 시간을 선택해 주세요.');
          return;
        }
        scheduledAt = new Date(schedInput.value).toISOString();
      }

      try {
        const res = await apiRequest(editPost ? `${meta.endpoint}/${encodeURIComponent(editPost.id)}` : meta.endpoint, {
          method: editPost ? 'PUT' : 'POST',
          body: JSON.stringify({
            category: catSelect.value,
            title: titleInput.value.trim(),
            content: editorDiv.innerHTML.trim(),
            hashtags: tagField.value,
            sendMode,
            scheduledAt
          })
        });
        alert(res.message || '저장되었습니다.');
        state.tab = 'list';
        state.selectedId = res.post?.id || editPost?.id || null;
        await renderRichCafeBoard(boardType, rootId);
      } catch (err) {
        alert(err.message);
      }
    };

    root.appendChild(form);
  }

  function drawCafeSidebarAccordion(boardType, rootId) {
    const sidebar = document.getElementById(`${boardType}SidebarBox`);
    if (!sidebar) return;
    const meta = RICH_BOARD_META[boardType];
    const state = richBoardState[boardType];

    sidebar.innerHTML = '';
    sidebar.appendChild(makeEl('strong', 'font-size:0.84rem;color:var(--accent);padding:4px 6px;', state.searchTag ? `#${state.searchTag} 검색 결과` : '게시글 목차'));

    meta.categories.forEach((cat) => {
      const catPosts = state.posts.filter((p) => p.category === cat.k);
      const isOpen = Boolean(state.openSections[cat.k]);

      const secBox = makeEl('div', 'border:1px solid var(--card-border);border-radius:10px;overflow:hidden;background:var(--card-bg);');
      const headerBtn = makeEl('button', 'width:100%;padding:10px 12px;border:0;background:var(--surface);color:var(--text-main);font-size:0.84rem;font-weight:700;display:flex;justify-content:space-between;align-items:center;', '');
      headerBtn.type = 'button';
      headerBtn.innerHTML = `<span>${escapeHtml(cat.l)} (${catPosts.length})</span><span>${isOpen ? '▾' : '▸'}</span>`;
      headerBtn.onclick = () => {
        state.openSections[cat.k] = !isOpen;
        drawCafeSidebarAccordion(boardType, rootId);
      };
      secBox.appendChild(headerBtn);

      if (isOpen) {
        const listDiv = makeEl('div', 'padding:6px;display:flex;flex-direction:column;gap:4px;');
        if (catPosts.length === 0) {
          listDiv.appendChild(makeEl('small', 'padding:6px 8px;color:var(--text-muted);font-size:0.76rem;', '등록된 글 없음'));
        } else {
          catPosts.forEach((p) => {
            const itemBtn = makeEl('button', `text-align:left;padding:7px 9px;border-radius:6px;border:0;font-size:0.8rem;cursor:pointer;background:${p.id === state.selectedId ? 'var(--accent-strong)' : 'transparent'};color:${p.id === state.selectedId ? '#FFFFFF' : 'var(--text-sub)'};`, `${p.isScheduled ? '[예약] ' : ''}${p.title}`);
            itemBtn.type = 'button';
            itemBtn.onclick = () => drawBlogArticleViewer(boardType, rootId, p.id);
            listDiv.appendChild(itemBtn);
          });
        }
        secBox.appendChild(listDiv);
      }

      sidebar.appendChild(secBox);
    });
  }

  async function drawBlogArticleViewer(boardType, rootId, postId) {
    const state = richBoardState[boardType];
    const meta = RICH_BOARD_META[boardType];
    state.selectedId = postId;
    drawCafeSidebarAccordion(boardType, rootId);

    const post = state.posts.find((p) => p.id === postId);
    const box = document.getElementById(`${boardType}ArticleBox`);
    if (!post || !box) return;

    const user = getUserSafe();
    const canManage = isStaffSafe(user) || (user && post.authorId === user.id);
    box.innerHTML = '<div class="empty-state">게시글을 불러오는 중...</div>';

    try {
      const cData = await apiRequest(`${meta.endpoint}/${encodeURIComponent(postId)}/comments`, { method: 'GET' });
      const comments = Array.isArray(cData.comments) ? cData.comments : [];
      box.innerHTML = '';

      const header = makeEl('div', 'padding-bottom:16px;margin-bottom:20px;border-bottom:1px solid var(--card-border);');
      const topRow = makeEl('div', 'display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;');
      topRow.appendChild(makeEl('span', 'font-size:0.8rem;font-weight:700;color:var(--accent);', `[${post.categoryLabel}] ${post.isScheduled ? '· 예약발송 대기중' : ''}`));

      if (canManage) {
        const btns = makeEl('div', 'display:flex;gap:8px;');
        const editBtn = makeEl('button', '', '수정');
        editBtn.type = 'button';
        editBtn.className = 'notice-cat-btn';
        editBtn.onclick = () => {
          const root = document.getElementById(rootId);
          if (!root) return;
          root.innerHTML = '';
          renderRichBlogEditor(root, boardType, rootId, post);
        };
        const delBtn = makeEl('button', 'border-color:var(--danger);color:var(--danger);', '삭제');
        delBtn.type = 'button';
        delBtn.className = 'notice-cat-btn';
        delBtn.onclick = async () => {
          if (!confirm('이 게시글을 삭제하시겠습니까?')) return;
          try {
            await apiRequest(`${meta.endpoint}/${encodeURIComponent(post.id)}`, { method: 'DELETE' });
            state.selectedId = null;
            await renderRichCafeBoard(boardType, rootId);
          } catch (err) {
            alert(err.message);
          }
        };
        btns.append(editBtn, delBtn);
        topRow.appendChild(btns);
      }

      header.append(
        topRow,
        makeEl('h2', 'font-size:1.45rem;color:var(--text-main);margin-bottom:6px;line-height:1.4;', post.title),
        makeEl('small', 'font-size:0.78rem;color:var(--text-muted);', `작성자: ${post.authorName} · 게시일: ${new Date(post.publishedAt).toLocaleString('ko-KR')}`)
      );
      box.appendChild(header);

      const bodyDiv = makeEl('div', 'font-size:0.96rem;color:var(--text-main);line-height:1.85;min-height:180px;margin-bottom:1.8rem;word-break:break-word;');
      bodyDiv.innerHTML = post.content;
      box.appendChild(bodyDiv);

      if (Array.isArray(post.hashtags) && post.hashtags.length > 0) {
        const tagRow = makeEl('div', 'display:flex;flex-wrap:wrap;gap:8px;margin-bottom:1.8rem;');
        post.hashtags.forEach((tag) => {
          const chip = makeEl('button', 'padding:4px 12px;border-radius:999px;border:1px solid var(--accent);background:transparent;color:var(--accent);font-size:0.78rem;cursor:pointer;', `#${tag}`);
          chip.type = 'button';
          chip.onclick = () => {
            state.searchTag = tag;
            renderRichCafeBoard(boardType, rootId);
          };
          tagRow.appendChild(chip);
        });
        box.appendChild(tagRow);
      }

      if (boardType === 'notice' && user) {
        const roleUpper = (user.role || '').toUpperCase();
        const isGMUser = roleUpper === 'GM' || isMasterSafe(user);

        const readBox = makeEl('div', 'padding:14px 16px;margin-bottom:1.8rem;border-radius:12px;background:var(--surface-elevated);border:1px solid var(--card-border);display:flex;flex-direction:column;gap:10px;');
        const readTop = makeEl('div', 'display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;');

        if (isGMUser) {
          const readers = Array.isArray(post.readers) ? post.readers : [];
          readTop.appendChild(makeEl('strong', 'font-size:0.82rem;color:var(--accent);', `공지 확인 완료 인원 (GM 전용 열람): 총 ${readers.length}명`));
        } else {
          readTop.appendChild(makeEl('span', 'font-size:0.82rem;color:var(--text-sub);', '공지사항 내용을 모두 확인하셨다면 아래 확인 버튼을 눌러주세요.'));
        }

        const checkBtn = makeEl('button', 'padding:6px 16px;border-radius:999px;font-size:0.78rem;font-weight:700;', post.hasReadByMe ? '공지 읽음 확인됨' : '공지사항을 모두 읽었습니다 (확인 체크)');
        checkBtn.type = 'button';
        checkBtn.className = post.hasReadByMe ? 'notice-cat-btn active' : 'submit-button';
        checkBtn.style.marginTop = '0';
        checkBtn.onclick = async () => {
          try {
            await apiRequest(`/notices/${encodeURIComponent(post.id)}/read`, { method: 'POST' });
            await renderRichCafeBoard(boardType, rootId);
          } catch (err) {
            alert(err.message);
          }
        };
        readTop.appendChild(checkBtn);
        readBox.appendChild(readTop);

        if (isGMUser) {
          const readers = Array.isArray(post.readers) ? post.readers : [];
          if (readers.length > 0) {
            const listWrap = makeEl('div', 'display:flex;flex-wrap:wrap;gap:6px;padding-top:8px;border-top:1px solid var(--card-border);');
            readers.forEach((rd) => {
              const tStr = new Date(rd.readAt).toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
              const badge = makeEl('span', 'padding:3px 10px;border-radius:999px;font-size:0.74rem;border:1px solid var(--card-border);background:var(--input-bg);color:var(--text-main);', `${rd.nickname}(${rd.gamertag}) [${rd.role}] · ${tStr}`);
              listWrap.appendChild(badge);
            });
            readBox.appendChild(listWrap);
          } else {
            readBox.appendChild(makeEl('small', 'font-size:0.75rem;color:var(--text-muted);', '아직 확인 버튼을 누른 인원이 없습니다.'));
          }
        }

        box.appendChild(readBox);
      }

      const commentSec = makeEl('div', 'padding-top:1.2rem;border-top:1px solid var(--card-border);');
      commentSec.appendChild(makeEl('h4', 'font-size:0.9rem;color:var(--accent);margin-bottom:12px;', `댓글 (${comments.length})`));

      comments.forEach((c) => {
        const cCard = makeEl('div', 'padding:10px 14px;border-radius:10px;background:var(--surface-elevated);border:1px solid var(--card-border);margin-bottom:8px;');
        const cTop = makeEl('div', 'display:flex;justify-content:space-between;align-items:center;font-size:0.78rem;margin-bottom:4px;');
        cTop.appendChild(makeEl('strong', 'color:var(--accent);', `${c.authorNickname} (${c.authorRole})`));
        const cRight = makeEl('div', 'display:flex;align-items:center;gap:8px;');
        cRight.appendChild(makeEl('span', 'color:var(--text-muted);', new Date(c.createdAt).toLocaleString('ko-KR')));
        if (c.canDelete) {
          const cDel = makeEl('button', 'border:0;background:transparent;color:var(--danger);font-size:0.75rem;', '삭제');
          cDel.type = 'button';
          cDel.onclick = async () => {
            if (!confirm('댓글을 삭제하시겠습니까?')) return;
            try {
              await apiRequest(`${meta.endpoint}/${encodeURIComponent(post.id)}/comments/${encodeURIComponent(c.id)}`, { method: 'DELETE' });
              await drawBlogArticleViewer(boardType, rootId, post.id);
            } catch (err) {
              alert(err.message);
            }
          };
          cRight.appendChild(cDel);
        }
        cTop.appendChild(cRight);
        cCard.append(cTop, makeEl('div', 'font-size:0.86rem;color:var(--text-main);white-space:pre-wrap;', c.content));
        commentSec.appendChild(cCard);
      });

      if (user) {
        const cForm = makeEl('form', 'display:flex;gap:8px;margin-top:10px;');
        const cInput = makeEl('input', 'flex:1;padding:10px 12px;border-radius:8px;border:1px solid var(--card-border);background:var(--input-bg);color:var(--text-main);font-size:0.85rem;');
        cInput.type = 'text';
        cInput.placeholder = '댓글을 입력하세요...';
        cInput.required = true;
        const cSubmit = makeEl('button', 'margin-top:0;padding:0 18px;font-size:0.82rem;', '등록');
        cSubmit.type = 'submit';
        cSubmit.className = 'submit-button';
        cForm.append(cInput, cSubmit);
        cForm.onsubmit = async (e) => {
          e.preventDefault();
          if (!cInput.value.trim()) return;
          try {
            await apiRequest(`${meta.endpoint}/${encodeURIComponent(post.id)}/comments`, {
              method: 'POST',
              body: JSON.stringify({ content: cInput.value.trim() })
            });
            await drawBlogArticleViewer(boardType, rootId, post.id);
          } catch (err) {
            alert(err.message);
          }
        };
        commentSec.appendChild(cForm);
      }

      box.appendChild(commentSec);
    } catch (err) {
      box.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
    }
  }

  /* =========================
     05. CUSTOMER SUPPORT (문의 등록 + 카톡 팝업 연동)
  ========================= */
  let spaSupportInquiries = [];
  let spaSupportSelectedId = null;
  let spaNewAttachUrls = [];

  async function renderSpaSupport(rootId) {
    const root = document.getElementById(rootId);
    const subEl = document.getElementById('spaSupportSubtitle');
    if (!root) return;
    const user = getUserSafe();
    if (!user) {
      if (subEl) subEl.textContent = '고객센터 이용을 위해 로그인이 필요합니다.';
      root.innerHTML = '<div class="empty-state">우측 상단 LOGIN 버튼으로 로그인한 뒤 문의를 작성하고 상담할 수 있습니다.</div>';
      return;
    }
    if (subEl) subEl.textContent = `${user.nickname} (${user.username}) · 등급: ${user.roleName}`;
    root.innerHTML = '';

    const tabRow = makeEl('div', 'display:flex;justify-content:center;gap:10px;margin-bottom:1.5rem;flex-wrap:wrap;');
    const listBtn = makeEl('button', '', '문의 목록 및 상담');
    listBtn.type = 'button';
    listBtn.className = 'notice-cat-btn active';
    const writeBtn = makeEl('button', '', '+ 새 문의 작성');
    writeBtn.type = 'button';
    writeBtn.className = 'notice-cat-btn';
    tabRow.append(listBtn, writeBtn);
    root.appendChild(tabRow);

    const listPanel = makeEl('div', '');
    const listBox = makeEl('div', '');
    listBox.id = 'spaSupListBox';
    listBox.innerHTML = '<div class="empty-state">문의 목록을 불러오는 중...</div>';
    listPanel.appendChild(listBox);
    root.appendChild(listPanel);

    const writePanel = makeEl('div', '');
    writePanel.hidden = true;
    const form = makeEl('form', '');
    form.className = 'notice-write-box';
    const typeSelect = makeEl('select', '');
    [['ETC', '기타'], ['RECOVERY', '복구'], ['EVENT', '이벤트'], ['NOTICE', '공지'], ['BUG', '버그'], ['CASH', '캐시']].forEach(([v, l]) => {
      const opt = makeEl('option', '', l);
      opt.value = v;
      typeSelect.appendChild(opt);
    });
    const contentArea = makeEl('textarea', '');
    contentArea.rows = 7;
    contentArea.placeholder = '문의하실 내용을 자세히 적어주세요.';
    contentArea.required = true;

    const attachRow = makeEl('div', 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;');
    const fileInput = makeEl('input', 'display:none;');
    fileInput.type = 'file';
    fileInput.accept = 'image/*';
    fileInput.multiple = true;
    const selectFileBtn = makeEl('button', '', '+ 이미지 첨부 (R2)');
    selectFileBtn.type = 'button';
    selectFileBtn.className = 'notice-cat-btn';
    selectFileBtn.onclick = () => fileInput.click();
    const uploadStatus = makeEl('span', 'font-size:0.76rem;color:var(--text-muted);', '');

    fileInput.onchange = async (e) => {
      const files = e.target.files ? Array.from(e.target.files) : [];
      fileInput.value = '';
      for (const file of files) {
        uploadStatus.textContent = `'${file.name}' 업로드 중...`;
        try {
          const fd = new FormData();
          fd.append('file', file);
          const upRes = await fetch('/api/upload/inquiry-image', { method: 'POST', body: fd });
          const upData = await upRes.json();
          if (upRes.ok && upData.url) spaNewAttachUrls.push(upData.url);
          else alert(upData.error || '이미지 업로드 실패');
        } catch (err) {
          alert(err.message || '이미지 업로드 오류');
        }
      }
      uploadStatus.textContent = spaNewAttachUrls.length > 0 ? `${spaNewAttachUrls.length}장 첨부됨` : '';
    };
    attachRow.append(fileInput, selectFileBtn, uploadStatus);

    const submitBtn = makeEl('button', '', '문의 등록하기');
    submitBtn.type = 'submit';
    submitBtn.className = 'submit-button';
    form.append(makeEl('strong', '', '새 문의 작성 (사진 첨부 가능)'), typeSelect, contentArea, attachRow, submitBtn);

    form.onsubmit = async (e) => {
      e.preventDefault();
      if (!contentArea.value.trim()) return;
      try {
        const res = await apiRequest('/inquiries', {
          method: 'POST',
          body: JSON.stringify({
            inquiryType: typeSelect.value,
            content: contentArea.value.trim(),
            attachments: spaNewAttachUrls
          })
        });
        spaNewAttachUrls = [];
        spaSupportSelectedId = res.inquiry?.id || null;
        if (typeof loadDrawerInquiries === 'function') loadDrawerInquiries();
        await renderSpaSupport(rootId);
        if (spaSupportSelectedId && typeof window.openFloatingChatPopup === 'function') {
          window.openFloatingChatPopup(spaSupportSelectedId);
        }
      } catch (err) {
        alert(err.message);
      }
    };
    writePanel.appendChild(form);
    root.appendChild(writePanel);

    listBtn.onclick = () => {
      listPanel.hidden = false;
      writePanel.hidden = true;
      listBtn.classList.add('active');
      writeBtn.classList.remove('active');
    };
    writeBtn.onclick = () => {
      listPanel.hidden = true;
      writePanel.hidden = false;
      listBtn.classList.remove('active');
      writeBtn.classList.add('active');
    };
    await loadSpaSupportList(rootId);
  }

  async function loadSpaSupportList(rootId) {
    const listBox = document.getElementById('spaSupListBox');
    if (!listBox) return;
    try {
      const data = await apiRequest('/inquiries', { method: 'GET' });
      spaSupportInquiries = Array.isArray(data.inquiries) ? data.inquiries : [];
      if (spaSupportInquiries.length === 0) {
        listBox.innerHTML = '<div class="empty-state">표시할 문의가 없습니다.</div>';
        return;
      }
      listBox.innerHTML = '';
      spaSupportInquiries.forEach((item) => {
        const card = makeEl('div', 'padding:14px 16px;margin-bottom:10px;cursor:pointer;');
        card.className = 'content-card';
        const top = makeEl('div', 'display:flex;justify-content:space-between;margin-bottom:4px;');
        const handlerText = item.primaryHandlerName ? ` · 담당: ${item.primaryHandlerName}` : '';
        top.append(
          makeEl('span', 'font-size:0.74rem;font-weight:700;color:var(--accent);', `[${item.inquiryTypeLabel}]`),
          makeEl('small', 'font-size:0.72rem;color:var(--text-muted);', `${INQUIRY_STATUS_LABELS[item.status] || item.status}${handlerText}`)
        );
        card.append(
          top,
          makeEl('h4', 'font-size:0.92rem;color:var(--text-main);margin-bottom:4px;', item.displayTitle || item.title),
          makeEl('small', 'font-size:0.72rem;color:var(--text-muted);', new Date(item.createdAt).toLocaleString('ko-KR'))
        );
        card.onclick = () => {
          if (typeof window.openFloatingChatPopup === 'function') {
            window.openFloatingChatPopup(item.id);
          }
        };
        listBox.appendChild(card);
      });
    } catch (err) {
      listBox.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
    }
  }
})();
