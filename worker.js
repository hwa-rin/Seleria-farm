/* =========================
   SELERIA FARM
   CLOUDFLARE WORKER (INTEGRATED)
========================= */

const SESSION_COOKIE = "seleria_session";
const SESSION_DURATION = 30 * 24 * 60 * 60;
const MASTER_GM_USER_ID = "4ad83469-0610-49a9-892a-3d95660e5e25";
const MASTER_GM_USERNAME = "hwarin1824";

const ROLES = ["GM", "MANAGER", "GUIDE", "USER"];

const ROLE_NAMES = {
  GM: "GM",
  MANAGER: "MANAGER",
  GUIDE: "GUIDE",
  USER: "USER"
};

const INQUIRY_TYPES = ["ETC", "RECOVERY", "EVENT", "NOTICE", "BUG", "CASH"];
const INQUIRY_TYPE_LABELS = {
  ETC: "기타",
  RECOVERY: "복구",
  EVENT: "이벤트",
  NOTICE: "공지",
  BUG: "버그",
  CASH: "캐시"
};

const NOTICE_TYPES = ["GENERAL", "POLICY", "PATCH"];
const NOTICE_TYPE_LABELS = {
  GENERAL: "전체공지",
  POLICY: "서버운영방침",
  PATCH: "패치노트"
};

const MANAGER_ALLOWED_TYPES = new Set(["ETC", "RECOVERY", "EVENT", "NOTICE"]);
const MANAGER_BLOCKED_TYPES = new Set(["BUG", "CASH"]);

function json(data, status = 200, headers = {}) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      ...headers
    }
  });
}

function errorResponse(message, status = 400) {
  return json({
    success: false,
    error: message
  }, status);
}

function normalizeRole(role) {
  const value = String(role || "USER").toUpperCase();
  return ROLES.includes(value) ? value : "USER";
}

function isMasterGM(user) {
  if (!user) return false;
  if (user.id === MASTER_GM_USER_ID) return true;
  if (String(user.username || "").toLowerCase() === MASTER_GM_USERNAME.toLowerCase()) {
    return true;
  }
  return false;
}

function isGM(user) {
  return isMasterGM(user) || user?.role === "GM";
}

function isManager(user) {
  return user?.role === "MANAGER";
}

function canManageRoles(user) {
  return isGM(user);
}

function isStaffUser(user) {
  return Boolean(user && (isManager(user) || isGM(user)));
}

function isGuideUser(user) {
  return Boolean(user && normalizeRole(user.role) === "GUIDE");
}

function normalizeInquiryType(rawType) {
  const val = String(rawType || "").trim().toUpperCase();
  const map = {
    ETC: "ETC",
    기타: "ETC",
    RECOVERY: "RECOVERY",
    복구: "RECOVERY",
    EVENT: "EVENT",
    이벤트: "EVENT",
    NOTICE: "NOTICE",
    공지: "NOTICE",
    BUG: "BUG",
    버그: "BUG",
    CASH: "CASH",
    캐시: "CASH"
  };
  return map[val] || null;
}

function normalizeNoticeType(raw) {
  const val = String(raw || "").trim().toUpperCase();
  const map = {
    GENERAL: "GENERAL",
    전체공지: "GENERAL",
    POLICY: "POLICY",
    서버운영방침: "POLICY",
    PATCH: "PATCH",
    패치노트: "PATCH"
  };
  return map[val] || null;
}

function formatInquiryTitle(type, gamertag) {
  const label = INQUIRY_TYPE_LABELS[type] || "기타";
  return `[${label}] - ${gamertag}님의 문의입니다.`;
}

function getKstDateParts(date = new Date()) {
  const kst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  const yyyy = kst.getUTCFullYear();
  const mm = String(kst.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(kst.getUTCDate()).padStart(2, "0");
  return {
    ymd: `${yyyy}${mm}${dd}`,
    yearMonth: `${yyyy}-${mm}`,
    year: yyyy,
    month: Number(mm)
  };
}

function sanitizeGamertagForArchive(tag) {
  return String(tag || "Unknown")
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, "") || "Unknown";
}

function checkSameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

function requireSameOrigin(request) {
  return checkSameOrigin(request);
}

function safeParseJson(raw, fallback) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function parseScheduledIso(rawScheduled) {
  const val = String(rawScheduled || "").trim();
  if (!val) return null;
  const parsed = new Date(val);
  return Number.isNaN(parsed.getTime()) ? "INVALID" : parsed.toISOString();
}

async function ensureVerificationTable(env) {
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS email_verifications (
      email TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      verified INTEGER DEFAULT 0,
      expires_at TEXT NOT NULL
    )
  `).run();
}

async function ensureNoticesTable(env) {
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS notices (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      author_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `).run();
}

async function ensureSupportTables(env) {
  await env.DB.batch([
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS inquiries (
        id TEXT PRIMARY KEY,
        author_id TEXT NOT NULL,
        author_gamertag TEXT NOT NULL,
        author_nickname TEXT NOT NULL,
        inquiry_type TEXT NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        attachments_json TEXT DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'UNASSIGNED',
        handling_mode TEXT NOT NULL DEFAULT 'UNASSIGNED',
        primary_handler_id TEXT,
        primary_handler_role TEXT,
        primary_handler_name TEXT,
        gm_handler_id TEXT,
        gm_handler_name TEXT,
        gm_called_at TEXT,
        gm_called_by_id TEXT,
        gm_called_by_name TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        archived_at TEXT
      )
    `),
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS inquiry_collaborators (
        inquiry_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_role TEXT NOT NULL,
        user_name TEXT NOT NULL,
        can_view INTEGER NOT NULL DEFAULT 1,
        can_speak INTEGER NOT NULL DEFAULT 0,
        assigned_by_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (inquiry_id, user_id)
      )
    `),
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS inquiry_messages (
        id TEXT PRIMARY KEY,
        inquiry_id TEXT NOT NULL,
        sender_id TEXT NOT NULL,
        sender_gamertag TEXT NOT NULL,
        sender_nickname TEXT NOT NULL,
        sender_role TEXT NOT NULL,
        message TEXT NOT NULL,
        attachments_json TEXT DEFAULT '[]',
        created_at TEXT NOT NULL
      )
    `),
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS inquiry_reports (
        id TEXT PRIMARY KEY,
        inquiry_id TEXT NOT NULL,
        author_id TEXT NOT NULL,
        author_name TEXT NOT NULL,
        summary TEXT NOT NULL,
        action_taken TEXT NOT NULL,
        result_note TEXT NOT NULL,
        review_status TEXT NOT NULL DEFAULT 'PENDING',
        reviewed_by_id TEXT,
        reviewed_by_name TEXT,
        review_comment TEXT,
        reviewed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `),
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS inquiry_archives (
        archive_number TEXT PRIMARY KEY,
        archive_date TEXT NOT NULL,
        daily_seq INTEGER NOT NULL,
        inquiry_id TEXT NOT NULL UNIQUE,
        author_id TEXT NOT NULL,
        author_gamertag TEXT NOT NULL,
        inquiry_type TEXT NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        attachments_json TEXT DEFAULT '[]',
        messages_json TEXT DEFAULT '[]',
        report_json TEXT,
        handled_by_ids_json TEXT DEFAULT '[]',
        handled_by_names TEXT DEFAULT '',
        completion_type TEXT NOT NULL,
        completed_by_id TEXT NOT NULL,
        completed_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        completed_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `),
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS operator_monthly_stats (
        id TEXT PRIMARY KEY,
        year_month TEXT NOT NULL,
        operator_id TEXT NOT NULL,
        operator_name TEXT NOT NULL,
        operator_role TEXT NOT NULL,
        handled_count INTEGER NOT NULL DEFAULT 0,
        inquiry_ids_json TEXT DEFAULT '[]',
        updated_at TEXT NOT NULL,
        UNIQUE(year_month, operator_id)
      )
    `),
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS stats_view_permissions (
        user_id TEXT PRIMARY KEY,
        granted_by_id TEXT NOT NULL,
        granted_at TEXT NOT NULL
      )
    `),
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        recipient_id TEXT NOT NULL,
        category TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        inquiry_id TEXT,
        inquiry_type TEXT,
        actor_name TEXT,
        target_gamertag TEXT,
        is_read INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )
    `),
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS push_subscriptions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        endpoint TEXT NOT NULL UNIQUE,
        subscription_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `),
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        actor_id TEXT,
        actor_name TEXT NOT NULL,
        actor_role TEXT NOT NULL,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        detail_json TEXT DEFAULT '{}',
        ip_address TEXT,
        created_at TEXT NOT NULL
      )
    `),
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS system_meta (
        meta_key TEXT PRIMARY KEY,
        meta_value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `),
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS gm_direct_threads (
        id TEXT PRIMARY KEY,
        target_user_id TEXT NOT NULL,
        target_gamertag TEXT NOT NULL,
        target_nickname TEXT NOT NULL,
        target_role TEXT NOT NULL,
        created_by_gm_id TEXT NOT NULL,
        created_by_gm_name TEXT NOT NULL,
        last_message TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `),
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS gm_direct_messages (
        id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL,
        sender_id TEXT NOT NULL,
        sender_gamertag TEXT NOT NULL,
        sender_nickname TEXT NOT NULL,
        sender_role TEXT NOT NULL,
        message TEXT NOT NULL,
        cleared_for_gm_id TEXT,
        cleared_at TEXT,
        created_at TEXT NOT NULL
      )
    `),
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS system_backups (
        id TEXT PRIMARY KEY,
        backup_type TEXT NOT NULL DEFAULT 'AUTO',
        created_by_name TEXT NOT NULL,
        r2_key TEXT,
        summary_json TEXT DEFAULT '{}',
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `)
  ]);
}

async function writeAuditLog(env, request, actor, {
  action,
  targetType,
  targetId,
  detail = {}
}) {
  await ensureSupportTables(env);
  await env.DB.prepare(`
    INSERT INTO audit_logs (
      id,
      actor_id,
      actor_name,
      actor_role,
      action,
      target_type,
      target_id,
      detail_json,
      ip_address,
      created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
    .bind(
      crypto.randomUUID(),
      actor?.id || null,
      actor?.nickname || actor?.username || "SYSTEM",
      actor?.role || "SYSTEM",
      action,
      targetType,
      String(targetId),
      JSON.stringify(detail),
      request?.headers?.get("CF-Connecting-IP") || null,
      new Date().toISOString()
    )
    .run();
}

async function createNotificationsForUsers(env, recipientIds, payload) {
  const uniqueIds = [...new Set((recipientIds || []).filter(Boolean))];
  if (uniqueIds.length === 0) return;

  await ensureSupportTables(env);
  const now = new Date().toISOString();

  const statements = uniqueIds.map((userId) =>
    env.DB.prepare(`
      INSERT INTO notifications (
        id,
        recipient_id,
        category,
        title,
        body,
        inquiry_id,
        inquiry_type,
        actor_name,
        target_gamertag,
        is_read,
        created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).bind(
      crypto.randomUUID(),
      userId,
      payload.category,
      payload.title,
      payload.body,
      payload.inquiryId || null,
      payload.inquiryType || null,
      payload.actorName || null,
      payload.targetGamertag || null,
      now
    )
  );

  await env.DB.batch(statements);
}

async function getAllGMIds(env) {
  const rows = await env.DB.prepare(`
    SELECT id, username
    FROM users
    WHERE role = 'GM'
  `).all();

  const ids = new Set((rows.results || []).map((r) => r.id));
  const masterRow = await env.DB.prepare(`
    SELECT id
    FROM users
    WHERE id = ? OR lower(username) = lower(?)
  `)
    .bind(MASTER_GM_USER_ID, MASTER_GM_USERNAME)
    .all();

  for (const r of masterRow.results || []) {
    ids.add(r.id);
  }
  ids.add(MASTER_GM_USER_ID);
  return [...ids];
}

async function getManagerIdsForType(env, inquiryType) {
  if (!MANAGER_ALLOWED_TYPES.has(inquiryType)) {
    return [];
  }
  const rows = await env.DB.prepare(`
    SELECT id
    FROM users
    WHERE upper(role) = 'MANAGER'
  `).all();
  return (rows.results || []).map((r) => r.id);
}

async function getCollaboratorRecord(env, inquiryId, userId) {
  if (!inquiryId || !userId) return null;
  return await env.DB.prepare(`
    SELECT *
    FROM inquiry_collaborators
    WHERE inquiry_id = ? AND user_id = ?
    LIMIT 1
  `)
    .bind(inquiryId, userId)
    .first();
}

async function canViewInquiry(env, user, inquiry) {
  if (!user || !inquiry) return false;

  if (isGM(user)) return true;

  if (inquiry.author_id === user.id) {
    return true;
  }

  if (isManager(user)) {
    if (MANAGER_BLOCKED_TYPES.has(inquiry.inquiry_type)) return false;
    if (!MANAGER_ALLOWED_TYPES.has(inquiry.inquiry_type)) return false;

    if (!inquiry.primary_handler_id) {
      return true;
    }

    if (inquiry.primary_handler_id === user.id) {
      return true;
    }

    const collab = await getCollaboratorRecord(env, inquiry.id, user.id);
    return Boolean(collab && Number(collab.can_view) === 1);
  }

  return false;
}

async function canSpeakInInquiry(env, user, inquiry) {
  if (!user || !inquiry) return false;
  if (inquiry.status === "ARCHIVED") return false;

  if (inquiry.author_id === user.id) return true;
  if (isGM(user)) return true;

  if (isManager(user)) {
    if (MANAGER_BLOCKED_TYPES.has(inquiry.inquiry_type)) return false;
    if (inquiry.primary_handler_id === user.id) return true;
    const collab = await getCollaboratorRecord(env, inquiry.id, user.id);
    return Boolean(collab && Number(collab.can_speak) === 1);
  }

  return false;
}

function formatInquiryForRole(user, inquiry, collab = null) {
  const base = {
    id: inquiry.id,
    inquiryType: inquiry.inquiry_type,
    inquiryTypeLabel: INQUIRY_TYPE_LABELS[inquiry.inquiry_type] || inquiry.inquiry_type,
    title: inquiry.title,
    displayTitle: formatInquiryTitle(inquiry.inquiry_type, inquiry.author_gamertag),
    authorId: inquiry.author_id,
    authorGamertag: inquiry.author_gamertag,
    authorNickname: inquiry.author_nickname,
    content: inquiry.content,
    attachments: safeParseJson(inquiry.attachments_json, []),
    status: inquiry.status,
    handlingMode: inquiry.handling_mode,
    primaryHandlerId: inquiry.primary_handler_id,
    primaryHandlerRole: inquiry.primary_handler_role,
    primaryHandlerName: inquiry.primary_handler_name,
    gmHandlerId: inquiry.gm_handler_id,
    gmHandlerName: inquiry.gm_handler_name,
    gmCalledAt: inquiry.gm_called_at,
    gmCalledByName: inquiry.gm_called_by_name,
    createdAt: inquiry.created_at,
    updatedAt: inquiry.updated_at,
    archivedAt: inquiry.archived_at,
    canViewChat: true,
    canSpeakChat: isGM(user) || inquiry.author_id === user.id || inquiry.primary_handler_id === user.id || Boolean(collab?.can_speak)
  };

  if (isManager(user)) {
    delete base.authorId;
  }

  return base;
}

/* =========================
   MASTER GM CACHE CLEAR
========================= */

async function getCacheMeta(request, env) {
  await ensureSupportTables(env);
  const row = await env.DB.prepare(
    `SELECT meta_value, updated_at FROM system_meta WHERE meta_key = 'cache_epoch' LIMIT 1`
  ).first();
  return json({
    success: true,
    cacheEpoch: row?.meta_value || "0",
    updatedAt: row?.updated_at || null
  });
}

async function clearCacheByMasterGM(request, env) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);
    if (!isMasterGM(user)) {
      return errorResponse("캐시 삭제는 최초 관리자(HWARIN1824)만 수행할 수 있습니다.", 403);
    }

    await ensureSupportTables(env);
    const nowIso = new Date().toISOString();
    const cacheEpoch = String(Date.now());

    await env.DB.batch([
      env.DB.prepare(`DELETE FROM notifications WHERE category IN ('NEW_NOTICE', 'NEW_EVENT') OR created_at <= ?`).bind(nowIso),
      env.DB.prepare(`
        INSERT INTO system_meta (meta_key, meta_value, updated_at)
        VALUES ('cache_epoch', ?, ?)
        ON CONFLICT(meta_key) DO UPDATE SET
          meta_value = excluded.meta_value,
          updated_at = excluded.updated_at
      `).bind(cacheEpoch, nowIso)
    ]);

    await writeAuditLog(env, request, user, {
      action: "CACHE_MASTER_CLEAR",
      targetType: "SYSTEM_CACHE",
      targetId: cacheEpoch,
      detail: { clearedAt: nowIso }
    });

    return json({
      success: true,
      cacheEpoch,
      message: "테스트 공지 알림 및 캐시 내역이 삭제되었습니다. 다른 사용자에게도 즉시 반영됩니다."
    });
  } catch (error) {
    console.error("캐시 삭제 오류:", error);
    return errorResponse("캐시 삭제 중 오류가 발생했습니다.", 500);
  }
}

/* =========================
   GM 1:1 DIRECT CONTACT
========================= */

async function listGmDirectTargets(request, env) {
  try {
    const user = await getCurrentUser(request, env);
    if (!user || !isGM(user)) {
      return errorResponse("GM 전용 기능입니다.", 403);
    }

    const rows = await env.DB.prepare(`
      SELECT id, username, nickname, role
      FROM users
      WHERE id != ?
      ORDER BY nickname ASC
      LIMIT 300
    `).bind(user.id).all();

    const targets = (rows.results || [])
      .map((r) => {
        const role = isMasterGM(r) ? "GM" : normalizeRole(r.role);
        return {
          id: r.id,
          gamertag: r.username,
          nickname: r.nickname || r.username,
          role
        };
      })
      .filter((t) => ["USER", "GUIDE", "MANAGER"].includes(t.role));

    return json({ success: true, targets });
  } catch {
    return errorResponse("연락 대상 목록을 불러오지 못했습니다.", 500);
  }
}

async function listGmDirectThreads(request, env) {
  try {
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    await ensureSupportTables(env);

    let rows;
    if (isGM(user)) {
      rows = await env.DB.prepare(`
        SELECT * FROM gm_direct_threads
        ORDER BY datetime(updated_at) DESC
        LIMIT 200
      `).all();
    } else {
      rows = await env.DB.prepare(`
        SELECT * FROM gm_direct_threads
        WHERE target_user_id = ?
        ORDER BY datetime(updated_at) DESC
        LIMIT 100
      `).bind(user.id).all();
    }

    return json({
      success: true,
      threads: (rows.results || []).map((t) => ({
        id: t.id,
        targetUserId: t.target_user_id,
        targetGamertag: t.target_gamertag,
        targetNickname: t.target_nickname,
        targetRole: t.target_role,
        createdByGmId: t.created_by_gm_id,
        createdByGmName: t.created_by_gm_name,
        lastMessage: t.last_message || "",
        createdAt: t.created_at,
        updatedAt: t.updated_at
      }))
    });
  } catch {
    return errorResponse("1:1 연락 목록을 불러오지 못했습니다.", 500);
  }
}

async function createGmDirectThread(request, env) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user || !isGM(user)) {
      return errorResponse("1:1 개인 연락 시작은 GM만 가능합니다.", 403);
    }

    await ensureSupportTables(env);
    const data = await request.json();
    const targetUserId = String(data.targetUserId || "").trim();
    const initialMessage = String(data.message || "").trim();

    if (!targetUserId) return errorResponse("연락할 대상을 선택해 주세요.");

    const target = await env.DB.prepare(`
      SELECT id, username, nickname, role FROM users WHERE id = ? LIMIT 1
    `).bind(targetUserId).first();
    if (!target) return errorResponse("대상 회원을 찾을 수 없습니다.", 404);

    const targetRole = isMasterGM(target) ? "GM" : normalizeRole(target.role);
    if (!["USER", "GUIDE", "MANAGER"].includes(targetRole)) {
      return errorResponse("USER, GUIDE, MANAGER에게만 1:1 개인 연락을 남길 수 있습니다.");
    }

    const existing = await env.DB.prepare(`
      SELECT * FROM gm_direct_threads WHERE target_user_id = ? LIMIT 1
    `).bind(target.id).first();

    const now = new Date().toISOString();
    let threadId = existing?.id;

    if (!existing) {
      threadId = crypto.randomUUID();
      await env.DB.prepare(`
        INSERT INTO gm_direct_threads (
          id, target_user_id, target_gamertag, target_nickname, target_role,
          created_by_gm_id, created_by_gm_name, last_message, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        threadId,
        target.id,
        target.username,
        target.nickname || target.username,
        targetRole,
        user.id,
        user.nickname,
        initialMessage.slice(0, 120),
        now,
        now
      ).run();
    }

    if (initialMessage) {
      await env.DB.prepare(`
        INSERT INTO gm_direct_messages (
          id, thread_id, sender_id, sender_gamertag, sender_nickname, sender_role, message, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        crypto.randomUUID(),
        threadId,
        user.id,
        user.username,
        user.nickname,
        user.role,
        initialMessage,
        now
      ).run();

      await env.DB.prepare(`
        UPDATE gm_direct_threads SET last_message = ?, updated_at = ? WHERE id = ?
      `).bind(initialMessage.slice(0, 120), now, threadId).run();

      await createNotificationsForUsers(env, [target.id], {
        category: "GM_DIRECT",
        title: `📩 GM 개인 연락 (${user.nickname})`,
        body: initialMessage.slice(0, 100),
        actorName: user.nickname,
        targetGamertag: target.username
      });
    }

    await writeAuditLog(env, request, user, {
      action: "GM_DIRECT_CREATE",
      targetType: "GM_DIRECT_THREAD",
      targetId: threadId,
      detail: { targetGamertag: target.username, targetRole }
    });

    const thread = await env.DB.prepare(`SELECT * FROM gm_direct_threads WHERE id = ? LIMIT 1`).bind(threadId).first();
    return json({ success: true, thread }, 201);
  } catch {
    return errorResponse("1:1 연락 생성 중 오류가 발생했습니다.", 500);
  }
}

async function getGmDirectMessages(request, env, threadId) {
  try {
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    await ensureSupportTables(env);
    const thread = await env.DB.prepare(`SELECT * FROM gm_direct_threads WHERE id = ? LIMIT 1`).bind(threadId).first();
    if (!thread) return errorResponse("대화방을 찾을 수 없습니다.", 404);

    const gmUser = isGM(user);
    const masterUser = isMasterGM(user);
    if (!gmUser && thread.target_user_id !== user.id) {
      return errorResponse("열람 권한이 없습니다.", 403);
    }

    const rows = await env.DB.prepare(`
      SELECT * FROM gm_direct_messages WHERE thread_id = ? ORDER BY datetime(created_at) ASC LIMIT 500
    `).bind(threadId).all();

    const filtered = (rows.results || []).filter((m) => {
      if (masterUser) return true;
      if (gmUser && m.cleared_for_gm_id === user.id) return false;
      return true;
    });

    return json({
      success: true,
      thread,
      messages: filtered.map((m) => ({
        id: m.id,
        threadId: m.thread_id,
        senderGamertag: m.sender_gamertag,
        senderNickname: m.sender_nickname,
        senderRole: m.sender_role,
        message: m.message,
        createdAt: m.created_at
      }))
    });
  } catch {
    return errorResponse("대화 내역을 불러오지 못했습니다.", 500);
  }
}

async function postGmDirectMessage(request, env, threadId) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    await ensureSupportTables(env);
    const thread = await env.DB.prepare(`SELECT * FROM gm_direct_threads WHERE id = ? LIMIT 1`).bind(threadId).first();
    if (!thread) return errorResponse("대화방을 찾을 수 없습니다.", 404);

    if (!isGM(user) && thread.target_user_id !== user.id) {
      return errorResponse("발언 권한이 없습니다.", 403);
    }

    const data = await request.json();
    const message = String(data.message || "").trim();
    if (!message) return errorResponse("메시지를 입력해 주세요.");

    const now = new Date().toISOString();
    await env.DB.prepare(`
      INSERT INTO gm_direct_messages (
        id, thread_id, sender_id, sender_gamertag, sender_nickname, sender_role, message, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      crypto.randomUUID(),
      threadId,
      user.id,
      user.username,
      user.nickname,
      user.role,
      message,
      now
    ).run();

    await env.DB.prepare(`
      UPDATE gm_direct_threads SET last_message = ?, updated_at = ? WHERE id = ?
    `).bind(message.slice(0, 120), now, threadId).run();

    const notifyIds = new Set();
    if (isGM(user)) {
      notifyIds.add(thread.target_user_id);
    } else {
      const gmIds = await getAllGMIds(env);
      gmIds.forEach((id) => notifyIds.add(id));
    }
    notifyIds.delete(user.id);

    await createNotificationsForUsers(env, [...notifyIds], {
      category: "GM_DIRECT",
      title: `1:1 개인 연락 (${user.nickname})`,
      body: message.slice(0, 100),
      actorName: user.nickname,
      targetGamertag: thread.target_gamertag
    });

    return json({ success: true }, 201);
  } catch {
    return errorResponse("메시지 전송 중 오류가 발생했습니다.", 500);
  }
}

async function closeGmDirectForGm(request, env, threadId) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user || !isGM(user)) return errorResponse("GM만 사용할 수 있습니다.", 403);

    await ensureSupportTables(env);
    const now = new Date().toISOString();

    await env.DB.prepare(`
      UPDATE gm_direct_messages
      SET cleared_for_gm_id = ?, cleared_at = ?
      WHERE thread_id = ? AND cleared_for_gm_id IS NULL
    `).bind(user.id, now, threadId).run();

    await writeAuditLog(env, request, user, {
      action: "GM_DIRECT_CLOSE_VIEW",
      targetType: "GM_DIRECT_THREAD",
      targetId: threadId,
      detail: { closedByGmId: user.id, closedByGmName: user.nickname }
    });

    return json({ success: true, message: "대화창이 닫혔으며 해당 대화 화면이 초기화되었습니다." });
  } catch {
    return errorResponse("대화창 닫기 처리 중 오류가 발생했습니다.", 500);
  }
}

/* =========================
   AUTO BACKUP & RESTORE
========================= */

async function runSystemBackup(env, backupType = "AUTO", actorName = "SYSTEM") {
  await ensureSupportTables(env);
  await ensureAllBoardTables(env);
  await ensureStaffGuideTables(env);

  const [usersRes, noticesRes, eventsRes, commRes, inqRes, msgRes, archRes, guideRes, auditRes] = await env.DB.batch([
    env.DB.prepare(`SELECT id, email, username, nickname, role, created_at FROM users LIMIT 1000`),
    env.DB.prepare(`SELECT * FROM notices LIMIT 500`),
    env.DB.prepare(`SELECT * FROM events LIMIT 500`),
    env.DB.prepare(`SELECT * FROM community_posts LIMIT 500`),
    env.DB.prepare(`SELECT * FROM inquiries LIMIT 500`),
    env.DB.prepare(`SELECT * FROM inquiry_messages LIMIT 2000`),
    env.DB.prepare(`SELECT * FROM inquiry_archives LIMIT 500`),
    env.DB.prepare(`SELECT * FROM staff_guides LIMIT 500`),
    env.DB.prepare(`SELECT * FROM audit_logs LIMIT 1000`)
  ]);

  const nowIso = new Date().toISOString();
  const backupId = crypto.randomUUID();
  const payload = {
    createdAt: nowIso,
    backupType,
    users: usersRes.results || [],
    notices: noticesRes.results || [],
    events: eventsRes.results || [],
    communityPosts: commRes.results || [],
    inquiries: inqRes.results || [],
    inquiryMessages: msgRes.results || [],
    inquiryArchives: archRes.results || [],
    staffGuides: guideRes.results || [],
    auditLogs: auditRes.results || []
  };

  const summary = {
    users: payload.users.length,
    notices: payload.notices.length,
    events: payload.events.length,
    communityPosts: payload.communityPosts.length,
    inquiries: payload.inquiries.length,
    inquiryArchives: payload.inquiryArchives.length
  };

  let r2Key = null;
  const bucket = env.INQUIRY_BUCKET || env.INQUIRY_IMAGES;
  if (bucket) {
    try {
      const { ymd } = getKstDateParts(new Date());
      r2Key = `backups/${ymd}_${backupId}.json`;
      await bucket.put(r2Key, JSON.stringify(payload), {
        httpMetadata: { contentType: "application/json" }
      });
    } catch {}
  }

  await env.DB.prepare(`
    INSERT INTO system_backups (id, backup_type, created_by_name, r2_key, summary_json, payload_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(
    backupId,
    backupType,
    actorName,
    r2Key,
    JSON.stringify(summary),
    JSON.stringify(payload),
    nowIso
  ).run();

  await env.DB.prepare(`
    DELETE FROM system_backups
    WHERE id NOT IN (
      SELECT id FROM system_backups ORDER BY datetime(created_at) DESC LIMIT 50
    )
  `).run();

  return { id: backupId, backupType, createdByName: actorName, r2Key, summary, createdAt: nowIso };
}

async function listBackupsByMasterGM(request, env) {
  try {
    const user = await getCurrentUser(request, env);
    if (!user || !isMasterGM(user)) return errorResponse("최초 관리자(HWARIN1824) 전용 기능입니다.", 403);
    await ensureSupportTables(env);

    const rows = await env.DB.prepare(`
      SELECT id, backup_type, created_by_name, r2_key, summary_json, created_at
      FROM system_backups
      ORDER BY datetime(created_at) DESC
      LIMIT 30
    `).all();

    return json({
      success: true,
      backups: (rows.results || []).map((b) => ({
        id: b.id,
        backupType: b.backup_type,
        createdByName: b.created_by_name,
        r2Key: b.r2_key,
        summary: safeParseJson(b.summary_json, {}),
        createdAt: b.created_at
      }))
    });
  } catch {
    return errorResponse("백업 목록을 불러오지 못했습니다.", 500);
  }
}

async function createManualBackupByMasterGM(request, env) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user || !isMasterGM(user)) return errorResponse("최초 관리자(HWARIN1824) 전용 기능입니다.", 403);

    const backup = await runSystemBackup(env, "MANUAL", user.nickname);
    await writeAuditLog(env, request, user, {
      action: "BACKUP_MANUAL_CREATE",
      targetType: "SYSTEM_BACKUP",
      targetId: backup.id,
      detail: backup.summary
    });

    return json({ success: true, message: "즉시 백업 스냅샷이 생성되었습니다.", backup }, 201);
  } catch {
    return errorResponse("백업 생성 중 오류가 발생했습니다.", 500);
  }
}

async function downloadBackupByMasterGM(request, env, backupId) {
  try {
    const user = await getCurrentUser(request, env);
    if (!user || !isMasterGM(user)) return errorResponse("최초 관리자(HWARIN1824) 전용 기능입니다.", 403);
    await ensureSupportTables(env);

    const row = await env.DB.prepare(`SELECT * FROM system_backups WHERE id = ? LIMIT 1`).bind(backupId).first();
    if (!row) return errorResponse("백업을 찾을 수 없습니다.", 404);

    return new Response(row.payload_json, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="seleria-backup-${backupId}.json"`,
        "Cache-Control": "no-store"
      }
    });
  } catch {
    return errorResponse("백업 다운로드 중 오류가 발생했습니다.", 500);
  }
}

async function restoreBackupByMasterGM(request, env, backupId) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user || !isMasterGM(user)) return errorResponse("최초 관리자(HWARIN1824) 전용 기능입니다.", 403);

    await ensureSupportTables(env);
    await ensureAllBoardTables(env);
    await ensureStaffGuideTables(env);

    const row = await env.DB.prepare(`SELECT * FROM system_backups WHERE id = ? LIMIT 1`).bind(backupId).first();
    if (!row) return errorResponse("복구할 백업을 찾을 수 없습니다.", 404);

    const payload = safeParseJson(row.payload_json, null);
    if (!payload) return errorResponse("백업 데이터가 손상되었습니다.", 500);

    await runSystemBackup(env, "PRE_RESTORE", user.nickname);

    const stmts = [];
    for (const n of payload.notices || []) {
      stmts.push(env.DB.prepare(`
        INSERT OR REPLACE INTO notices (id, category, title, content, hashtags_json, author_id, author_name, scheduled_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(n.id, n.category, n.title, n.content, n.hashtags_json || "[]", n.author_id, n.author_name, n.scheduled_at || null, n.created_at, n.updated_at));
    }
    for (const ev of payload.events || []) {
      stmts.push(env.DB.prepare(`
        INSERT OR REPLACE INTO events (id, category, title, content, hashtags_json, author_id, author_name, scheduled_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(ev.id, ev.category, ev.title, ev.content, ev.hashtags_json || "[]", ev.author_id, ev.author_name, ev.scheduled_at || null, ev.created_at, ev.updated_at));
    }
    for (const g of payload.staffGuides || []) {
      stmts.push(env.DB.prepare(`
        INSERT OR REPLACE INTO staff_guides (id, title, content, author_id, author_name, author_role, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(g.id, g.title, g.content, g.author_id, g.author_name, g.author_role, g.created_at, g.updated_at));
    }
    if (stmts.length > 0) {
      await env.DB.batch(stmts);
    }

    await writeAuditLog(env, request, user, {
      action: "BACKUP_RESTORE",
      targetType: "SYSTEM_BACKUP",
      targetId: backupId,
      detail: { restoredAt: new Date().toISOString() }
    });

    return json({ success: true, message: "선택한 백업 스냅샷 기준으로 데이터가 복구되었습니다." });
  } catch {
    return errorResponse("백업 복구 중 오류가 발생했습니다.", 500);
  }
}

/* =========================
   BLOG / CAFE BOARD SYSTEM
========================= */

const BOARD_CONFIG = {
  notice: {
    table: "notices",
    commentTable: "notice_comments",
    fkCol: "notice_id",
    categories: { GENERAL: "전체공지", POLICY: "서버운영방침", PATCH: "패치노트" },
    staffOnlyWrite: true
  },
  event: {
    table: "events",
    commentTable: "event_comments",
    fkCol: "event_id",
    categories: { INGAME: "인게임이벤트", WEB: "홈페이지이벤트", SEASON: "시즌이벤트" },
    staffOnlyWrite: true
  },
  community: {
    table: "community_posts",
    commentTable: "community_comments",
    fkCol: "post_id",
    categories: { FREE: "자유게시판", IDEA: "아이디어게시판", QUESTION: "질문·팁" },
    staffOnlyWrite: false
  }
};

function sanitizeRichHtml(rawHtml) {
  let html = String(rawHtml || "").trim();
  html = html.replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "");
  html = html.replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, "");
  html = html.replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]*)/gi, "");
  html = html.replace(/javascript:/gi, "");
  return html;
}

function normalizeHashtags(rawTags) {
  let arr = [];
  if (Array.isArray(rawTags)) {
    arr = rawTags;
  } else if (typeof rawTags === "string") {
    arr = rawTags.split(/[\s,]+/);
  }
  const cleaned = arr
    .map((t) => String(t || "").trim().replace(/^#+/, "").replace(/[^가-힣A-Za-z0-9_]/g, ""))
    .filter((t) => t.length >= 1 && t.length <= 25);
  return [...new Set(cleaned)].slice(0, 15);
}

async function ensureAllBoardTables(env) {
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS notices (id TEXT PRIMARY KEY, category TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL, hashtags_json TEXT DEFAULT '[]', author_id TEXT NOT NULL, author_name TEXT NOT NULL, scheduled_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS notice_comments (id TEXT PRIMARY KEY, notice_id TEXT NOT NULL, author_id TEXT NOT NULL, author_gamertag TEXT NOT NULL, author_nickname TEXT NOT NULL, author_role TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, category TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL, hashtags_json TEXT DEFAULT '[]', author_id TEXT NOT NULL, author_name TEXT NOT NULL, scheduled_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS event_comments (id TEXT PRIMARY KEY, event_id TEXT NOT NULL, author_id TEXT NOT NULL, author_gamertag TEXT NOT NULL, author_nickname TEXT NOT NULL, author_role TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS community_posts (id TEXT PRIMARY KEY, category TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL, hashtags_json TEXT DEFAULT '[]', author_id TEXT NOT NULL, author_name TEXT NOT NULL, scheduled_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS community_comments (id TEXT PRIMARY KEY, post_id TEXT NOT NULL, author_id TEXT NOT NULL, author_gamertag TEXT NOT NULL, author_nickname TEXT NOT NULL, author_role TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL)`),
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS notice_reads (
        notice_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        gamertag TEXT NOT NULL,
        nickname TEXT NOT NULL,
        role TEXT NOT NULL,
        read_at TEXT NOT NULL,
        PRIMARY KEY (notice_id, user_id)
      )
    `)
  ]);

  for (const tbl of ["notices", "events", "community_posts"]) {
    try { await env.DB.prepare(`ALTER TABLE ${tbl} ADD COLUMN scheduled_at TEXT`).run(); } catch {}
    try { await env.DB.prepare(`ALTER TABLE ${tbl} ADD COLUMN hashtags_json TEXT DEFAULT '[]'`).run(); } catch {}
  }
}

async function notifyAllUsersNewPost(env, boardType, postId, title, actorName) {
  if (boardType !== "notice" && boardType !== "event") return;
  const usersRes = await env.DB.prepare(`SELECT id FROM users LIMIT 500`).all();
  const ids = (usersRes.results || []).map((u) => u.id);
  const label = boardType === "notice" ? "공지사항" : "이벤트";
  await createNotificationsForUsers(env, ids, {
    category: boardType === "notice" ? "NEW_NOTICE" : "NEW_EVENT",
    title: `📢 새 ${label} 등록`,
    body: `[${label}] ${title}`,
    inquiryId: null,
    inquiryType: boardType.toUpperCase(),
    actorName
  });
}

function formatRichPost(row, boardType, nowIso) {
  const cfg = BOARD_CONFIG[boardType];
  const effectiveAt = row.scheduled_at || row.created_at;
  return {
    id: row.id,
    boardType,
    category: row.category,
    categoryLabel: cfg.categories[row.category] || row.category,
    title: row.title,
    content: row.content,
    hashtags: safeParseJson(row.hashtags_json, []),
    authorId: row.author_id,
    authorName: row.author_name,
    scheduledAt: row.scheduled_at || null,
    isScheduled: Boolean(row.scheduled_at && row.scheduled_at > nowIso),
    publishedAt: effectiveAt,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

async function listRichPosts(request, env, boardType) {
  try {
    await ensureAllBoardTables(env);
    const cfg = BOARD_CONFIG[boardType];
    const user = await getCurrentUser(request, env);
    const staff = isStaffUser(user);
    const gmUser = isGM(user);
    const nowIso = new Date().toISOString();
    const url = new URL(request.url);
    const tagFilter = String(url.searchParams.get("tag") || "").trim().replace(/^#+/, "").toLowerCase();

    const rows = await env.DB.prepare(`
      SELECT * FROM ${cfg.table}
      ORDER BY datetime(COALESCE(scheduled_at, created_at)) DESC, rowid DESC
      LIMIT 300
    `).all();

    let readsByNotice = new Map();
    if (boardType === "notice" && user) {
      const readsRes = await env.DB.prepare(`
        SELECT * FROM notice_reads ORDER BY datetime(read_at) ASC
      `).all();
      for (const r of readsRes.results || []) {
        if (!readsByNotice.has(r.notice_id)) readsByNotice.set(r.notice_id, []);
        readsByNotice.get(r.notice_id).push({
          userId: r.user_id,
          gamertag: r.gamertag,
          nickname: r.nickname,
          role: r.role,
          readAt: r.read_at
        });
      }
    }

    let posts = (rows.results || [])
      .filter((r) => staff || !r.scheduled_at || r.scheduled_at <= nowIso)
      .map((r) => {
        const base = formatRichPost(r, boardType, nowIso);
        if (boardType === "notice") {
          const allReaders = readsByNotice.get(r.id) || [];
          base.hasReadByMe = Boolean(user && allReaders.some((rd) => rd.userId === user.id));
          if (gmUser) {
            base.readers = allReaders;
          }
        }
        return base;
      });

    if (tagFilter) {
      posts = posts.filter((p) => p.hashtags.some((t) => t.toLowerCase() === tagFilter || t.toLowerCase().includes(tagFilter)));
    }

    return json({ success: true, posts, canViewNoticeReaders: gmUser });
  } catch (error) {
    console.error("게시글 목록 오류:", error);
    return errorResponse("게시글 목록을 불러오지 못했습니다.", 500);
  }
}

async function createRichPost(request, env, boardType) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    const cfg = BOARD_CONFIG[boardType];
    if (cfg.staffOnlyWrite && !isStaffUser(user)) {
      return errorResponse("작성 권한이 없습니다.", 403);
    }

    await ensureAllBoardTables(env);
    const data = await request.json();
    const rawCat = String(data.category || "").trim().toUpperCase();
    const category = cfg.categories[rawCat] ? rawCat : Object.keys(cfg.categories)[0];
    const title = String(data.title || "").trim();
    const content = sanitizeRichHtml(data.content);
    const hashtags = normalizeHashtags(data.hashtags);
    const sendMode = String(data.sendMode || "NOW").toUpperCase();

    let scheduledIso = null;
    if (sendMode === "SCHEDULE" && cfg.staffOnlyWrite) {
      scheduledIso = parseScheduledIso(data.scheduledAt);
      if (!scheduledIso || scheduledIso === "INVALID") {
        return errorResponse("예약발송 날짜와 시간을 정확히 선택해 주세요.");
      }
    }

    if (!title || title.length > 200) return errorResponse("제목을 1~200자 이내로 입력해 주세요.");
    if (!content || content.length > 100000) return errorResponse("본문 내용을 입력해 주세요.");

    const nowIso = new Date().toISOString();
    const postId = crypto.randomUUID();
    const isFuture = Boolean(scheduledIso && scheduledIso > nowIso);

    await env.DB.prepare(`
      INSERT INTO ${cfg.table} (id, category, title, content, hashtags_json, author_id, author_name, scheduled_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(postId, category, title, content, JSON.stringify(hashtags), user.id, user.nickname, scheduledIso, nowIso, nowIso).run();

    if (!isFuture) {
      await notifyAllUsersNewPost(env, boardType, postId, title, user.nickname);
    }

    await writeAuditLog(env, request, user, {
      action: `${boardType.toUpperCase()}_CREATE`,
      targetType: boardType.toUpperCase(),
      targetId: postId,
      detail: { category, title, hashtags, sendMode, scheduledAt: scheduledIso }
    });

    const created = await env.DB.prepare(`SELECT * FROM ${cfg.table} WHERE id = ? LIMIT 1`).bind(postId).first();
    return json({
      success: true,
      message: isFuture ? "예약발송 게시글이 등록되었습니다." : "게시글이 등록되었습니다.",
      post: formatRichPost(created, boardType, nowIso)
    }, 201);
  } catch (error) {
    console.error("게시글 등록 오류:", error);
    return errorResponse(`게시글 등록 오류: ${error.message}`, 500);
  }
}

async function updateRichPost(request, env, boardType, postId) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    const cfg = BOARD_CONFIG[boardType];
    await ensureAllBoardTables(env);
    const existing = await env.DB.prepare(`SELECT * FROM ${cfg.table} WHERE id = ? LIMIT 1`).bind(postId).first();
    if (!existing) return errorResponse("수정할 게시글을 찾을 수 없습니다.", 404);

    if (!isStaffUser(user) && existing.author_id !== user.id) {
      return errorResponse("수정 권한이 없습니다.", 403);
    }

    const data = await request.json();
    const rawCat = String(data.category || existing.category).trim().toUpperCase();
    const category = cfg.categories[rawCat] ? rawCat : existing.category;
    const title = String(data.title || "").trim();
    const content = sanitizeRichHtml(data.content);
    const hashtags = normalizeHashtags(data.hashtags);
    const nowIso = new Date().toISOString();

    await env.DB.prepare(`
      UPDATE ${cfg.table}
      SET category = ?, title = ?, content = ?, hashtags_json = ?, updated_at = ?
      WHERE id = ?
    `).bind(category, title, content, JSON.stringify(hashtags), nowIso, postId).run();

    await writeAuditLog(env, request, user, {
      action: `${boardType.toUpperCase()}_UPDATE`,
      targetType: boardType.toUpperCase(),
      targetId: postId,
      detail: { beforeTitle: existing.title, afterTitle: title }
    });

    const updated = await env.DB.prepare(`SELECT * FROM ${cfg.table} WHERE id = ? LIMIT 1`).bind(postId).first();
    return json({ success: true, message: "게시글이 수정되었습니다.", post: formatRichPost(updated, boardType, nowIso) });
  } catch (error) {
    return errorResponse(`게시글 수정 오류: ${error.message}`, 500);
  }
}

async function deleteRichPost(request, env, boardType, postId) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    const cfg = BOARD_CONFIG[boardType];
    await ensureAllBoardTables(env);
    const existing = await env.DB.prepare(`SELECT * FROM ${cfg.table} WHERE id = ? LIMIT 1`).bind(postId).first();
    if (!existing) return errorResponse("게시글을 찾을 수 없습니다.", 404);

    if (!isStaffUser(user) && existing.author_id !== user.id) {
      return errorResponse("삭제 권한이 없습니다.", 403);
    }

    await env.DB.batch([
      env.DB.prepare(`DELETE FROM ${cfg.commentTable} WHERE ${cfg.fkCol} = ?`).bind(postId),
      env.DB.prepare(`DELETE FROM ${cfg.table} WHERE id = ?`).bind(postId)
    ]);

    await writeAuditLog(env, request, user, {
      action: `${boardType.toUpperCase()}_DELETE`,
      targetType: boardType.toUpperCase(),
      targetId: postId,
      detail: { title: existing.title }
    });

    return json({ success: true, message: "게시글이 삭제되었습니다." });
  } catch {
    return errorResponse("게시글 삭제 중 오류가 발생했습니다.", 500);
  }
}

async function listRichComments(request, env, boardType, postId) {
  try {
    await ensureAllBoardTables(env);
    const cfg = BOARD_CONFIG[boardType];
    const user = await getCurrentUser(request, env);
    const staff = isStaffUser(user);
    const guide = isGuideUser(user);

    const rows = await env.DB.prepare(`SELECT * FROM ${cfg.commentTable} WHERE ${cfg.fkCol} = ? ORDER BY datetime(created_at) ASC LIMIT 500`).bind(postId).all();

    return json({
      success: true,
      comments: (rows.results || []).map((c) => ({
        id: c.id,
        authorNickname: c.author_nickname,
        authorRole: c.author_role,
        content: c.content,
        canDelete: Boolean(user && (staff || (boardType === "community" && c.author_id === user.id) || (guide && c.author_id === user.id))),
        createdAt: c.created_at
      }))
    });
  } catch {
    return errorResponse("댓글을 불러오지 못했습니다.", 500);
  }
}

async function createRichComment(request, env, boardType, postId) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    await ensureAllBoardTables(env);
    const cfg = BOARD_CONFIG[boardType];
    const data = await request.json();
    const content = String(data.content || "").trim();
    if (!content || content.length > 2000) return errorResponse("댓글 내용을 1~2,000자 이내로 입력해 주세요.");

    await env.DB.prepare(`INSERT INTO ${cfg.commentTable} (id, ${cfg.fkCol}, author_id, author_gamertag, author_nickname, author_role, content, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(crypto.randomUUID(), postId, user.id, user.username, user.nickname, user.role, content, new Date().toISOString()).run();

    return json({ success: true, message: "댓글이 등록되었습니다." }, 201);
  } catch {
    return errorResponse("댓글 등록 중 오류가 발생했습니다.", 500);
  }
}

async function deleteRichComment(request, env, boardType, postId, commentId) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    await ensureAllBoardTables(env);
    const cfg = BOARD_CONFIG[boardType];
    const comment = await env.DB.prepare(`SELECT * FROM ${cfg.commentTable} WHERE id = ? AND ${cfg.fkCol} = ? LIMIT 1`).bind(commentId, postId).first();
    if (!comment) return errorResponse("댓글을 찾을 수 없습니다.", 404);

    const canDel = isStaffUser(user) || (boardType === "community" && comment.author_id === user.id) || (isGuideUser(user) && comment.author_id === user.id);
    if (!canDel) return errorResponse("댓글 삭제 권한이 없습니다.", 403);

    await env.DB.prepare(`DELETE FROM ${cfg.commentTable} WHERE id = ? AND ${cfg.fkCol} = ?`).bind(commentId, postId).run();

    await writeAuditLog(env, request, user, {
      action: `${boardType.toUpperCase()}_COMMENT_DELETE`,
      targetType: "COMMENT",
      targetId: commentId,
      detail: { postId, content: comment.content }
    });

    return json({ success: true, message: "댓글이 삭제되었습니다." });
  } catch {
    return errorResponse("댓글 삭제 중 오류가 발생했습니다.", 500);
  }
}

async function markNoticeRead(request, env, noticeId) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    const role = normalizeRole(user.role);
    if (role !== "GUIDE" && role !== "MANAGER") {
      return errorResponse("공지 읽음 확인은 GUIDE 및 MANAGER만 가능합니다.", 403);
    }

    await ensureAllBoardTables(env);
    const notice = await env.DB.prepare(`SELECT id FROM notices WHERE id = ? LIMIT 1`).bind(noticeId).first();
    if (!notice) return errorResponse("공지사항을 찾을 수 없습니다.", 404);

    await env.DB.prepare(`
      INSERT INTO notice_reads (notice_id, user_id, gamertag, nickname, role, read_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(notice_id, user_id) DO UPDATE SET
        nickname = excluded.nickname,
        role = excluded.role,
        read_at = excluded.read_at
    `).bind(noticeId, user.id, user.username, user.nickname, role, new Date().toISOString()).run();

    return json({ success: true, message: "공지사항 읽음 확인이 완료되었습니다." });
  } catch {
    return errorResponse("읽음 확인 처리 중 오류가 발생했습니다.", 500);
  }
}

/* =========================
   STAFF GUIDE BOARD & READ RECEIPTS
========================= */

async function ensureStaffGuideTables(env) {
  await env.DB.batch([
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS staff_guides (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        author_id TEXT NOT NULL,
        author_name TEXT NOT NULL,
        author_role TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `),
    env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS staff_guide_reads (
        guide_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        gamertag TEXT NOT NULL,
        nickname TEXT NOT NULL,
        role TEXT NOT NULL,
        read_at TEXT NOT NULL,
        PRIMARY KEY (guide_id, user_id)
      )
    `)
  ]);
}

function canAccessStaffGuide(user) {
  if (!user) return false;
  const r = normalizeRole(user.role);
  return r === "GUIDE" || r === "MANAGER" || r === "GM" || isMasterGM(user);
}

async function listStaffGuides(request, env) {
  try {
    const user = await getCurrentUser(request, env);
    if (!user || !canAccessStaffGuide(user)) {
      return errorResponse("GUIDE 안내 지침 열람 권한이 없습니다.", 403);
    }

    await ensureStaffGuideTables(env);

    const guidesRes = await env.DB.prepare(`
      SELECT * FROM staff_guides ORDER BY datetime(created_at) DESC, rowid DESC LIMIT 200
    `).all();

    const readsRes = await env.DB.prepare(`
      SELECT * FROM staff_guide_reads ORDER BY datetime(read_at) ASC
    `).all();

    const readsByGuide = new Map();
    for (const r of readsRes.results || []) {
      if (!readsByGuide.has(r.guide_id)) readsByGuide.set(r.guide_id, []);
      readsByGuide.get(r.guide_id).push({
        userId: r.user_id,
        gamertag: r.gamertag,
        nickname: r.nickname,
        role: r.role,
        readAt: r.read_at
      });
    }

    const guides = (guidesRes.results || []).map((g) => {
      const readers = readsByGuide.get(g.id) || [];
      return {
        id: g.id,
        title: g.title,
        content: g.content,
        authorName: g.author_name,
        authorRole: g.author_role,
        createdAt: g.created_at,
        updatedAt: g.updated_at,
        readers,
        hasReadByMe: readers.some((rd) => rd.userId === user.id)
      };
    });

    return json({ success: true, canWrite: isStaffUser(user), guides });
  } catch (error) {
    console.error("GUIDE 지침 목록 오류:", error);
    return errorResponse("GUIDE 지침을 불러오지 못했습니다.", 500);
  }
}

async function createStaffGuide(request, env) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user || !isStaffUser(user)) {
      return errorResponse("GUIDE 지침 작성은 MANAGER 및 GM만 가능합니다.", 403);
    }

    await ensureStaffGuideTables(env);
    const data = await request.json();
    const title = String(data.title || "").trim();
    const content = String(data.content || "").trim();

    if (!title || title.length > 200) return errorResponse("제목을 1~200자 이내로 입력해 주세요.");
    if (!content || content.length > 20000) return errorResponse("내용을 1~20,000자 이내로 입력해 주세요.");

    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    await env.DB.prepare(`
      INSERT INTO staff_guides (id, title, content, author_id, author_name, author_role, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, title, content, user.id, user.nickname, user.role, now, now).run();

    await writeAuditLog(env, request, user, {
      action: "STAFF_GUIDE_CREATE",
      targetType: "STAFF_GUIDE",
      targetId: id,
      detail: { title }
    });

    return json({ success: true, message: "GUIDE 안내 지침이 등록되었습니다." }, 201);
  } catch {
    return errorResponse("지침 등록 중 오류가 발생했습니다.", 500);
  }
}

async function updateStaffGuide(request, env, guideId) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user || !isStaffUser(user)) return errorResponse("수정 권한이 없습니다.", 403);

    await ensureStaffGuideTables(env);
    const existing = await env.DB.prepare(`SELECT * FROM staff_guides WHERE id = ? LIMIT 1`).bind(guideId).first();
    if (!existing) return errorResponse("지침을 찾을 수 없습니다.", 404);

    const data = await request.json();
    const title = String(data.title || "").trim();
    const content = String(data.content || "").trim();
    if (!title || !content) return errorResponse("제목과 내용을 모두 입력해 주세요.");

    await env.DB.prepare(`
      UPDATE staff_guides SET title = ?, content = ?, updated_at = ? WHERE id = ?
    `).bind(title, content, new Date().toISOString(), guideId).run();

    await writeAuditLog(env, request, user, {
      action: "STAFF_GUIDE_UPDATE",
      targetType: "STAFF_GUIDE",
      targetId: guideId,
      detail: { beforeTitle: existing.title, afterTitle: title }
    });

    return json({ success: true, message: "지침이 수정되었습니다." });
  } catch {
    return errorResponse("지침 수정 중 오류가 발생했습니다.", 500);
  }
}

async function deleteStaffGuide(request, env, guideId) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user || !isStaffUser(user)) return errorResponse("삭제 권한이 없습니다.", 403);

    await ensureStaffGuideTables(env);
    const existing = await env.DB.prepare(`SELECT * FROM staff_guides WHERE id = ? LIMIT 1`).bind(guideId).first();
    if (!existing) return errorResponse("지침을 찾을 수 없습니다.", 404);

    await env.DB.batch([
      env.DB.prepare(`DELETE FROM staff_guide_reads WHERE guide_id = ?`).bind(guideId),
      env.DB.prepare(`DELETE FROM staff_guides WHERE id = ?`).bind(guideId)
    ]);

    await writeAuditLog(env, request, user, {
      action: "STAFF_GUIDE_DELETE",
      targetType: "STAFF_GUIDE",
      targetId: guideId,
      detail: { title: existing.title }
    });

    return json({ success: true, message: "지침이 삭제되었습니다." });
  } catch {
    return errorResponse("지침 삭제 중 오류가 발생했습니다.", 500);
  }
}

async function markStaffGuideRead(request, env, guideId) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user || !canAccessStaffGuide(user)) return errorResponse("권한이 없습니다.", 403);

    await ensureStaffGuideTables(env);
    const guide = await env.DB.prepare(`SELECT id FROM staff_guides WHERE id = ? LIMIT 1`).bind(guideId).first();
    if (!guide) return errorResponse("지침을 찾을 수 없습니다.", 404);

    await env.DB.prepare(`
      INSERT INTO staff_guide_reads (guide_id, user_id, gamertag, nickname, role, read_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(guide_id, user_id) DO UPDATE SET
        nickname = excluded.nickname,
        role = excluded.role,
        read_at = excluded.read_at
    `).bind(guideId, user.id, user.username, user.nickname, user.role, new Date().toISOString()).run();

    return json({ success: true, message: "지침 확인(읽음) 처리가 완료되었습니다." });
  } catch {
    return errorResponse("읽음 확인 처리 중 오류가 발생했습니다.", 500);
  }
}

async function listAuditLogsByMasterGM(request, env) {
  try {
    const user = await getCurrentUser(request, env);
    if (!user || !isMasterGM(user)) return errorResponse("최초 관리자(HWARIN1824) 전용 기능입니다.", 403);
    await ensureSupportTables(env);
    const rows = await env.DB.prepare(`SELECT * FROM audit_logs ORDER BY datetime(created_at) DESC LIMIT 300`).all();
    return json({
      success: true,
      logs: (rows.results || []).map((l) => ({
        id: l.id,
        actorName: l.actor_name,
        actorRole: l.actor_role,
        action: l.action,
        targetType: l.target_type,
        targetId: l.target_id,
        detail: safeParseJson(l.detail_json, {}),
        createdAt: l.created_at
      }))
    });
  } catch {
    return errorResponse("감사 로그를 불러오지 못했습니다.", 500);
  }
}

async function deleteAuditLogByMasterGM(request, env, logId) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user || !isMasterGM(user)) return errorResponse("최초 관리자(HWARIN1824) 전용 기능입니다.", 403);
    await ensureSupportTables(env);

    if (logId === "ALL") await env.DB.prepare(`DELETE FROM audit_logs`).run();
    else await env.DB.prepare(`DELETE FROM audit_logs WHERE id = ?`).bind(logId).run();
    return json({ success: true, message: "감사 로그가 삭제되었습니다." });
  } catch {
    return errorResponse("감사 로그 삭제 중 오류가 발생했습니다.", 500);
  }
}

async function deleteInquiryByMasterGM(request, env, inquiryId) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);
    if (!isMasterGM(user)) return errorResponse("문의 삭제는 최초 관리자(HWARIN1824)만 수행할 수 있습니다.", 403);

    await ensureSupportTables(env);
    const inquiry = await env.DB.prepare(`SELECT * FROM inquiries WHERE id = ? LIMIT 1`).bind(inquiryId).first();
    if (!inquiry) return errorResponse("삭제할 문의를 찾을 수 없습니다.", 404);

    if (env.INQUIRY_BUCKET) {
      try {
        const msgs = await env.DB.prepare(`SELECT attachments_json FROM inquiry_messages WHERE inquiry_id = ?`).bind(inquiryId).all();
        const urls = new Set(safeParseJson(inquiry.attachments_json, []));
        for (const m of msgs.results || []) {
          for (const u of safeParseJson(m.attachments_json, [])) urls.add(u);
        }
        for (const url of urls) {
          const match = String(url).match(/\/api\/attachments\/([^/?#]+)/);
          if (match && match[1]) await env.INQUIRY_BUCKET.delete(decodeURIComponent(match[1]));
        }
      } catch {}
    }

    await env.DB.batch([
      env.DB.prepare(`DELETE FROM inquiry_messages WHERE inquiry_id = ?`).bind(inquiryId),
      env.DB.prepare(`DELETE FROM inquiry_collaborators WHERE inquiry_id = ?`).bind(inquiryId),
      env.DB.prepare(`DELETE FROM inquiry_reports WHERE inquiry_id = ?`).bind(inquiryId),
      env.DB.prepare(`DELETE FROM inquiry_archives WHERE inquiry_id = ?`).bind(inquiryId),
      env.DB.prepare(`DELETE FROM notifications WHERE inquiry_id = ?`).bind(inquiryId),
      env.DB.prepare(`DELETE FROM inquiries WHERE id = ?`).bind(inquiryId)
    ]);

    await writeAuditLog(env, request, user, {
      action: "INQUIRY_MASTER_DELETE",
      targetType: "INQUIRY",
      targetId: inquiryId,
      detail: { authorGamertag: inquiry.author_gamertag, title: inquiry.title }
    });

    return json({ success: true, message: "문의 및 관련 기록이 영구 삭제되었습니다." });
  } catch {
    return errorResponse("문의 삭제 중 오류가 발생했습니다.", 500);
  }
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runSystemBackup(env, "AUTO_CRON", "SYSTEM_CRON"));
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    if (path === "/api/cache/meta") return method === "GET" ? getCacheMeta(request, env) : errorResponse("Method not allowed", 405);
    if (path === "/api/admin/cache/clear") return method === "POST" ? clearCacheByMasterGM(request, env) : errorResponse("Method not allowed", 405);

    if (path === "/api/admin/backups") {
      if (method === "GET") return listBackupsByMasterGM(request, env);
      if (method === "POST") return createManualBackupByMasterGM(request, env);
      return errorResponse("Method not allowed", 405);
    }
    const backupActionMatch = path.match(/^\/api\/admin\/backups\/([a-f0-9-]+)(?:\/(download|restore))?$/i);
    if (backupActionMatch) {
      const [, bId, bAct] = backupActionMatch;
      if (bAct === "download" && method === "GET") return downloadBackupByMasterGM(request, env, bId);
      if (bAct === "restore" && method === "POST") return restoreBackupByMasterGM(request, env, bId);
      return errorResponse("Method not allowed", 405);
    }

    if (path === "/api/gm-direct/targets") return method === "GET" ? listGmDirectTargets(request, env) : errorResponse("Method not allowed", 405);
    if (path === "/api/gm-direct/threads") {
      if (method === "GET") return listGmDirectThreads(request, env);
      if (method === "POST") return createGmDirectThread(request, env);
      return errorResponse("Method not allowed", 405);
    }
    const gmDirectSubMatch = path.match(/^\/api\/gm-direct\/threads\/([a-f0-9-]+)(?:\/(messages|close))?$/i);
    if (gmDirectSubMatch) {
      const [, tId, sub] = gmDirectSubMatch;
      if (sub === "messages" && method === "GET") return getGmDirectMessages(request, env, tId);
      if (sub === "messages" && method === "POST") return postGmDirectMessage(request, env, tId);
      if (sub === "close" && method === "POST") return closeGmDirectForGm(request, env, tId);
      return errorResponse("Method not allowed", 405);
    }

    if (path === "/api/send-code") return method === "POST" ? sendVerificationCode(request, env) : errorResponse("Method not allowed", 405);
    if (path === "/api/verify-code") return method === "POST" ? verifyEmailCode(request, env) : errorResponse("Method not allowed", 405);
    if (path === "/api/reset-password/send-code") return method === "POST" ? sendResetPasswordCode(request, env) : errorResponse("Method not allowed", 405);
    if (path === "/api/reset-password/confirm") return method === "POST" ? confirmResetPassword(request, env) : errorResponse("Method not allowed", 405);
    if (path === "/api/register") return method === "POST" ? registerUser(request, env) : errorResponse("Method not allowed", 405);
    if (path === "/api/login") return method === "POST" ? loginUser(request, env) : errorResponse("Method not allowed", 405);
    if (path === "/api/profile/nickname") return method === "POST" ? changeNickname(request, env) : errorResponse("Method not allowed", 405);
    if (path === "/api/me") return method === "GET" ? checkSession(request, env) : errorResponse("Method not allowed", 405);
    if (path === "/api/logout") return method === "POST" ? logoutUser(request, env) : errorResponse("Method not allowed", 405);

    const publicProfileMatch = path.match(/^\/api\/members\/([a-f0-9-]+)$/i);
    if (publicProfileMatch) return method === "GET" ? getPublicMemberProfile(request, env, publicProfileMatch[1]) : errorResponse("Method not allowed", 405);
    if (path === "/api/admin/members") return method === "GET" ? getMemberList(request, env) : errorResponse("Method not allowed", 405);
    if (path === "/api/admin/members/role") return method === "POST" ? changeMemberRole(request, env) : errorResponse("Method not allowed", 405);

    const memberDeleteMatch = path.match(/^\/api\/admin\/members\/([a-f0-9-]+)$/i);
    if (memberDeleteMatch) return method === "DELETE" ? deleteMemberByMasterGM(request, env, memberDeleteMatch[1]) : errorResponse("Method not allowed", 405);

    const boardRouteMatch = path.match(/^\/api\/(notices|events|community)(?:\/([a-f0-9-]+)(?:\/(comments|read)(?:\/([a-f0-9-]+))?)?)?$/i);
    if (boardRouteMatch) {
      const [, rawBoard, postId, sub, commentId] = boardRouteMatch;
      const bType = rawBoard === "notices" ? "notice" : rawBoard === "events" ? "event" : "community";
      if (!postId) {
        if (method === "GET") return listRichPosts(request, env, bType);
        if (method === "POST") return createRichPost(request, env, bType);
        return errorResponse("Method not allowed", 405);
      }
      if (!sub) {
        if (method === "PUT") return updateRichPost(request, env, bType, postId);
        if (method === "DELETE") return deleteRichPost(request, env, bType, postId);
        return errorResponse("Method not allowed", 405);
      }
      if (sub === "read" && bType === "notice" && method === "POST") {
        return markNoticeRead(request, env, postId);
      }
      if (sub === "comments" && !commentId) {
        if (method === "GET") return listRichComments(request, env, bType, postId);
        if (method === "POST") return createRichComment(request, env, bType, postId);
        return errorResponse("Method not allowed", 405);
      }
      if (sub === "comments" && commentId && method === "DELETE") {
        return deleteRichComment(request, env, bType, postId, commentId);
      }
      return errorResponse("Method not allowed", 405);
    }

    if (path === "/api/staff-guides") {
      if (method === "GET") return listStaffGuides(request, env);
      if (method === "POST") return createStaffGuide(request, env);
      return errorResponse("Method not allowed", 405);
    }
    const staffGuideMatch = path.match(/^\/api\/staff-guides\/([a-f0-9-]+)(?:\/(read))?$/i);
    if (staffGuideMatch) {
      const [, guideId, sub] = staffGuideMatch;
      if (!sub && method === "PUT") return updateStaffGuide(request, env, guideId);
      if (!sub && method === "DELETE") return deleteStaffGuide(request, env, guideId);
      if (sub === "read" && method === "POST") return markStaffGuideRead(request, env, guideId);
      return errorResponse("Method not allowed", 405);
    }

    if (path === "/api/audit-logs") {
      if (method === "GET") return listAuditLogsByMasterGM(request, env);
      if (method === "DELETE") return deleteAuditLogByMasterGM(request, env, "ALL");
      return errorResponse("Method not allowed", 405);
    }
    const auditMatch = path.match(/^\/api\/audit-logs\/([a-f0-9-]+)$/i);
    if (auditMatch) return method === "DELETE" ? deleteAuditLogByMasterGM(request, env, auditMatch[1]) : errorResponse("Method not allowed", 405);

    if (path === "/api/inquiries") {
      if (method === "GET") return listInquiries(request, env);
      if (method === "POST") return createInquiry(request, env);
      return errorResponse("Method not allowed", 405);
    }
    const inquirySubMatch = path.match(/^\/api\/inquiries\/([a-f0-9-]+)(?:\/(messages|claim|call-gm|complete))?$/i);
    if (inquirySubMatch) {
      const [, inquiryId, sub] = inquirySubMatch;
      if (!sub && method === "GET") return getInquiryDetail(request, env, inquiryId);
      if (!sub && method === "DELETE") return deleteInquiryByMasterGM(request, env, inquiryId);
      if (sub === "messages" && method === "GET") return getInquiryMessages(request, env, inquiryId);
      if (sub === "messages" && method === "POST") return postInquiryMessage(request, env, inquiryId);
      if (sub === "claim" && method === "POST") return claimInquiry(request, env, inquiryId);
      if (sub === "call-gm" && method === "POST") return callGMForInquiry(request, env, inquiryId);
      if (sub === "complete" && method === "POST") return completeInquiryDirectlyByGM(request, env, inquiryId);
      return errorResponse("Method not allowed", 405);
    }

    if (path === "/api/archives") return method === "GET" ? listArchives(request, env) : errorResponse("Method not allowed", 405);
    const archiveDeleteMatch = path.match(/^\/api\/archives\/([^/]+)$/);
    if (archiveDeleteMatch) return method === "DELETE" ? deleteArchiveByMasterGM(request, env, archiveDeleteMatch[1]) : errorResponse("Method not allowed", 405);

    if (path === "/api/stats/monthly") return method === "GET" ? getMonthlyStats(request, env) : errorResponse("Method not allowed", 405);
    if (path === "/api/notifications") return method === "GET" ? listNotifications(request, env) : errorResponse("Method not allowed", 405);
    if (path === "/api/notifications/read") return method === "POST" ? markNotificationRead(request, env) : errorResponse("Method not allowed", 405);
    if (path === "/api/push/subscribe") return method === "POST" ? subscribePush(request, env) : errorResponse("Method not allowed", 405);
    if (path === "/api/upload/inquiry-image") return method === "POST" ? uploadInquiryImage(request, env) : errorResponse("Method not allowed", 405);

    const attachmentMatch = path.match(/^\/api\/attachments\/([^/]+)$/);
    if (attachmentMatch) return method === "GET" ? getInquiryAttachment(request, env, attachmentMatch[1]) : errorResponse("Method not allowed", 405);

    if (path === "/api" || path.startsWith("/api/")) return errorResponse("API endpoint not found", 404);
    if (!env.ASSETS) return new Response("ASSETS 바인딩이 연결되지 않았습니다.", { status: 500 });
    return env.ASSETS.fetch(request);
  }
};

/* =========================
   EMAIL SYSTEM
========================= */

async function sendEmail(env, { to, subject, body }) {
  if (!env.MAIL_API_URL || !env.MAIL_API_SECRET) {
    throw new Error("메일 환경변수(MAIL_API_URL 또는 SECRET)가 설정되지 않았습니다.");
  }

  const response = await fetch(env.MAIL_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      key: env.MAIL_API_SECRET,
      to,
      subject,
      body
    }),
    redirect: "follow"
  });

  const text = await response.text();

  if (!response.ok) {
    throw new Error(`메일 서버 응답 오류 (${response.status}): ${text.slice(0, 80)}`);
  }

  let result = {};
  try {
    result = JSON.parse(text);
  } catch {
    throw new Error("메일 서버가 올바른 JSON을 반환하지 않았습니다.");
  }

  if (result.success === false || result.error) {
    throw new Error(result.error || result.message || "메일 발송 거부됨");
  }

  return true;
}

async function sendVerificationCode(request, env) {
  try {
    if (!requireSameOrigin(request)) {
      return errorResponse("잘못된 요청입니다.", 403);
    }

    const data = await request.json();
    const email = String(data.email || "").trim().toLowerCase();
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailPattern.test(email) || email.length > 254) {
      return errorResponse("올바른 이메일 주소를 입력해 주세요.");
    }

    const existingEmail = await env.DB.prepare(`
      SELECT id
      FROM users
      WHERE email = ? COLLATE NOCASE
      LIMIT 1
    `)
      .bind(email)
      .first();

    if (existingEmail) {
      return errorResponse("이미 가입된 이메일 주소입니다.", 409);
    }

    await ensureVerificationTable(env);

    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

    await env.DB.prepare(`
      INSERT INTO email_verifications (email, code, verified, expires_at)
      VALUES (?, ?, 0, ?)
      ON CONFLICT(email) DO UPDATE SET
        code = excluded.code,
        verified = 0,
        expires_at = excluded.expires_at
    `)
      .bind(email, code, expiresAt)
      .run();

    await sendEmail(env, {
      to: email,
      subject: "[셀레리아] 회원가입 이메일 인증번호 안내",
      body:
        `안녕하세요. 셀레리아입니다.\n\n` +
        `회원가입 인증번호는 [${code}] 입니다.\n` +
        `5분 이내에 회원가입 창에 입력해 주세요.`
    });

    return json({
      success: true,
      message: "인증번호를 보냈습니다."
    });
  } catch (error) {
    console.error("인증번호 발송 오류:", error);
    return errorResponse(`발송 실패: ${error.message}`, 500);
  }
}

async function verifyEmailCode(request, env) {
  try {
    if (!requireSameOrigin(request)) {
      return errorResponse("잘못된 요청입니다.", 403);
    }

    const data = await request.json();
    const email = String(data.email || "").trim().toLowerCase();
    const code = String(data.code || "").trim();

    if (!email || !code) {
      return errorResponse("이메일과 인증번호를 입력해 주세요.");
    }

    if (!/^\d{6}$/.test(code)) {
      return errorResponse("인증번호는 6자리 숫자만 입력해 주세요.");
    }

    await ensureVerificationTable(env);

    const record = await env.DB.prepare(`
      SELECT code, expires_at
      FROM email_verifications
      WHERE email = ?
      LIMIT 1
    `)
      .bind(email)
      .first();

    if (!record) {
      return errorResponse("인증번호 발송 내역이 없습니다. 다시 요청해 주세요.");
    }

    if (new Date(record.expires_at) < new Date()) {
      return errorResponse("인증 시간이 만료되었습니다. 인증번호를 다시 받아주세요.");
    }

    if (record.code !== code) {
      return errorResponse("인증번호가 일치하지 않습니다.");
    }

    const extendedExpires = new Date(Date.now() + 30 * 60 * 1000).toISOString();

    await env.DB.prepare(`
      UPDATE email_verifications
      SET verified = 1, expires_at = ?
      WHERE email = ?
    `)
      .bind(extendedExpires, email)
      .run();

    return json({
      success: true,
      message: "인증이 완료되었습니다."
    });
  } catch (error) {
    console.error("인증번호 확인 오류:", error);
    return errorResponse("인증 확인 중 오류가 발생했습니다.", 500);
  }
}

async function sendResetPasswordCode(request, env) {
  try {
    if (!requireSameOrigin(request)) {
      return errorResponse("잘못된 요청입니다.", 403);
    }

    const data = await request.json();
    const email = String(data.email || "").trim().toLowerCase();
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailPattern.test(email) || email.length > 254) {
      return errorResponse("올바른 이메일 주소를 입력해 주세요.");
    }

    const user = await env.DB.prepare(`
      SELECT id, username, nickname
      FROM users
      WHERE email = ? COLLATE NOCASE
      LIMIT 1
    `).bind(email).first();

    if (!user) {
      return errorResponse("해당 이메일로 가입된 계정을 찾을 수 없습니다.", 404);
    }

    await ensureVerificationTable(env);

    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    await env.DB.prepare(`
      INSERT INTO email_verifications (email, code, verified, expires_at)
      VALUES (?, ?, 0, ?)
      ON CONFLICT(email) DO UPDATE SET
        code = excluded.code,
        verified = 0,
        expires_at = excluded.expires_at
    `).bind(email, code, expiresAt).run();

    await sendEmail(env, {
      to: email,
      subject: "[셀레리아] 비밀번호 재설정 인증번호 안내",
      body:
        `안녕하세요. 셀레리아입니다.\n\n` +
        `비밀번호 재설정 인증번호는 [${code}] 입니다.\n` +
        `10분 이내에 입력해 주세요.`
    });

    return json({
      success: true,
      message: "비밀번호 재설정 인증번호가 발송되었습니다. (10분간 유효)"
    });
  } catch (error) {
    console.error("비밀번호 재설정 인증번호 오류:", error);
    return errorResponse(`발송 실패: ${error.message}`, 500);
  }
}

async function confirmResetPassword(request, env) {
  try {
    if (!requireSameOrigin(request)) {
      return errorResponse("잘못된 요청입니다.", 403);
    }

    await ensureVerificationTable(env);

    const data = await request.json();
    const email = String(data.email || "").trim().toLowerCase();
    const code = String(data.code || "").trim();
    const newPassword = String(data.newPassword || "");
    const newPasswordConfirm = String(data.newPasswordConfirm ?? newPassword);

    if (!email || !code || !newPassword) {
      return errorResponse("이메일, 인증번호, 새 비밀번호를 모두 입력해 주세요.");
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      return errorResponse("새 비밀번호는 8~128자로 입력해 주세요.");
    }
    if (newPassword !== newPasswordConfirm) {
      return errorResponse("새 비밀번호 확인이 일치하지 않습니다.");
    }

    const record = await env.DB.prepare(`
      SELECT email, code, expires_at
      FROM email_verifications
      WHERE email = ?
      LIMIT 1
    `).bind(email).first();

    if (!record) return errorResponse("먼저 인증번호를 요청해 주세요.");
    if (new Date(record.expires_at) < new Date()) return errorResponse("인증번호가 만료되었습니다. 다시 요청해 주세요.");
    if (record.code !== code) return errorResponse("인증번호가 일치하지 않습니다.");

    const user = await env.DB.prepare(`
      SELECT id, username, nickname, role
      FROM users
      WHERE email = ? COLLATE NOCASE
      LIMIT 1
    `).bind(email).first();
    if (!user) return errorResponse("해당 이메일로 가입된 계정을 찾을 수 없습니다.", 404);

    const passwordHash = await hashPassword(newPassword);
    const now = new Date().toISOString();

    await env.DB.batch([
      env.DB.prepare(`UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`).bind(passwordHash, now, user.id),
      env.DB.prepare(`UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`).bind(now, user.id),
      env.DB.prepare(`DELETE FROM email_verifications WHERE email = ?`).bind(email)
    ]);

    await writeAuditLog(env, request, user, {
      action: "USER_PASSWORD_RESET",
      targetType: "USER",
      targetId: user.id,
      detail: { email, username: user.username }
    });

    return json({ success: true, message: "비밀번호가 변경되었습니다. 새 비밀번호로 로그인해 주세요." });
  } catch (error) {
    console.error("비밀번호 변경 오류:", error);
    return errorResponse("비밀번호 변경 중 오류가 발생했습니다.", 500);
  }
}

/* =========================
   PASSWORD & TOKEN SYSTEM
========================= */

function toBase64(bytes) {
  return btoa(String.fromCharCode(...bytes));
}

function fromBase64(value) {
  return Uint8Array.from(
    atob(value),
    char => char.charCodeAt(0)
  );
}

async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const hash = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt,
      iterations: 100000,
      hash: "SHA-256"
    },
    key,
    256
  );

  return [
    "pbkdf2_sha256",
    "100000",
    toBase64(salt),
    toBase64(new Uint8Array(hash))
  ].join("$");
}

async function verifyPassword(password, storedHash) {
  try {
    if (typeof storedHash !== "string") return false;
    const parts = storedHash.split("$");
    if (parts.length !== 4 || parts[0] !== "pbkdf2_sha256" || parts[1] !== "100000") {
      return false;
    }

    const salt = fromBase64(parts[2]);
    const originalHash = fromBase64(parts[3]);
    if (salt.length !== 16 || originalHash.length !== 32) return false;

    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(password),
      "PBKDF2",
      false,
      ["deriveBits"]
    );
    const result = await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        salt,
        iterations: 100000,
        hash: "SHA-256"
      },
      key,
      256
    );
    const newHash = new Uint8Array(result);

    let difference = 0;
    for (let i = 0; i < originalHash.length; i++) {
      difference |= originalHash[i] ^ newHash[i];
    }
    return difference === 0;
  } catch {
    return false;
  }
}

function createSessionToken() {
  return toBase64(crypto.getRandomValues(new Uint8Array(32)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
}

async function hashToken(token) {
  const result = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token)
  );
  return toBase64(new Uint8Array(result));
}

function getCookie(request, name) {
  const cookieHeader = request.headers.get("Cookie") || "";
  for (const cookie of cookieHeader.split(";")) {
    const separator = cookie.indexOf("=");
    if (separator === -1) continue;
    const key = cookie.slice(0, separator).trim();
    const value = cookie.slice(separator + 1).trim();
    if (key === name) return value;
  }
  return null;
}

function createSessionCookie(token) {
  return [
    `${SESSION_COOKIE}=${token}`,
    "HttpOnly",
    "Secure",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${SESSION_DURATION}`
  ].join("; ");
}

function clearSessionCookie() {
  return [
    `${SESSION_COOKIE}=`,
    "HttpOnly",
    "Secure",
    "SameSite=Lax",
    "Path=/",
    "Max-Age=0"
  ].join("; ");
}

async function recordLogin(env, request, identifier, userId, status) {
  await env.DB.prepare(`
    INSERT INTO login_logs (
      id,
      user_id,
      email,
      status,
      ip_address,
      user_agent
    )
    VALUES (?, ?, ?, ?, ?, ?)
  `)
    .bind(
      crypto.randomUUID(),
      userId,
      identifier,
      status,
      request.headers.get("CF-Connecting-IP"),
      request.headers.get("User-Agent")
    )
    .run();
}

function validateUsername(username) {
  const length = Array.from(username).length;
  return (
    length >= 1 &&
    length <= 20 &&
    !/[\u0000-\u001F\u007F\s]/.test(username)
  );
}

function validateNickname(nickname) {
  return (
    /^[가-힣0-9]{1,10}$/.test(nickname) ||
    /^[A-Za-z0-9]{1,20}$/.test(nickname)
  );
}

async function registerUser(request, env) {
  try {
    if (!requireSameOrigin(request)) {
      return errorResponse("잘못된 요청입니다.", 403);
    }

    const data = await request.json();
    const email = String(data.email || "").trim().toLowerCase();
    const username = String(data.username || "").trim();
    const nickname = String(data.nickname || "").trim();
    const password = String(data.password || "");
    const passwordConfirm = String(data.passwordConfirm || "");
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailPattern.test(email) || email.length > 254) {
      return errorResponse("올바른 이메일 주소를 입력해 주세요.");
    }

    await ensureVerificationTable(env);
    const verification = await env.DB.prepare(`
      SELECT verified, expires_at
      FROM email_verifications
      WHERE email = ?
      LIMIT 1
    `)
      .bind(email)
      .first();

    if (
      !verification ||
      verification.verified !== 1 ||
      new Date(verification.expires_at) < new Date()
    ) {
      return errorResponse("이메일 인증을 먼저 완료해 주세요.");
    }

    if (!validateUsername(username)) {
      return errorResponse("게이머태그는 1~20자로 입력해 주세요.");
    }

    if (!validateNickname(nickname)) {
      return errorResponse("닉네임은 한글 10자 또는 영문 20자 이내로 입력해 주세요. 숫자를 함께 사용할 수 있습니다.");
    }

    if (password.length < 8 || password.length > 128) {
      return errorResponse("비밀번호는 8~128자로 입력해 주세요.");
    }

    if (password !== passwordConfirm) {
      return errorResponse("비밀번호가 일치하지 않습니다.");
    }

    const existingEmail = await env.DB.prepare(`
      SELECT id FROM users WHERE email = ? COLLATE NOCASE LIMIT 1
    `).bind(email).first();
    if (existingEmail) {
      return errorResponse("이미 가입된 이메일 주소입니다.", 409);
    }

    const existingUsername = await env.DB.prepare(`
      SELECT id FROM users WHERE username = ? COLLATE NOCASE LIMIT 1
    `).bind(username).first();
    if (existingUsername) {
      return errorResponse("이미 사용 중인 게이머태그입니다.", 409);
    }

    const existingNickname = await env.DB.prepare(`
      SELECT id FROM users WHERE nickname = ? COLLATE NOCASE LIMIT 1
    `).bind(nickname).first();
    if (existingNickname) {
      return errorResponse("이미 사용 중인 닉네임입니다.", 409);
    }

    const passwordHash = await hashPassword(password);
    const userId = crypto.randomUUID();

    await env.DB.prepare(`
      INSERT INTO users (
        id,
        email,
        username,
        nickname,
        password_hash,
        role
      )
      VALUES (?, ?, ?, ?, ?, 'USER')
    `)
      .bind(userId, email, username, nickname, passwordHash)
      .run();

    await env.DB.prepare(`
      DELETE FROM email_verifications WHERE email = ?
    `).bind(email).run();

    return json({
      success: true,
      message: "회원가입이 완료되었습니다."
    }, 201);
  } catch (error) {
    console.error("회원가입 오류:", error);
    if (error.message && error.message.includes("UNIQUE")) {
      return errorResponse("이미 사용 중인 이메일, 게이머태그 또는 닉네임입니다.", 409);
    }
    return errorResponse("회원가입 처리 중 오류가 발생했습니다.", 500);
  }
}

async function loginUser(request, env) {
  try {
    if (!requireSameOrigin(request)) {
      return errorResponse("잘못된 요청입니다.", 403);
    }

    const data = await request.json();
    const username = String(data.username || "").trim();
    const password = String(data.password || "");

    if (!validateUsername(username) || password.length < 8 || password.length > 128) {
      return errorResponse("아이디 또는 비밀번호를 확인해 주세요.");
    }

    const user = await env.DB.prepare(`
      SELECT id, username, email, password_hash
      FROM users
      WHERE username = ? COLLATE NOCASE
      LIMIT 1
    `).bind(username).first();

    if (!user) {
      await hashPassword(password);
      await recordLogin(env, request, username, null, "failure");
      return errorResponse("아이디 또는 비밀번호가 올바르지 않습니다.", 401);
    }

    const passwordValid = await verifyPassword(password, user.password_hash);
    if (!passwordValid) {
      await recordLogin(env, request, user.email, user.id, "failure");
      return errorResponse("아이디 또는 비밀번호가 올바르지 않습니다.", 401);
    }

    const token = createSessionToken();
    const tokenHash = await hashToken(token);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SESSION_DURATION * 1000).toISOString();

    await env.DB.prepare(`
      INSERT INTO sessions (
        id,
        user_id,
        token_hash,
        expires_at,
        last_seen_at
      )
      VALUES (?, ?, ?, ?, ?)
    `)
      .bind(crypto.randomUUID(), user.id, tokenHash, expiresAt, now.toISOString())
      .run();

    await recordLogin(env, request, user.email, user.id, "success");

    return json({
      success: true,
      message: "로그인되었습니다.",
      user: {
        id: user.id,
        username: user.username
      }
    }, 200, {
      "Set-Cookie": createSessionCookie(token)
    });
  } catch (error) {
    console.error("로그인 오류:", error);
    return errorResponse("로그인 처리 중 오류가 발생했습니다.", 500);
  }
}

async function getCurrentUser(request, env) {
  const token = getCookie(request, SESSION_COOKIE);
  if (!token) return null;

  const tokenHash = await hashToken(token);
  const now = new Date().toISOString();

  const session = await env.DB.prepare(`
    SELECT
      sessions.id AS session_id,
      users.id AS user_id,
      users.username AS username,
      users.nickname AS nickname,
      users.email AS email,
      users.role AS role,
      users.created_at AS created_at
    FROM sessions
    INNER JOIN users
      ON users.id = sessions.user_id
    WHERE sessions.token_hash = ?
      AND sessions.revoked_at IS NULL
      AND sessions.expires_at > ?
    LIMIT 1
  `)
    .bind(tokenHash, now)
    .first();

  if (!session) return null;

  await env.DB.prepare(`
    UPDATE sessions
    SET last_seen_at = ?
    WHERE id = ?
  `).bind(now, session.session_id).run();

  const tempUser = {
    id: session.user_id,
    username: session.username,
    role: normalizeRole(session.role)
  };
  const role = isMasterGM(tempUser) ? "GM" : tempUser.role;

  await ensureSupportTables(env);
  const statsPerm = await env.DB.prepare(`
    SELECT user_id FROM stats_view_permissions WHERE user_id = ? LIMIT 1
  `).bind(session.user_id).first();

  const user = {
    id: session.user_id,
    username: session.username,
    nickname: session.nickname || session.username,
    email: session.email,
    role,
    roleName: ROLE_NAMES[role],
    createdAt: session.created_at
  };

  const master = isMasterGM(user);
  return {
    ...user,
    isMasterGM: master,
    canManageRoles: canManageRoles(user),
    canViewStats: role === "GM" || master || Boolean(statsPerm),
    canViewArchive: role === "GM" || master
  };
}

async function checkSession(request, env) {
  try {
    const user = await getCurrentUser(request, env);
    if (!user) {
      return json({ success: true, loggedIn: false });
    }
    return json({ success: true, loggedIn: true, user });
  } catch (error) {
    console.error("세션 확인 오류:", error);
    return errorResponse("로그인 상태를 확인할 수 없습니다.", 500);
  }
}

async function logoutUser(request, env) {
  try {
    if (!requireSameOrigin(request)) {
      return errorResponse("잘못된 요청입니다.", 403);
    }

    const token = getCookie(request, SESSION_COOKIE);
    if (token) {
      const tokenHash = await hashToken(token);
      await env.DB.prepare(`
        UPDATE sessions
        SET revoked_at = ?
        WHERE token_hash = ?
          AND revoked_at IS NULL
      `).bind(new Date().toISOString(), tokenHash).run();
    }

    return json({
      success: true,
      message: "로그아웃되었습니다."
    }, 200, {
      "Set-Cookie": clearSessionCookie()
    });
  } catch (error) {
    console.error("로그아웃 오류:", error);
    return errorResponse("로그아웃 처리 중 오류가 발생했습니다.", 500);
  }
}

async function getMemberList(request, env) {
  try {
    const actor = await getCurrentUser(request, env);
    if (!actor) return errorResponse("로그인이 필요합니다.", 401);
    if (!canManageRoles(actor)) return errorResponse("회원 관리 권한이 없습니다.", 403);

    const result = await env.DB.prepare(`
      SELECT id, username, nickname, email, role, created_at
      FROM users
      ORDER BY created_at DESC
      LIMIT 200
    `).all();

    const members = (result.results || []).map(member => {
      const role = isMasterGM(member) ? "GM" : normalizeRole(member.role);
      return {
        id: member.id,
        username: member.username,
        nickname: member.nickname || member.username,
        email: member.email,
        role,
        roleName: ROLE_NAMES[role],
        isMasterGM: isMasterGM(member),
        createdAt: member.created_at
      };
    });

    return json({ success: true, members });
  } catch (error) {
    console.error("회원 목록 오류:", error);
    return errorResponse("회원 목록을 불러오지 못했습니다.", 500);
  }
}

async function getPublicMemberProfile(request, env, userId) {
  try {
    const actor = await getCurrentUser(request, env);
    if (!actor) return errorResponse("로그인이 필요합니다.", 401);
    if (!userId) return errorResponse("회원 정보가 필요합니다.");

    const member = await env.DB.prepare(`
      SELECT id, username, nickname, role, created_at
      FROM users
      WHERE id = ?
      LIMIT 1
    `).bind(userId).first();

    if (!member) return errorResponse("회원을 찾을 수 없습니다.", 404);

    const role = isMasterGM(member) ? "GM" : normalizeRole(member.role);
    return json({
      success: true,
      member: {
        id: member.id,
        username: member.username,
        nickname: member.nickname || member.username,
        role,
        roleName: ROLE_NAMES[role],
        createdAt: member.created_at
      }
    });
  } catch (error) {
    console.error("공개 프로필 조회 오류:", error);
    return errorResponse("회원 프로필을 불러오지 못했습니다.", 500);
  }
}

async function changeMemberRole(request, env) {
  try {
    if (!requireSameOrigin(request)) {
      return errorResponse("잘못된 요청입니다.", 403);
    }

    const actor = await getCurrentUser(request, env);
    if (!actor) return errorResponse("로그인이 필요합니다.", 401);
    if (!canManageRoles(actor)) return errorResponse("권한 변경 권한이 없습니다.", 403);

    const data = await request.json();
    const targetId = String(data.userId || "").trim();
    const newRole = String(data.role || "").toUpperCase();

    if (!targetId || !ROLES.includes(newRole)) {
      return errorResponse("올바른 회원 또는 권한을 선택해 주세요.");
    }

    const target = await env.DB.prepare(`
      SELECT id, username, role
      FROM users
      WHERE id = ?
      LIMIT 1
    `).bind(targetId).first();

    if (!target) return errorResponse("회원을 찾을 수 없습니다.", 404);

    const oldRole = normalizeRole(target.role);
    const actorIsMaster = isMasterGM(actor);
    const targetIsMaster = isMasterGM(target);

    if (targetIsMaster) {
      return errorResponse("최초 관리자의 권한은 변경할 수 없습니다.", 403);
    }
    if (newRole === "GM" && !actorIsMaster) {
      return errorResponse("GM 권한은 최초 관리자만 부여할 수 있습니다.", 403);
    }
    if (oldRole === "GM" && !actorIsMaster) {
      return errorResponse("다른 GM의 권한을 변경하거나 회수할 수 없습니다. 최초 관리자만 가능합니다.", 403);
    }

    if (oldRole === newRole) {
      return json({
        success: true,
        message: "이미 동일한 권한입니다.",
        user: {
          id: targetId,
          username: target.username,
          role: newRole,
          roleName: ROLE_NAMES[newRole]
        }
      });
    }
    await env.DB.prepare(`
      UPDATE users
      SET role = ?, updated_at = ?
      WHERE id = ?
    `).bind(newRole, new Date().toISOString(), targetId).run();

    await writeAuditLog(env, request, actor, {
      action: "ROLE_CHANGE",
      targetType: "USER",
      targetId,
      detail: {
        targetUsername: target.username,
        oldRole,
        newRole
      }
    });

    return json({
      success: true,
      message: "회원 권한이 변경되었습니다.",
      user: {
        id: targetId,
        username: target.username,
        role: newRole,
        roleName: ROLE_NAMES[newRole]
      }
    });
  } catch (error) {
    console.error("권한 변경 오류:", error);
    return errorResponse("회원 권한 변경에 실패했습니다.", 500);
  }
}

async function deleteMemberByMasterGM(request, env, targetUserId) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const actor = await getCurrentUser(request, env);
    if (!actor) return errorResponse("로그인이 필요합니다.", 401);
    if (!isMasterGM(actor)) return errorResponse("회원 정보 삭제는 최초 관리자(HWARIN1824)만 수행할 수 있습니다.", 403);

    const targetId = String(targetUserId || "").trim();
    const target = await env.DB.prepare(`SELECT id, username, nickname, role FROM users WHERE id = ? LIMIT 1`).bind(targetId).first();
    if (!target) return errorResponse("회원을 찾을 수 없습니다.", 404);
    if (isMasterGM(target) || target.id === actor.id) return errorResponse("최초 관리자 본인의 계정은 삭제할 수 없습니다.", 403);

    await ensureSupportTables(env);
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM sessions WHERE user_id = ?`).bind(targetId),
      env.DB.prepare(`DELETE FROM notifications WHERE recipient_id = ?`).bind(targetId),
      env.DB.prepare(`DELETE FROM push_subscriptions WHERE user_id = ?`).bind(targetId),
      env.DB.prepare(`DELETE FROM stats_view_permissions WHERE user_id = ?`).bind(targetId),
      env.DB.prepare(`DELETE FROM users WHERE id = ?`).bind(targetId)
    ]);

    await writeAuditLog(env, request, actor, {
      action: "USER_MASTER_DELETE",
      targetType: "USER",
      targetId,
      detail: { deletedUsername: target.username, deletedNickname: target.nickname, deletedRole: target.role }
    });

    return json({ success: true, message: `회원 [${target.nickname} (${target.username})] 계정이 영구 삭제되었습니다.` });
  } catch {
    return errorResponse("회원 정보 삭제 중 오류가 발생했습니다.", 500);
  }
}

async function changeNickname(request, env) {
  try {
    if (!requireSameOrigin(request)) {
      return errorResponse("잘못된 요청입니다.", 403);
    }

    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    const data = await request.json();
    const nickname = String(data.nickname || "").trim();

    if (!validateNickname(nickname)) {
      return errorResponse("닉네임은 한글 10자 또는 영문 20자 이내로 입력해 주세요. 숫자를 함께 사용할 수 있습니다.");
    }

    const existingNickname = await env.DB.prepare(`
      SELECT id
      FROM users
      WHERE nickname = ? COLLATE NOCASE
        AND id != ?
      LIMIT 1
    `).bind(nickname, user.id).first();

    if (existingNickname) {
      return errorResponse("이미 사용 중인 닉네임입니다.", 409);
    }

    await env.DB.prepare(`
      UPDATE users
      SET nickname = ?, updated_at = ?
      WHERE id = ?
    `).bind(nickname, new Date().toISOString(), user.id).run();

    return json({
      success: true,
      message: "닉네임이 변경되었습니다.",
      user: {
        id: user.id,
        username: user.username,
        nickname
      }
    });
  } catch (error) {
    console.error("닉네임 변경 오류:", error);
    if (error.message && error.message.includes("UNIQUE")) {
      return errorResponse("이미 사용 중인 닉네임입니다.", 409);
    }
    return errorResponse("닉네임 변경에 실패했습니다.", 500);
  }
}

/* =========================
   INQUIRY & CHAT SYSTEM
========================= */

async function createInquiry(request, env) {
  try {
    if (!requireSameOrigin(request)) {
      return errorResponse("잘못된 요청입니다.", 403);
    }

    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    await ensureSupportTables(env);

    const data = await request.json();
    const inquiryType = normalizeInquiryType(data.inquiryType || data.type);
    const content = String(data.content || "").trim();
    const customTitle = String(data.title || "").trim();
    const attachments = Array.isArray(data.attachments) ? data.attachments.slice(0, 10) : [];

    if (!inquiryType || !INQUIRY_TYPES.includes(inquiryType)) {
      return errorResponse("올바른 문의 유형(기타, 복구, 이벤트, 공지, 버그, 캐시)을 선택해 주세요.");
    }

    if (!content || content.length > 10000) {
      return errorResponse("문의 내용을 1~10,000자 이내로 입력해 주세요.");
    }

    const now = new Date().toISOString();
    const inquiryId = crypto.randomUUID();
    const gamertag = user.username;
    const title = customTitle || formatInquiryTitle(inquiryType, gamertag);

    await env.DB.prepare(`
      INSERT INTO inquiries (
        id,
        author_id,
        author_gamertag,
        author_nickname,
        inquiry_type,
        title,
        content,
        attachments_json,
        status,
        handling_mode,
        primary_handler_id,
        primary_handler_role,
        primary_handler_name,
        gm_handler_id,
        gm_handler_name,
        created_at,
        updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'UNASSIGNED', 'UNASSIGNED', NULL, NULL, NULL, NULL, NULL, ?, ?)
    `)
      .bind(
        inquiryId,
        user.id,
        gamertag,
        user.nickname,
        inquiryType,
        title,
        content,
        JSON.stringify(attachments),
        now,
        now
      )
      .run();

    await env.DB.prepare(`
      INSERT INTO inquiry_messages (
        id,
        inquiry_id,
        sender_id,
        sender_gamertag,
        sender_nickname,
        sender_role,
        message,
        attachments_json,
        created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
      .bind(
        crypto.randomUUID(),
        inquiryId,
        user.id,
        gamertag,
        user.nickname,
        user.role,
        content,
        JSON.stringify(attachments),
        now
      )
      .run();

    const gmIds = await getAllGMIds(env);
    const managerIds = await getManagerIdsForType(env, inquiryType);
    const recipients = [...new Set([...gmIds, ...managerIds])].filter((id) => id !== user.id);

    await createNotificationsForUsers(env, recipients, {
      category: "NEW_INQUIRY",
      title: `신규 [${INQUIRY_TYPE_LABELS[inquiryType]}] 미처리 문의`,
      body: `${gamertag}님이 [${INQUIRY_TYPE_LABELS[inquiryType]}] 문의를 등록했습니다.`,
      inquiryId,
      inquiryType,
      actorName: gamertag,
      targetGamertag: gamertag
    });

    await writeAuditLog(env, request, user, {
      action: "INQUIRY_CREATE",
      targetType: "INQUIRY",
      targetId: inquiryId,
      detail: { inquiryType, authorGamertag: gamertag }
    });

    const created = await env.DB.prepare(`
      SELECT * FROM inquiries WHERE id = ? LIMIT 1
    `).bind(inquiryId).first();

    return json({
      success: true,
      message: "문의가 등록되었습니다.",
      inquiry: formatInquiryForRole(user, created)
    }, 201);
  } catch (error) {
    console.error("문의 등록 오류:", error);
    return errorResponse("문의 등록 중 오류가 발생했습니다.", 500);
  }
}

async function listInquiries(request, env) {
  try {
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    await ensureSupportTables(env);

    const url = new URL(request.url);
    const filterType = normalizeInquiryType(url.searchParams.get("type"));
    const onlyUnassigned = url.searchParams.get("unassigned") === "1";

    const rows = await env.DB.prepare(`
      SELECT *
      FROM inquiries
      WHERE status != 'ARCHIVED'
      ORDER BY created_at DESC
      LIMIT 300
    `).all();

    const allowed = [];
    for (const row of rows.results || []) {
      if (filterType && row.inquiry_type !== filterType) continue;
      if (onlyUnassigned && (row.status !== "UNASSIGNED" || row.primary_handler_id)) continue;

      const permitted = await canViewInquiry(env, user, row);
      if (!permitted) continue;

      const collab = isManager(user) ? await getCollaboratorRecord(env, row.id, user.id) : null;
      allowed.push(formatInquiryForRole(user, row, collab));
    }

    return json({
      success: true,
      inquiries: allowed
    });
  } catch (error) {
    console.error("문의 목록 조회 오류:", error);
    return errorResponse("문의 목록을 불러오지 못했습니다.", 500);
  }
}

async function getInquiryDetail(request, env, inquiryId) {
  try {
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    await ensureSupportTables(env);

    const inquiry = await env.DB.prepare(`
      SELECT * FROM inquiries WHERE id = ? LIMIT 1
    `).bind(inquiryId).first();

    if (!inquiry || inquiry.status === "ARCHIVED") {
      return errorResponse("문의를 찾을 수 없습니다.", 404);
    }

    const permitted = await canViewInquiry(env, user, inquiry);
    if (!permitted) {
      return errorResponse("해당 문의에 접근할 권한이 없습니다.", 403);
    }

    const collab = isManager(user) ? await getCollaboratorRecord(env, inquiry.id, user.id) : null;
    return json({
      success: true,
      inquiry: formatInquiryForRole(user, inquiry, collab)
    });
  } catch (error) {
    console.error("문의 상세 조회 오류:", error);
    return errorResponse("문의 상세 정보를 불러오지 못했습니다.", 500);
  }
}

async function getInquiryMessages(request, env, inquiryId) {
  try {
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    await ensureSupportTables(env);

    const inquiry = await env.DB.prepare(`
      SELECT * FROM inquiries WHERE id = ? LIMIT 1
    `).bind(inquiryId).first();

    if (!inquiry || inquiry.status === "ARCHIVED") {
      return errorResponse("문의를 찾을 수 없습니다.", 404);
    }

    const permitted = await canViewInquiry(env, user, inquiry);
    if (!permitted) {
      return errorResponse("상담 채팅을 열람할 권한이 없습니다.", 403);
    }

    const messages = await env.DB.prepare(`
      SELECT
        id,
        inquiry_id,
        sender_id,
        sender_gamertag,
        sender_nickname,
        sender_role,
        message,
        attachments_json,
        created_at
      FROM inquiry_messages
      WHERE inquiry_id = ?
      ORDER BY created_at ASC
      LIMIT 500
    `).bind(inquiryId).all();

    return json({
      success: true,
      messages: (messages.results || []).map((m) => ({
        id: m.id,
        inquiryId: m.inquiry_id,
        senderGamertag: m.sender_gamertag,
        senderNickname: m.sender_nickname,
        senderRole: m.sender_role,
        message: m.message,
        attachments: safeParseJson(m.attachments_json, []),
        createdAt: m.created_at
      }))
    });
  } catch (error) {
    console.error("채팅 조회 오류:", error);
    return errorResponse("채팅 내역을 불러오지 못했습니다.", 500);
  }
}

async function postInquiryMessage(request, env, inquiryId) {
  try {
    if (!requireSameOrigin(request)) {
      return errorResponse("잘못된 요청입니다.", 403);
    }

    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    await ensureSupportTables(env);

    const inquiry = await env.DB.prepare(`
      SELECT * FROM inquiries WHERE id = ? LIMIT 1
    `).bind(inquiryId).first();

    if (!inquiry || inquiry.status === "ARCHIVED") {
      return errorResponse("문의를 찾을 수 없습니다.", 404);
    }

    const canSpeak = await canSpeakInInquiry(env, user, inquiry);
    if (!canSpeak) {
      return errorResponse("해당 문의 채팅에 발언할 권한이 없습니다.", 403);
    }

    const data = await request.json();
    const message = String(data.message || "").trim();
    const attachments = Array.isArray(data.attachments) ? data.attachments.slice(0, 10) : [];

    if (!message && attachments.length === 0) {
      return errorResponse("메시지 내용을 입력해 주세요.");
    }

    const now = new Date().toISOString();
    const msgId = crypto.randomUUID();

    await env.DB.prepare(`
      INSERT INTO inquiry_messages (
        id,
        inquiry_id,
        sender_id,
        sender_gamertag,
        sender_nickname,
        sender_role,
        message,
        attachments_json,
        created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
      .bind(
        msgId,
        inquiryId,
        user.id,
        user.username,
        user.nickname,
        user.role,
        message,
        JSON.stringify(attachments),
        now
      )
      .run();

    await env.DB.prepare(`
      UPDATE inquiries SET updated_at = ? WHERE id = ?
    `).bind(now, inquiryId).run();

    const notifyTargets = new Set();
    if (inquiry.author_id && inquiry.author_id !== user.id) {
      notifyTargets.add(inquiry.author_id);
    }
    if (inquiry.primary_handler_id && inquiry.primary_handler_id !== user.id) {
      notifyTargets.add(inquiry.primary_handler_id);
    }
    if (inquiry.gm_handler_id && inquiry.gm_handler_id !== user.id) {
      notifyTargets.add(inquiry.gm_handler_id);
    }

    await createNotificationsForUsers(env, [...notifyTargets], {
      category: "CHAT_MESSAGE",
      title: `새 상담 메시지 (${inquiry.author_gamertag})`,
      body: `${user.nickname} (${user.role}): ${message.slice(0, 80)}`,
      inquiryId,
      inquiryType: inquiry.inquiry_type,
      actorName: user.nickname,
      targetGamertag: inquiry.author_gamertag
    });

    return json({
      success: true,
      messageItem: {
        id: msgId,
        inquiryId,
        senderGamertag: user.username,
        senderNickname: user.nickname,
        senderRole: user.role,
        message,
        attachments,
        createdAt: now
      }
    }, 201);
  } catch (error) {
    console.error("채팅 전송 오류:", error);
    return errorResponse("메시지 전송에 실패했습니다.", 500);
  }
}

async function claimInquiry(request, env, inquiryId) {
  try {
    if (!requireSameOrigin(request)) {
      return errorResponse("잘못된 요청입니다.", 403);
    }

    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);
    if (!isManager(user) && !isGM(user)) {
      return errorResponse("담당하기 권한이 없습니다.", 403);
    }

    await ensureSupportTables(env);

    const inquiry = await env.DB.prepare(`
      SELECT * FROM inquiries WHERE id = ? LIMIT 1
    `).bind(inquiryId).first();

    if (!inquiry || inquiry.status === "ARCHIVED") {
      return errorResponse("문의를 찾을 수 없습니다.", 404);
    }

    if (isManager(user)) {
      if (MANAGER_BLOCKED_TYPES.has(inquiry.inquiry_type) || !MANAGER_ALLOWED_TYPES.has(inquiry.inquiry_type)) {
        return errorResponse("해당 문의 유형은 MANAGER가 담당할 수 없습니다.", 403);
      }
    }

    if (inquiry.primary_handler_id && inquiry.primary_handler_id !== user.id) {
      if (!isGM(user)) {
        return errorResponse("이미 다른 담당자가 지정된 문의입니다.", 409);
      }
    }

    const now = new Date().toISOString();
    const nextMode = isGM(user) ? "GM_ONLY" : "MANAGER_ONLY";

    await env.DB.prepare(`
      UPDATE inquiries
      SET
        status = 'IN_PROGRESS',
        handling_mode = ?,
        primary_handler_id = ?,
        primary_handler_role = ?,
        primary_handler_name = ?,
        gm_handler_id = CASE WHEN ? = 'GM' THEN ? ELSE gm_handler_id END,
        gm_handler_name = CASE WHEN ? = 'GM' THEN ? ELSE gm_handler_name END,
        updated_at = ?
      WHERE id = ?
    `)
      .bind(
        nextMode,
        user.id,
        user.role,
        user.nickname,
        user.role,
        user.id,
        user.role,
        user.nickname,
        now,
        inquiryId
      )
      .run();

    await writeAuditLog(env, request, user, {
      action: "INQUIRY_CLAIM",
      targetType: "INQUIRY",
      targetId: inquiryId,
      detail: { handlingMode: nextMode, handlerName: user.nickname }
    });

    const updated = await env.DB.prepare(`SELECT * FROM inquiries WHERE id = ? LIMIT 1`).bind(inquiryId).first();
    return json({
      success: true,
      message: "문의를 담당하게 되었습니다.",
      inquiry: formatInquiryForRole(user, updated)
    });
  } catch (error) {
    console.error("문의 담당 지정 오류:", error);
    return errorResponse("담당 지정에 실패했습니다.", 500);
  }
}

async function callGMForInquiry(request, env, inquiryId) {
  try {
    if (!requireSameOrigin(request)) {
      return errorResponse("잘못된 요청입니다.", 403);
    }

    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);
    if (!isManager(user)) {
      return errorResponse("GM 호출은 MANAGER만 사용할 수 있습니다.", 403);
    }

    await ensureSupportTables(env);

    const inquiry = await env.DB.prepare(`
      SELECT * FROM inquiries WHERE id = ? LIMIT 1
    `).bind(inquiryId).first();

    if (!inquiry || inquiry.status === "ARCHIVED") {
      return errorResponse("문의를 찾을 수 없습니다.", 404);
    }

    const now = new Date().toISOString();
    const typeLabel = INQUIRY_TYPE_LABELS[inquiry.inquiry_type] || inquiry.inquiry_type;

    await env.DB.prepare(`
      UPDATE inquiries
      SET
        gm_called_at = ?,
        gm_called_by_id = ?,
        gm_called_by_name = ?,
        updated_at = ?
      WHERE id = ?
    `).bind(now, user.id, user.nickname, now, inquiryId).run();

    const gmIds = await getAllGMIds(env);
    const alertText = `${user.nickname}님이 ${inquiry.author_gamertag}님이 남기신 ${typeLabel} 문의를 대응하시던 중 GM을 호출하셨습니다. 확인 부탁드립니다.`;

    await createNotificationsForUsers(env, gmIds, {
      category: "GM_CALL",
      title: `GM 호출 요청 [${typeLabel}]`,
      body: alertText,
      inquiryId,
      inquiryType: inquiry.inquiry_type,
      actorName: user.nickname,
      targetGamertag: inquiry.author_gamertag
    });

    return json({
      success: true,
      message: "모든 GM에게 호출 알림을 전송했습니다.",
      notificationBody: alertText,
      calledAt: now
    });
  } catch (error) {
    console.error("GM 호출 오류:", error);
    return errorResponse("GM 호출 중 오류가 발생했습니다.", 500);
  }
}

async function generateArchiveNumber(env, archiveDate, gamertag) {
  const countRow = await env.DB.prepare(`
    SELECT COUNT(*) AS cnt
    FROM inquiry_archives
    WHERE archive_date = ?
  `).bind(archiveDate).first();

  const nextSeq = Number(countRow?.cnt || 0) + 1;
  const seqStr = String(nextSeq).padStart(3, "0");
  const cleanTag = sanitizeGamertagForArchive(gamertag);
  return {
    archiveNumber: `${archiveDate}_${seqStr}_${cleanTag}`,
    dailySeq: nextSeq
  };
}

async function incrementMonthlyStats(env, yearMonth, operators, inquiryId) {
  const now = new Date().toISOString();
  for (const op of operators) {
    if (!op || !op.id) continue;

    const existing = await env.DB.prepare(`
      SELECT id, handled_count, inquiry_ids_json
      FROM operator_monthly_stats
      WHERE year_month = ? AND operator_id = ?
      LIMIT 1
    `).bind(yearMonth, op.id).first();

    if (!existing) {
      await env.DB.prepare(`
        INSERT INTO operator_monthly_stats (
          id,
          year_month,
          operator_id,
          operator_name,
          operator_role,
          handled_count,
          inquiry_ids_json,
          updated_at
        )
        VALUES (?, ?, ?, ?, ?, 1, ?, ?)
      `)
        .bind(
          crypto.randomUUID(),
          yearMonth,
          op.id,
          op.name,
          op.role,
          JSON.stringify([inquiryId]),
          now
        )
        .run();
    } else {
      const ids = safeParseJson(existing.inquiry_ids_json, []);
      if (!ids.includes(inquiryId)) {
        ids.push(inquiryId);
      }
      await env.DB.prepare(`
        UPDATE operator_monthly_stats
        SET
          operator_name = ?,
          operator_role = ?,
          handled_count = ?,
          inquiry_ids_json = ?,
          updated_at = ?
        WHERE id = ?
      `)
        .bind(
          op.name,
          op.role,
          ids.length,
          JSON.stringify(ids),
          now,
          existing.id
        )
        .run();
    }
  }
}

async function moveInquiryToArchive(env, inquiry, {
  completionType,
  completedByUser,
  reportRecord = null
}) {
  const now = new Date();
  const nowIso = now.toISOString();
  const { ymd, yearMonth } = getKstDateParts(now);
  const { archiveNumber, dailySeq } = await generateArchiveNumber(env, ymd, inquiry.author_gamertag);

  const msgs = await env.DB.prepare(`
    SELECT * FROM inquiry_messages WHERE inquiry_id = ? ORDER BY created_at ASC
  `).bind(inquiry.id).all();

  const handlersList = [{
    id: completedByUser.id,
    name: completedByUser.nickname,
    role: completedByUser.role
  }];

  await env.DB.prepare(`
    INSERT INTO inquiry_archives (
      archive_number,
      archive_date,
      daily_seq,
      inquiry_id,
      author_id,
      author_gamertag,
      inquiry_type,
      title,
      content,
      attachments_json,
      messages_json,
      report_json,
      handled_by_ids_json,
      handled_by_names,
      completion_type,
      completed_by_id,
      completed_by_name,
      created_at,
      completed_at,
      updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
    .bind(
      archiveNumber,
      ymd,
      dailySeq,
      inquiry.id,
      inquiry.author_id,
      inquiry.author_gamertag,
      inquiry.inquiry_type,
      inquiry.title,
      inquiry.content,
      inquiry.attachments_json || "[]",
      JSON.stringify(msgs.results || []),
      reportRecord ? JSON.stringify(reportRecord) : null,
      JSON.stringify(handlersList.map((h) => h.id)),
      `${completedByUser.nickname}(${completedByUser.role})`,
      completionType,
      completedByUser.id,
      completedByUser.nickname,
      inquiry.created_at,
      nowIso,
      nowIso
    )
    .run();

  await env.DB.prepare(`
    UPDATE inquiries
    SET status = 'ARCHIVED', archived_at = ?, updated_at = ?
    WHERE id = ?
  `).bind(nowIso, nowIso, inquiry.id).run();

  await incrementMonthlyStats(env, yearMonth, handlersList, inquiry.id);

  await createNotificationsForUsers(env, [inquiry.author_id], {
    category: "STATUS_CHANGED",
    title: `문의 처리 완료 (${INQUIRY_TYPE_LABELS[inquiry.inquiry_type]})`,
    body: `${inquiry.author_gamertag}님의 문의 처리가 완료되었습니다.`,
    inquiryId: inquiry.id,
    inquiryType: inquiry.inquiry_type,
    actorName: completedByUser.nickname,
    targetGamertag: inquiry.author_gamertag
  });

  return archiveNumber;
}

async function completeInquiryDirectlyByGM(request, env, inquiryId) {
  try {
    if (!requireSameOrigin(request)) {
      return errorResponse("잘못된 요청입니다.", 403);
    }

    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);
    if (!isGM(user)) return errorResponse("GM 직접 처리 완료 권한이 없습니다.", 403);

    await ensureSupportTables(env);

    const inquiry = await env.DB.prepare(`
      SELECT * FROM inquiries WHERE id = ? LIMIT 1
    `).bind(inquiryId).first();

    if (!inquiry || inquiry.status === "ARCHIVED") {
      return errorResponse("문의를 찾을 수 없습니다.", 404);
    }

    const archiveNumber = await moveInquiryToArchive(env, inquiry, {
      completionType: "GM_DIRECT",
      completedByUser: user,
      reportRecord: null
    });

    await writeAuditLog(env, request, user, {
      action: "GM_DIRECT_COMPLETE",
      targetType: "INQUIRY_ARCHIVE",
      targetId: archiveNumber,
      detail: { inquiryId, authorGamertag: inquiry.author_gamertag }
    });

    return json({
      success: true,
      message: "GM 직접 처리가 완료되어 비공개 기록지로 이동되었습니다.",
      archiveNumber
    });
  } catch (error) {
    console.error("GM 직접 처리 오류:", error);
    return errorResponse("GM 직접 처리 완료에 실패했습니다.", 500);
  }
}

async function listArchives(request, env) {
  try {
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);
    if (!isGM(user)) return errorResponse("비공개 기록지는 GM만 열람할 수 있습니다.", 403);

    await ensureSupportTables(env);

    const rows = await env.DB.prepare(`
      SELECT *
      FROM inquiry_archives
      ORDER BY completed_at DESC
      LIMIT 300
    `).all();

    return json({
      success: true,
      archives: (rows.results || []).map((item) => ({
        archiveNumber: item.archive_number,
        inquiryId: item.inquiry_id,
        authorGamertag: item.author_gamertag,
        inquiryType: item.inquiry_type,
        inquiryTypeLabel: INQUIRY_TYPE_LABELS[item.inquiry_type] || item.inquiry_type,
        title: item.title,
        content: item.content,
        attachments: safeParseJson(item.attachments_json, []),
        messages: safeParseJson(item.messages_json, []),
        completedByName: item.completed_by_name,
        completedAt: item.completed_at
      })),
      canEditOrDelete: isMasterGM(user)
    });
  } catch (error) {
    console.error("기록지 조회 오류:", error);
    return errorResponse("비공개 기록지를 불러오지 못했습니다.", 500);
  }
}

async function deleteArchiveByMasterGM(request, env, archiveNumber) {
  try {
    if (!requireSameOrigin(request)) {
      return errorResponse("잘못된 요청입니다.", 403);
    }

    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    if (!isMasterGM(user)) {
      return errorResponse("비공개 기록지 삭제는 최초 관리자(HWARIN1824)만 수행할 수 있습니다.", 403);
    }

    await ensureSupportTables(env);

    const decodedArchiveNo = decodeURIComponent(archiveNumber || "").trim();
    const archive = await env.DB.prepare(`
      SELECT * FROM inquiry_archives WHERE archive_number = ? LIMIT 1
    `).bind(decodedArchiveNo).first();

    if (!archive) {
      return errorResponse("삭제할 기록지를 찾을 수 없습니다.", 404);
    }

    if (env.INQUIRY_BUCKET) {
      try {
        const urls = new Set(safeParseJson(archive.attachments_json, []));
        const archivedMsgs = safeParseJson(archive.messages_json, []);
        for (const m of archivedMsgs) {
          for (const u of safeParseJson(m.attachments_json, [])) {
            urls.add(u);
          }
        }

        for (const url of urls) {
          const match = String(url).match(/\/api\/attachments\/([^/?#]+)/);
          if (match && match[1]) {
            await env.INQUIRY_BUCKET.delete(decodeURIComponent(match[1]));
          }
        }
      } catch (r2Err) {
        console.error("기록지 R2 첨부파일 정리 경고:", r2Err);
      }
    }

    const inquiryId = archive.inquiry_id;

    await env.DB.batch([
      env.DB.prepare(`DELETE FROM inquiry_archives WHERE archive_number = ?`).bind(decodedArchiveNo),
      env.DB.prepare(`DELETE FROM inquiry_messages WHERE inquiry_id = ?`).bind(inquiryId),
      env.DB.prepare(`DELETE FROM inquiry_collaborators WHERE inquiry_id = ?`).bind(inquiryId),
      env.DB.prepare(`DELETE FROM inquiry_reports WHERE inquiry_id = ?`).bind(inquiryId),
      env.DB.prepare(`DELETE FROM notifications WHERE inquiry_id = ?`).bind(inquiryId),
      env.DB.prepare(`DELETE FROM inquiries WHERE id = ?`).bind(inquiryId)
    ]);

    await writeAuditLog(env, request, user, {
      action: "ARCHIVE_MASTER_DELETE",
      targetType: "INQUIRY_ARCHIVE",
      targetId: decodedArchiveNo,
      detail: {
        inquiryId,
        authorGamertag: archive.author_gamertag,
        title: archive.title
      }
    });

    return json({
      success: true,
      message: `기록지 [${decodedArchiveNo}] 및 관련 데이터가 영구 삭제되었습니다.`
    });
  } catch (error) {
    console.error("최초 관리자 기록지 삭제 오류:", error);
    return errorResponse("기록지 삭제 중 오류가 발생했습니다.", 500);
  }
}

async function getMonthlyStats(request, env) {
  try {
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);
    if (!user.canViewStats && !isGM(user)) {
      return errorResponse("월별 실적 열람 권한이 없습니다.", 403);
    }

    await ensureSupportTables(env);

    const url = new URL(request.url);
    const currentParts = getKstDateParts(new Date());
    const yearMonth = String(url.searchParams.get("month") || currentParts.yearMonth).trim();
    const year = String(url.searchParams.get("year") || yearMonth.slice(0, 4) || currentParts.year).trim();
    const master = isMasterGM(user);

    if (!/^\d{4}-\d{2}$/.test(yearMonth)) {
      return errorResponse("올바른 월(YYYY-MM) 형식을 입력해 주세요.");
    }

    const usersRes = await env.DB.prepare(`
      SELECT id, username, nickname, role
      FROM users
    `).all();

    const userMap = new Map();
    for (const u of usersRes.results || []) {
      const r = isMasterGM(u) ? "GM" : normalizeRole(u.role);
      userMap.set(u.id, {
        operatorId: u.id,
        gamertag: u.username,
        operatorName: u.nickname || u.username,
        currentRole: r,
        isFormer: r !== "MANAGER" && r !== "GM"
      });
    }

    if (!master) {
      const statsRes = await env.DB.prepare(`
        SELECT * FROM operator_monthly_stats WHERE year_month = ?
      `).bind(yearMonth).all();

      const statsMap = new Map();
      for (const s of statsRes.results || []) {
        statsMap.set(s.operator_id, Number(s.handled_count || 0));
      }

      const managerItems = [];
      for (const info of userMap.values()) {
        if (info.currentRole === "MANAGER") {
          managerItems.push({
            operatorId: info.operatorId,
            gamertag: info.gamertag,
            operatorName: info.operatorName,
            role: "MANAGER",
            yearMonth,
            handledCount: statsMap.get(info.operatorId) || 0
          });
        }
      }

      return json({
        success: true,
        isMasterView: false,
        yearMonth,
        items: managerItems
      });
    }

    const yearStatsRes = await env.DB.prepare(`
      SELECT *
      FROM operator_monthly_stats
      WHERE year_month LIKE ?
    `).bind(`${year}-%`).all();

    const matrixMap = new Map();

    for (const info of userMap.values()) {
      if (info.currentRole === "MANAGER" || info.currentRole === "GM") {
        matrixMap.set(info.operatorId, {
          operatorId: info.operatorId,
          gamertag: info.gamertag,
          operatorName: info.operatorName,
          roleLabel: info.currentRole,
          isFormer: false,
          months: Array(12).fill(0),
          totalCount: 0
        });
      }
    }

    for (const row of yearStatsRes.results || []) {
      const mIdx = Number(String(row.year_month).split("-")[1]) - 1;
      if (mIdx < 0 || mIdx > 11) continue;

      if (!matrixMap.has(row.operator_id)) {
        const uInfo = userMap.get(row.operator_id);
        matrixMap.set(row.operator_id, {
          operatorId: row.operator_id,
          gamertag: uInfo ? uInfo.gamertag : row.operator_id.slice(0, 8),
          operatorName: uInfo ? uInfo.operatorName : (row.operator_name || "탈퇴/변경자"),
          roleLabel: `전직(${row.operator_role || "STAFF"})`,
          isFormer: true,
          months: Array(12).fill(0),
          totalCount: 0
        });
      }

      const entry = matrixMap.get(row.operator_id);
      const cnt = Number(row.handled_count || 0);
      entry.months[mIdx] += cnt;
      entry.totalCount += cnt;
    }

    const selectedMonthIdx = Number(yearMonth.split("-")[1]) - 1;
    const allItems = [...matrixMap.values()].map((entry) => ({
      ...entry,
      role: entry.roleLabel,
      yearMonth,
      handledCount: selectedMonthIdx >= 0 && selectedMonthIdx <= 11 ? entry.months[selectedMonthIdx] : 0
    }));

    return json({
      success: true,
      isMasterView: true,
      year,
      yearMonth,
      items: allItems
    });
  } catch (error) {
    console.error("월별 실적 조회 오류:", error);
    return errorResponse("월별 실적을 불러오지 못했습니다.", 500);
  }
}

async function listNotifications(request, env) {
  try {
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    await ensureSupportTables(env);

    const rows = await env.DB.prepare(`
      SELECT *
      FROM notifications
      WHERE recipient_id = ?
      ORDER BY created_at DESC
      LIMIT 60
    `).bind(user.id).all();

    const list = (rows.results || []).map((n) => ({
      id: n.id,
      category: n.category,
      title: n.title,
      body: n.body,
      inquiryId: n.inquiry_id,
      inquiryType: n.inquiry_type,
      actorName: n.actor_name,
      targetGamertag: n.target_gamertag,
      isRead: Number(n.is_read) === 1,
      createdAt: n.created_at
    }));

    return json({
      success: true,
      unreadCount: list.filter((i) => !i.isRead).length,
      notifications: list
    });
  } catch (error) {
    console.error("알림 조회 오류:", error);
    return errorResponse("알림을 불러오지 못했습니다.", 500);
  }
}

async function markNotificationRead(request, env) {
  try {
    if (!requireSameOrigin(request)) {
      return errorResponse("잘못된 요청입니다.", 403);
    }

    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    await ensureSupportTables(env);

    const data = await request.json();
    if (data.all === true) {
      await env.DB.prepare(`
        UPDATE notifications SET is_read = 1 WHERE recipient_id = ?
      `).bind(user.id).run();
    } else {
      const id = String(data.id || "").trim();
      if (!id) return errorResponse("알림 ID가 필요합니다.");
      await env.DB.prepare(`
        UPDATE notifications SET is_read = 1 WHERE id = ? AND recipient_id = ?
      `).bind(id, user.id).run();
    }

    return json({ success: true, message: "알림 읽음 처리되었습니다." });
  } catch (error) {
    console.error("알림 읽음 처리 오류:", error);
    return errorResponse("알림 처리 중 오류가 발생했습니다.", 500);
  }
}

async function subscribePush(request, env) {
  try {
    if (!requireSameOrigin(request)) {
      return errorResponse("잘못된 요청입니다.", 403);
    }

    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    await ensureSupportTables(env);

    const data = await request.json();
    const subscription = data.subscription;
    const endpoint = String(subscription?.endpoint || "").trim();

    if (!endpoint) {
      return errorResponse("유효한 브라우저 푸시 구독 정보가 필요합니다.");
    }

    const now = new Date().toISOString();
    await env.DB.prepare(`
      INSERT INTO push_subscriptions (id, user_id, endpoint, subscription_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(endpoint) DO UPDATE SET
        user_id = excluded.user_id,
        subscription_json = excluded.subscription_json,
        updated_at = excluded.updated_at
    `).bind(crypto.randomUUID(), user.id, endpoint, JSON.stringify(subscription), now, now).run();

    return json({ success: true, message: "브라우저 푸시 알림이 등록되었습니다." }, 201);
  } catch (error) {
    console.error("푸시 구독 오류:", error);
    return errorResponse("푸시 구독 저장에 실패했습니다.", 500);
  }
}

/* =========================
   R2 INQUIRY ATTACHMENT SYSTEM
========================= */

const ALLOWED_IMAGE_TYPES = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/gif", "gif"]
]);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

async function uploadInquiryImage(request, env) {
  try {
    if (!requireSameOrigin(request)) {
      return errorResponse("잘못된 요청입니다.", 403);
    }

    const user = await getCurrentUser(request, env);
    if (!user) {
      return errorResponse("로그인이 필요합니다.", 401);
    }

    if (!env.INQUIRY_BUCKET) {
      return errorResponse("R2 스토리지(INQUIRY_BUCKET)가 바인딩되지 않았습니다.", 500);
    }

    const contentTypeHeader = request.headers.get("Content-Type") || "";
    if (!contentTypeHeader.includes("multipart/form-data")) {
      return errorResponse("파일 업로드 형식이 올바르지 않습니다.", 400);
    }

    const formData = await request.formData();
    const file = formData.get("file");

    if (!file || typeof file === "string") {
      return errorResponse("업로드할 이미지 파일을 선택해 주세요.", 400);
    }

    const ext = ALLOWED_IMAGE_TYPES.get(file.type);
    if (!ext) {
      return errorResponse("JPG, PNG, WEBP, GIF 형식의 이미지만 업로드할 수 있습니다.", 400);
    }

    if (file.size > MAX_IMAGE_BYTES) {
      return errorResponse("이미지 용량은 최대 5MB까지만 업로드할 수 있습니다.", 400);
    }

    const { ymd } = getKstDateParts(new Date());
    const key = `${ymd}_${user.id}_${crypto.randomUUID()}.${ext}`;
    const arrayBuffer = await file.arrayBuffer();

    await env.INQUIRY_BUCKET.put(key, arrayBuffer, {
      httpMetadata: {
        contentType: file.type,
        cacheControl: "private, max-age=3600"
      },
      customMetadata: {
        uploaderId: user.id,
        uploaderUsername: user.username,
        originalName: String(file.name || "image").slice(0, 120)
      }
    });

    return json({
      success: true,
      url: `/api/attachments/${encodeURIComponent(key)}`,
      key
    }, 201);
  } catch (error) {
    console.error("R2 이미지 업로드 오류:", error);
    return errorResponse("이미지 업로드 중 오류가 발생했습니다.", 500);
  }
}

async function getInquiryAttachment(request, env, rawKey) {
  try {
    const user = await getCurrentUser(request, env);
    if (!user) {
      return errorResponse("로그인이 필요합니다.", 401);
    }

    if (!env.INQUIRY_BUCKET) {
      return errorResponse("R2 스토리지(INQUIRY_BUCKET)가 바인딩되지 않았습니다.", 500);
    }

    const key = decodeURIComponent(rawKey || "").trim();
    if (!key || key.includes("..") || key.includes("/")) {
      return errorResponse("잘못된 파일 경로입니다.", 400);
    }

    const object = await env.INQUIRY_BUCKET.get(key);
    if (!object) {
      return errorResponse("첨부 이미지를 찾을 수 없습니다.", 404);
    }

    const uploaderId = object.customMetadata?.uploaderId;
    const isStaff = isGM(user) || isManager(user);
    if (!isStaff && uploaderId && uploaderId !== user.id) {
      return errorResponse("해당 첨부파일을 열람할 권한이 없습니다.", 403);
    }

    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set("etag", object.httpEtag);
    headers.set("Cache-Control", "private, max-age=3600");
    headers.set("X-Content-Type-Options", "nosniff");

    return new Response(object.body, {
      status: 200,
      headers
    });
  } catch (error) {
    console.error("R2 이미지 조회 오류:", error);
    return errorResponse("첨부 이미지를 불러오지 못했습니다.", 500);
  }
}
