/* =========================
   SELERIA FARM
   CLOUDFLARE WORKER (FULL)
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

/* =========================
   DB TABLE INITIALIZATION
========================= */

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

/* =========================
   AUDIT & NOTIFICATION HELPERS
========================= */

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
  if (inquiry.author_id === user.id) return true;

  if (isManager(user)) {
    if (MANAGER_BLOCKED_TYPES.has(inquiry.inquiry_type)) return false;
    if (!MANAGER_ALLOWED_TYPES.has(inquiry.inquiry_type)) return false;
    if (!inquiry.primary_handler_id) return true;
    if (inquiry.primary_handler_id === user.id) return true;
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
  if (env.INQUIRY_IMAGES) {
    try {
      const { ymd } = getKstDateParts(new Date());
      r2Key = `backups/${ymd}_${backupId}.json`;
      await env.INQUIRY_IMAGES.put(r2Key, JSON.stringify(payload), {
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
   BOARD SYSTEM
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
    `).bind(noticeId, user.id, user.username, user.nickname, user.role, new Date().toISOString()).run();

    return json({ success: true, message: "공지사항 읽음 확인이 완료되었습니다." });
  } catch {
    return errorResponse("읽음 확인 처리 중 오류가 발생했습니다.", 500);
  }
}

/* =========================
   STAFF GUIDE BOARD
========================= */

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

/* =========================
   INQUIRIES / CHAT / ARCHIVE / STATS / NOTIFICATIONS / AUDIT
========================= */

async function listInquiries(request, env) {
  try {
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    await ensureSupportTables(env);

    const url = new URL(request.url);
    const rawType = url.searchParams.get("type");
    const filterType = rawType ? normalizeInquiryType(rawType) : null;

    const rows = await env.DB.prepare(`
      SELECT *
      FROM inquiries
      WHERE status != 'ARCHIVED'
      ORDER BY datetime(created_at) DESC, rowid DESC
      LIMIT 200
    `).all();

    const result = [];
    for (const row of rows.results || []) {
      if (filterType && row.inquiry_type !== filterType) continue;
      const allowed = await canViewInquiry(env, user, row);
      if (!allowed) continue;

      const collab = isManager(user)
        ? await getCollaboratorRecord(env, row.id, user.id)
        : null;

      result.push(formatInquiryForRole(user, row, collab));
    }

    return json({ success: true, inquiries: result });
  } catch (error) {
    console.error("문의 목록 조회 오류:", error);
    return errorResponse("문의 목록을 불러오지 못했습니다.", 500);
  }
}

async function createInquiry(request, env) {
  try {
    if (!requireSameOrigin(request)) {
      return errorResponse("잘못된 요청입니다.", 403);
    }

    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    await ensureSupportTables(env);

    const data = await request.json();
    const inquiryType = normalizeInquiryType(data.inquiryType || data.category || data.type);
    if (!inquiryType) {
      return errorResponse("올바른 문의 유형을 선택해 주세요. (기타, 복구, 이벤트, 공지, 버그, 캐시)");
    }

    const content = String(data.content || data.message || "").trim();
    if (!content) {
      return errorResponse("문의 내용을 입력해 주세요.");
    }
    if (content.length > 5000) {
      return errorResponse("문의 내용은 5,000자 이내로 입력해 주세요.");
    }

    const attachments = Array.isArray(data.attachments)
      ? data.attachments.filter((u) => typeof u === "string" && u.trim()).slice(0, 10)
      : [];

    const nowIso = new Date().toISOString();
    const inquiryId = crypto.randomUUID();
    const msgId = crypto.randomUUID();
    const title = formatInquiryTitle(inquiryType, user.username);

    await env.DB.batch([
      env.DB.prepare(`
        INSERT INTO inquiries (
          id, author_id, author_gamertag, author_nickname,
          inquiry_type, title, content, attachments_json,
          status, handling_mode, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'UNASSIGNED', 'UNASSIGNED', ?, ?)
      `).bind(
        inquiryId,
        user.id,
        user.username,
        user.nickname,
        inquiryType,
        title,
        content,
        JSON.stringify(attachments),
        nowIso,
        nowIso
      ),
      env.DB.prepare(`
        INSERT INTO inquiry_messages (
          id, inquiry_id, sender_id, sender_gamertag,
          sender_nickname, sender_role, message, attachments_json, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        msgId,
        inquiryId,
        user.id,
        user.username,
        user.nickname,
        user.role,
        content,
        JSON.stringify(attachments),
        nowIso
      )
    ]);

    const gmIds = await getAllGMIds(env);
    const managerIds = await getManagerIdsForType(env, inquiryType);
    const recipients = [...new Set([...gmIds, ...managerIds])];

    await createNotificationsForUsers(env, recipients, {
      category: "NEW_INQUIRY",
      title: `새 문의 등록 · [${INQUIRY_TYPE_LABELS[inquiryType]}]`,
      body: `${user.username}님이 [${INQUIRY_TYPE_LABELS[inquiryType]}] 문의를 등록했습니다.`,
      inquiryId,
      inquiryType,
      actorName: user.nickname,
      targetGamertag: user.username
    });

    await writeAuditLog(env, request, user, {
      action: "INQUIRY_CREATE",
      targetType: "INQUIRY",
      targetId: inquiryId,
      detail: { inquiryType, title, attachmentCount: attachments.length }
    });

    const created = await env.DB.prepare(`SELECT * FROM inquiries WHERE id = ? LIMIT 1`).bind(inquiryId).first();

    return json({
      success: true,
      message: "문의가 등록되었습니다.",
      inquiry: formatInquiryForRole(user, created, null)
    }, 201);
  } catch (error) {
    console.error("문의 등록 오류:", error);
    return errorResponse("문의 등록 중 오류가 발생했습니다.", 500);
  }
}

async function getInquiryDetail(request, env, inquiryId) {
  try {
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    await ensureSupportTables(env);

    const inquiry = await env.DB.prepare(`SELECT * FROM inquiries WHERE id = ? LIMIT 1`).bind(inquiryId).first();
    if (!inquiry) return errorResponse("문의를 찾을 수 없습니다.", 404);

    const allowed = await canViewInquiry(env, user, inquiry);
    if (!allowed) return errorResponse("이 문의를 열람할 권한이 없습니다.", 403);

    const collab = isManager(user)
      ? await getCollaboratorRecord(env, inquiry.id, user.id)
      : null;

    const collabsRes = await env.DB.prepare(`
      SELECT user_id, user_role, user_name, can_view, can_speak, created_at
      FROM inquiry_collaborators
      WHERE inquiry_id = ?
    `).bind(inquiry.id).all();

    let report = null;
    if (isGM(user) || inquiry.primary_handler_id === user.id) {
      report = await env.DB.prepare(`
        SELECT * FROM inquiry_reports WHERE inquiry_id = ? ORDER BY datetime(created_at) DESC LIMIT 1
      `).bind(inquiry.id).first();
    }

    return json({
      success: true,
      inquiry: formatInquiryForRole(user, inquiry, collab),
      collaborators: isGM(user) ? (collabsRes.results || []) : [],
      report
    });
  } catch (error) {
    console.error("문의 상세 조회 오류:", error);
    return errorResponse("문의 상세 정보를 불러오지 못했습니다.", 500);
  }
}

async function claimInquiry(request, env, inquiryId) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);
    if (!isManager(user) && !isGM(user)) return errorResponse("문의 담당 권한이 없습니다.", 403);

    await ensureSupportTables(env);
    const inquiry = await env.DB.prepare(`SELECT * FROM inquiries WHERE id = ? LIMIT 1`).bind(inquiryId).first();
    if (!inquiry) return errorResponse("문의를 찾을 수 없습니다.", 404);
    if (inquiry.status === "ARCHIVED") return errorResponse("이미 처리 완료된 문의입니다.", 400);

    if (isManager(user) && MANAGER_BLOCKED_TYPES.has(inquiry.inquiry_type)) {
      return errorResponse("버그 및 캐시 문의는 GM만 담당할 수 있습니다.", 403);
    }

    if (inquiry.primary_handler_id) {
      if (inquiry.primary_handler_id === user.id) {
        return json({ success: true, message: "이미 회원님이 담당 중인 문의입니다." });
      }
      return errorResponse(`이미 ${inquiry.primary_handler_name}님이 담당 중인 문의입니다.`, 409);
    }

    const nowIso = new Date().toISOString();
    const handlerRole = isGM(user) ? "GM" : "MANAGER";

    await env.DB.batch([
      env.DB.prepare(`
        UPDATE inquiries
        SET status = 'IN_PROGRESS',
            handling_mode = ?,
            primary_handler_id = ?,
            primary_handler_role = ?,
            primary_handler_name = ?,
            gm_handler_id = CASE WHEN ? = 'GM' THEN ? ELSE gm_handler_id END,
            gm_handler_name = CASE WHEN ? = 'GM' THEN ? ELSE gm_handler_name END,
            updated_at = ?
        WHERE id = ?
      `).bind(
        handlerRole === "GM" ? "GM_ONLY" : "MANAGER_ONLY",
        user.id,
        handlerRole,
        user.nickname,
        handlerRole,
        user.id,
        handlerRole,
        user.nickname,
        nowIso,
        inquiryId
      ),
      env.DB.prepare(`
        INSERT INTO inquiry_collaborators (
          inquiry_id, user_id, user_role, user_name, can_view, can_speak, assigned_by_id, created_at
        )
        VALUES (?, ?, ?, ?, 1, 1, ?, ?)
        ON CONFLICT(inquiry_id, user_id) DO UPDATE SET
          can_view = 1,
          can_speak = 1
      `).bind(inquiryId, user.id, handlerRole, user.nickname, user.id, nowIso)
    ]);

    await createNotificationsForUsers(env, [inquiry.author_id], {
      category: "INQUIRY_CLAIMED",
      title: "문의 담당자 배정",
      body: `${user.nickname} 운영진이 문의를 담당하기 시작했습니다.`,
      inquiryId,
      inquiryType: inquiry.inquiry_type,
      actorName: user.nickname,
      targetGamertag: inquiry.author_gamertag
    });

    await writeAuditLog(env, request, user, {
      action: "INQUIRY_CLAIM",
      targetType: "INQUIRY",
      targetId: inquiryId,
      detail: { inquiryType: inquiry.inquiry_type, handlerId: user.id, handlerName: user.nickname }
    });

    return json({ success: true, message: "해당 문의를 담당하게 되었습니다." });
  } catch (error) {
    console.error("문의 담당 배정 오류:", error);
    return errorResponse("문의 담당 처리 중 오류가 발생했습니다.", 500);
  }
}

async function callGmForInquiry(request, env, inquiryId) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    await ensureSupportTables(env);
    const inquiry = await env.DB.prepare(`SELECT * FROM inquiries WHERE id = ? LIMIT 1`).bind(inquiryId).first();
    if (!inquiry) return errorResponse("문의를 찾을 수 없습니다.", 404);
    if (inquiry.status === "ARCHIVED") return errorResponse("이미 처리 완료된 문의입니다.", 400);

    if (!isGM(user) && inquiry.primary_handler_id !== user.id) {
      return errorResponse("담당 MANAGER만 GM을 호출할 수 있습니다.", 403);
    }

    const data = await request.json().catch(() => ({}));
    const note = String(data.note || "").trim();
    const nowIso = new Date().toISOString();

    await env.DB.prepare(`
      UPDATE inquiries
      SET handling_mode = 'GM_ASSIST',
          gm_called_at = ?,
          gm_called_by_id = ?,
          gm_called_by_name = ?,
          updated_at = ?
      WHERE id = ?
    `).bind(nowIso, user.id, user.nickname, nowIso, inquiryId).run();

    const gmIds = await getAllGMIds(env);
    await createNotificationsForUsers(env, gmIds, {
      category: "GM_CALLED",
      title: `GM 호출 · [${INQUIRY_TYPE_LABELS[inquiry.inquiry_type]}]`,
      body: `${user.nickname} 매니저가 ${inquiry.author_gamertag}님 문의에 GM 지원을 요청했습니다.${note ? ` (${note})` : ""}`,
      inquiryId,
      inquiryType: inquiry.inquiry_type,
      actorName: user.nickname,
      targetGamertag: inquiry.author_gamertag
    });

    await writeAuditLog(env, request, user, {
      action: "INQUIRY_CALL_GM",
      targetType: "INQUIRY",
      targetId: inquiryId,
      detail: { calledBy: user.nickname, note }
    });

    return json({ success: true, message: "GM에게 지원 요청 알림을 전송했습니다." });
  } catch (error) {
    console.error("GM 호출 오류:", error);
    return errorResponse("GM 호출 중 오류가 발생했습니다.", 500);
  }
}

async function assignGmDirect(request, env, inquiryId) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);
    if (!isGM(user)) return errorResponse("GM만 직접 투입될 수 있습니다.", 403);

    await ensureSupportTables(env);
    const inquiry = await env.DB.prepare(`SELECT * FROM inquiries WHERE id = ? LIMIT 1`).bind(inquiryId).first();
    if (!inquiry) return errorResponse("문의를 찾을 수 없습니다.", 404);
    if (inquiry.status === "ARCHIVED") return errorResponse("이미 처리 완료된 문의입니다.", 400);

    const nowIso = new Date().toISOString();
    const hasManagerPrimary = Boolean(inquiry.primary_handler_id && inquiry.primary_handler_role === "MANAGER");
    const nextMode = hasManagerPrimary ? "GM_ASSIST" : "GM_ONLY";
    const nextPrimaryId = hasManagerPrimary ? inquiry.primary_handler_id : user.id;
    const nextPrimaryRole = hasManagerPrimary ? inquiry.primary_handler_role : "GM";
    const nextPrimaryName = hasManagerPrimary ? inquiry.primary_handler_name : user.nickname;

    await env.DB.batch([
      env.DB.prepare(`
        UPDATE inquiries
        SET status = 'IN_PROGRESS',
            handling_mode = ?,
            primary_handler_id = ?,
            primary_handler_role = ?,
            primary_handler_name = ?,
            gm_handler_id = ?,
            gm_handler_name = ?,
            updated_at = ?
        WHERE id = ?
      `).bind(
        nextMode,
        nextPrimaryId,
        nextPrimaryRole,
        nextPrimaryName,
        user.id,
        user.nickname,
        nowIso,
        inquiryId
      ),
      env.DB.prepare(`
        INSERT INTO inquiry_collaborators (
          inquiry_id, user_id, user_role, user_name, can_view, can_speak, assigned_by_id, created_at
        )
        VALUES (?, ?, 'GM', ?, 1, 1, ?, ?)
        ON CONFLICT(inquiry_id, user_id) DO UPDATE SET
          can_view = 1,
          can_speak = 1
      `).bind(inquiryId, user.id, user.nickname, user.id, nowIso)
    ]);

    const notifyTargets = [inquiry.author_id];
    if (hasManagerPrimary && inquiry.primary_handler_id !== user.id) {
      notifyTargets.push(inquiry.primary_handler_id);
    }

    await createNotificationsForUsers(env, notifyTargets, {
      category: "GM_JOINED",
      title: "GM 상담 참여",
      body: `${user.nickname} GM이 문의 상담에 참여했습니다.`,
      inquiryId,
      inquiryType: inquiry.inquiry_type,
      actorName: user.nickname,
      targetGamertag: inquiry.author_gamertag
    });

    await writeAuditLog(env, request, user, {
      action: "INQUIRY_GM_DIRECT_ASSIGN",
      targetType: "INQUIRY",
      targetId: inquiryId,
      detail: { gmId: user.id, gmName: user.nickname, mode: nextMode }
    });

    return json({ success: true, message: "GM으로 상담에 투입되었습니다." });
  } catch (error) {
    console.error("GM 직접 투입 오류:", error);
    return errorResponse("GM 직접 투입 중 오류가 발생했습니다.", 500);
  }
}

async function manageCollaborator(request, env, inquiryId) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);
    if (!isGM(user)) return errorResponse("합류 MANAGER 지정 및 권한 제어는 GM만 가능합니다.", 403);

    await ensureSupportTables(env);
    const inquiry = await env.DB.prepare(`SELECT * FROM inquiries WHERE id = ? LIMIT 1`).bind(inquiryId).first();
    if (!inquiry) return errorResponse("문의를 찾을 수 없습니다.", 404);

    const data = await request.json();
    const targetUserId = String(data.userId || "").trim();
    if (!targetUserId) return errorResponse("대상 매니저를 선택해 주세요.");

    const targetUser = await env.DB.prepare(`
      SELECT id, username, nickname, role FROM users WHERE id = ? LIMIT 1
    `).bind(targetUserId).first();

    if (!targetUser) return errorResponse("대상 회원을 찾을 수 없습니다.", 404);
    if (normalizeRole(targetUser.role) !== "MANAGER") {
      return errorResponse("합류 인원으로 지정할 수 있는 대상은 MANAGER 등급뿐입니다.");
    }
    if (MANAGER_BLOCKED_TYPES.has(inquiry.inquiry_type)) {
      return errorResponse("버그 및 캐시 문의에는 MANAGER를 합류시킬 수 없습니다.");
    }

    if (data.remove === true) {
      await env.DB.prepare(`
        DELETE FROM inquiry_collaborators WHERE inquiry_id = ? AND user_id = ?
      `).bind(inquiryId, targetUserId).run();

      await writeAuditLog(env, request, user, {
        action: "INQUIRY_COLLABORATOR_REMOVE",
        targetType: "INQUIRY",
        targetId: inquiryId,
        detail: { targetUserId, targetName: targetUser.nickname }
      });

      return json({ success: true, message: "합류 매니저가 제외되었습니다." });
    }

    const canView = data.canView === false ? 0 : 1;
    const canSpeak = canView === 0 ? 0 : (data.canSpeak === true ? 1 : 0);
    const nowIso = new Date().toISOString();

    await env.DB.batch([
      env.DB.prepare(`
        INSERT INTO inquiry_collaborators (
          inquiry_id, user_id, user_role, user_name, can_view, can_speak, assigned_by_id, created_at
        )
        VALUES (?, ?, 'MANAGER', ?, ?, ?, ?, ?)
        ON CONFLICT(inquiry_id, user_id) DO UPDATE SET
          can_view = excluded.can_view,
          can_speak = excluded.can_speak
      `).bind(inquiryId, targetUser.id, targetUser.nickname, canView, canSpeak, user.id, nowIso),
      env.DB.prepare(`
        UPDATE inquiries
        SET handling_mode = 'MULTI_MANAGER', updated_at = ?
        WHERE id = ? AND status != 'ARCHIVED'
      `).bind(nowIso, inquiryId)
    ]);

    await createNotificationsForUsers(env, [targetUser.id], {
      category: "COLLABORATOR_ASSIGNED",
      title: "문의 합류 배정",
      body: `${user.nickname} GM이 ${inquiry.author_gamertag}님 문의에 합류 배정했습니다. (채팅 권한: ${canSpeak ? "허용" : "열람 전용"})`,
      inquiryId,
      inquiryType: inquiry.inquiry_type,
      actorName: user.nickname,
      targetGamertag: inquiry.author_gamertag
    });

    await writeAuditLog(env, request, user, {
      action: "INQUIRY_COLLABORATOR_SET",
      targetType: "INQUIRY",
      targetId: inquiryId,
      detail: { targetUserId: targetUser.id, targetName: targetUser.nickname, canView, canSpeak }
    });

    return json({ success: true, message: "합류 매니저 권한이 저장되었습니다." });
  } catch (error) {
    console.error("합류 매니저 설정 오류:", error);
    return errorResponse("합류 매니저 설정 중 오류가 발생했습니다.", 500);
  }
}

async function listInquiryMessages(request, env, inquiryId) {
  try {
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    await ensureSupportTables(env);
    const inquiry = await env.DB.prepare(`SELECT * FROM inquiries WHERE id = ? LIMIT 1`).bind(inquiryId).first();
    if (!inquiry) return errorResponse("문의를 찾을 수 없습니다.", 404);

    const allowed = await canViewInquiry(env, user, inquiry);
    if (!allowed) return errorResponse("채팅 내역을 열람할 권한이 없습니다.", 403);

    const msgs = await env.DB.prepare(`
      SELECT *
      FROM inquiry_messages
      WHERE inquiry_id = ?
      ORDER BY datetime(created_at) ASC, rowid ASC
      LIMIT 500
    `).bind(inquiryId).all();

    return json({
      success: true,
      messages: (msgs.results || []).map((m) => ({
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
    console.error("채팅 메시지 조회 오류:", error);
    return errorResponse("채팅 메시지를 불러오지 못했습니다.", 500);
  }
}

async function sendInquiryMessage(request, env, inquiryId) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    await ensureSupportTables(env);
    const inquiry = await env.DB.prepare(`SELECT * FROM inquiries WHERE id = ? LIMIT 1`).bind(inquiryId).first();
    if (!inquiry) return errorResponse("문의를 찾을 수 없습니다.", 404);
    if (inquiry.status === "ARCHIVED") {
      return errorResponse("처리 완료되어 보관된 문의에는 메시지를 보낼 수 없습니다.", 400);
    }

    const canSpeak = await canSpeakInInquiry(env, user, inquiry);
    if (!canSpeak) {
      return errorResponse("이 채팅방에서 발언할 권한이 없습니다.", 403);
    }

    const data = await request.json();
    const message = String(data.message || "").trim();
    const attachments = Array.isArray(data.attachments)
      ? data.attachments.filter((u) => typeof u === "string" && u.trim()).slice(0, 10)
      : [];

    if (!message && attachments.length === 0) {
      return errorResponse("메시지 내용이나 첨부 이미지를 입력해 주세요.");
    }
    if (message.length > 4000) {
      return errorResponse("메시지는 4,000자 이내로 입력해 주세요.");
    }

    const nowIso = new Date().toISOString();
    const msgId = crypto.randomUUID();

    await env.DB.batch([
      env.DB.prepare(`
        INSERT INTO inquiry_messages (
          id, inquiry_id, sender_id, sender_gamertag,
          sender_nickname, sender_role, message, attachments_json, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        msgId,
        inquiryId,
        user.id,
        user.username,
        user.nickname,
        user.role,
        message,
        JSON.stringify(attachments),
        nowIso
      ),
      env.DB.prepare(`
        UPDATE inquiries SET updated_at = ? WHERE id = ?
      `).bind(nowIso, inquiryId)
    ]);

    const notifyIds = [];
    if (user.id === inquiry.author_id) {
      if (inquiry.primary_handler_id) notifyIds.push(inquiry.primary_handler_id);
      if (inquiry.gm_handler_id) notifyIds.push(inquiry.gm_handler_id);
      const collabs = await env.DB.prepare(`
        SELECT user_id FROM inquiry_collaborators WHERE inquiry_id = ? AND can_view = 1
      `).bind(inquiryId).all();
      for (const c of collabs.results || []) notifyIds.push(c.user_id);
    } else {
      notifyIds.push(inquiry.author_id);
    }

    await createNotificationsForUsers(env, notifyIds.filter((id) => id !== user.id), {
      category: "NEW_MESSAGE",
      title: `새 채팅 메시지 · [${INQUIRY_TYPE_LABELS[inquiry.inquiry_type]}]`,
      body: `${user.nickname}: ${message || "(이미지 첨부)"}`,
      inquiryId,
      inquiryType: inquiry.inquiry_type,
      actorName: user.nickname,
      targetGamertag: inquiry.author_gamertag
    });

    return json({
      success: true,
      message: {
        id: msgId,
        inquiryId,
        senderGamertag: user.username,
        senderNickname: user.nickname,
        senderRole: user.role,
        message,
        attachments,
        createdAt: nowIso
      }
    }, 201);
  } catch (error) {
    console.error("메시지 전송 오류:", error);
    return errorResponse("메시지 전송 중 오류가 발생했습니다.", 500);
  }
}

async function uploadInquiryImage(request, env) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    if (!env.INQUIRY_IMAGES) {
      return errorResponse("R2 이미지 스토리지(INQUIRY_IMAGES)가 바인딩되지 않았습니다.", 500);
    }

    const contentType = request.headers.get("Content-Type") || "";
    if (!contentType.includes("multipart/form-data")) {
      return errorResponse("multipart/form-data 형식으로 이미지를 업로드해 주세요.");
    }

    const formData = await request.formData();
    const file = formData.get("file");
    if (!file || typeof file.arrayBuffer !== "function") {
      return errorResponse("업로드할 이미지 파일이 없습니다.");
    }

    const allowedMime = new Map([
      ["image/jpeg", "jpg"],
      ["image/png", "png"],
      ["image/webp", "webp"],
      ["image/gif", "gif"]
    ]);

    const ext = allowedMime.get(file.type);
    if (!ext) {
      return errorResponse("JPG, PNG, WEBP, GIF 이미지 파일만 업로드할 수 있습니다.");
    }

    const maxBytes = 5 * 1024 * 1024;
    if (file.size > maxBytes) {
      return errorResponse("이미지 크기는 5MB 이하만 업로드할 수 있습니다.");
    }

    const buffer = await file.arrayBuffer();
    const key = `inquiries/${user.id}/${Date.now()}-${crypto.randomUUID()}.${ext}`;

    await env.INQUIRY_IMAGES.put(key, buffer, {
      httpMetadata: {
        contentType: file.type
      }
    });

    const imageUrl = `/api/media/${key}`;

    await writeAuditLog(env, request, user, {
      action: "INQUIRY_IMAGE_UPLOAD",
      targetType: "MEDIA",
      targetId: key,
      detail: { size: file.size, mimeType: file.type }
    });

    return json({
      success: true,
      key,
      url: imageUrl
    }, 201);
  } catch (error) {
    console.error("이미지 업로드 오류:", error);
    return errorResponse("이미지 업로드 중 오류가 발생했습니다.", 500);
  }
}

async function serveInquiryMedia(request, env, key) {
  try {
    if (!env.INQUIRY_IMAGES) {
      return errorResponse("스토리지가 설정되지 않았습니다.", 404);
    }

    const cleanKey = decodeURIComponent(String(key || "")).replace(/^\/+/, "");
    if (!cleanKey || cleanKey.includes("..")) {
      return errorResponse("잘못된 파일 경로입니다.", 400);
    }

    const obj = await env.INQUIRY_IMAGES.get(cleanKey);
    if (!obj) {
      return errorResponse("이미지를 찾을 수 없습니다.", 404);
    }

    const headers = new Headers();
    headers.set("Content-Type", obj.httpMetadata?.contentType || "application/octet-stream");
    headers.set("Cache-Control", "public, max-age=86400");
    return new Response(obj.body, { status: 200, headers });
  } catch (error) {
    console.error("이미지 조회 오류:", error);
    return errorResponse("이미지를 불러오지 못했습니다.", 500);
  }
}

async function submitInquiryReport(request, env, inquiryId) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    await ensureSupportTables(env);
    const inquiry = await env.DB.prepare(`SELECT * FROM inquiries WHERE id = ? LIMIT 1`).bind(inquiryId).first();
    if (!inquiry) return errorResponse("문의를 찾을 수 없습니다.", 404);

    if (!isGM(user) && inquiry.primary_handler_id !== user.id) {
      return errorResponse("해당 문의의 담당자 또는 GM만 처리 보고서를 작성할 수 있습니다.", 403);
    }

    const data = await request.json();
    const summary = String(data.summary || "").trim();
    const actionTaken = String(data.actionTaken || "").trim();
    const resultNote = String(data.resultNote || "").trim();

    if (!summary || !actionTaken) {
      return errorResponse("문의 요약과 조치 내용을 입력해 주세요.");
    }

    const nowIso = new Date().toISOString();
    const reportId = crypto.randomUUID();

    await env.DB.prepare(`
      INSERT INTO inquiry_reports (
        id, inquiry_id, author_id, author_name,
        summary, action_taken, result_note, review_status,
        created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)
    `).bind(
      reportId,
      inquiryId,
      user.id,
      user.nickname,
      summary,
      actionTaken,
      resultNote,
      nowIso,
      nowIso
    ).run();

    const gmIds = await getAllGMIds(env);
    await createNotificationsForUsers(env, gmIds, {
      category: "REPORT_SUBMITTED",
      title: "문의 처리 보고서 제출",
      body: `${user.nickname}님이 ${inquiry.author_gamertag}님 문의의 처리 보고서를 제출했습니다.`,
      inquiryId,
      inquiryType: inquiry.inquiry_type,
      actorName: user.nickname,
      targetGamertag: inquiry.author_gamertag
    });

    await writeAuditLog(env, request, user, {
      action: "INQUIRY_REPORT_SUBMIT",
      targetType: "INQUIRY_REPORT",
      targetId: reportId,
      detail: { inquiryId, summary }
    });

    return json({ success: true, message: "처리 보고서가 제출되었습니다.", reportId }, 201);
  } catch (error) {
    console.error("보고서 제출 오류:", error);
    return errorResponse("처리 보고서 제출 중 오류가 발생했습니다.", 500);
  }
}

async function reviewInquiryReport(request, env, reportId) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);
    if (!isGM(user)) return errorResponse("보고서 검토 및 승인은 GM만 가능합니다.", 403);

    await ensureSupportTables(env);
    const report = await env.DB.prepare(`SELECT * FROM inquiry_reports WHERE id = ? LIMIT 1`).bind(reportId).first();
    if (!report) return errorResponse("처리 보고서를 찾을 수 없습니다.", 404);

    const data = await request.json();
    const decision = String(data.decision || "").toUpperCase();
    const comment = String(data.comment || "").trim();

    if (!["APPROVED", "REJECTED"].includes(decision)) {
      return errorResponse("검토 결과는 APPROVED 또는 REJECTED여야 합니다.");
    }

    const nowIso = new Date().toISOString();
    await env.DB.prepare(`
      UPDATE inquiry_reports
      SET review_status = ?, reviewed_by_id = ?, reviewed_by_name = ?, review_comment = ?, reviewed_at = ?, updated_at = ?
      WHERE id = ?
    `).bind(decision, user.id, user.nickname, comment, nowIso, nowIso, reportId).run();

    await createNotificationsForUsers(env, [report.author_id], {
      category: "REPORT_REVIEWED",
      title: decision === "APPROVED" ? "처리 보고서 승인" : "처리 보고서 보완 요청",
      body: `${user.nickname} GM이 보고서를 ${decision === "APPROVED" ? "승인" : "반려(보완요청)"}했습니다.${comment ? ` (${comment})` : ""}`,
      inquiryId: report.inquiry_id,
      actorName: user.nickname
    });

    await writeAuditLog(env, request, user, {
      action: "INQUIRY_REPORT_REVIEW",
      targetType: "INQUIRY_REPORT",
      targetId: reportId,
      detail: { decision, comment, authorId: report.author_id }
    });

    return json({ success: true, message: "보고서 검토 결과가 반영되었습니다." });
  } catch (error) {
    console.error("보고서 검토 오류:", error);
    return errorResponse("보고서 검토 중 오류가 발생했습니다.", 500);
  }
}

async function generateNextArchiveNumber(env, ymd, gamertag) {
  const safeTag = sanitizeGamertagForArchive(gamertag);
  const row = await env.DB.prepare(`
    SELECT COALESCE(MAX(daily_seq), 0) AS max_seq
    FROM inquiry_archives
    WHERE archive_date = ?
  `).bind(ymd).first();

  const nextSeq = Number(row?.max_seq || 0) + 1;
  const seqStr = String(nextSeq).padStart(3, "0");
  return {
    dailySeq: nextSeq,
    archiveNumber: `${ymd}-${safeTag}-${seqStr}`
  };
}

async function recordMonthlyStats(env, inquiry, completedAtIso) {
  const kst = getKstDateParts(new Date(completedAtIso));
  const yearMonth = kst.yearMonth;

  const collabs = await env.DB.prepare(`
    SELECT user_id, user_role, user_name
    FROM inquiry_collaborators
    WHERE inquiry_id = ?
  `).bind(inquiry.id).all();

  const operators = new Map();
  for (const c of collabs.results || []) {
    if (normalizeRole(c.user_role) === "MANAGER") {
      operators.set(c.user_id, {
        id: c.user_id,
        name: c.user_name,
        role: "MANAGER"
      });
    }
  }

  if (inquiry.primary_handler_id && normalizeRole(inquiry.primary_handler_role) === "MANAGER") {
    operators.set(inquiry.primary_handler_id, {
      id: inquiry.primary_handler_id,
      name: inquiry.primary_handler_name || "MANAGER",
      role: "MANAGER"
    });
  }

  for (const op of operators.values()) {
    const existing = await env.DB.prepare(`
      SELECT * FROM operator_monthly_stats
      WHERE year_month = ? AND operator_id = ?
      LIMIT 1
    `).bind(yearMonth, op.id).first();

    let inquiryIds = [];
    if (existing) {
      inquiryIds = safeParseJson(existing.inquiry_ids_json, []);
      if (!inquiryIds.includes(inquiry.id)) {
        inquiryIds.push(inquiry.id);
      }
      await env.DB.prepare(`
        UPDATE operator_monthly_stats
        SET operator_name = ?, handled_count = ?, inquiry_ids_json = ?, updated_at = ?
        WHERE id = ?
      `).bind(op.name, inquiryIds.length, JSON.stringify(inquiryIds), completedAtIso, existing.id).run();
    } else {
      inquiryIds = [inquiry.id];
      await env.DB.prepare(`
        INSERT INTO operator_monthly_stats (
          id, year_month, operator_id, operator_name, operator_role, handled_count, inquiry_ids_json, updated_at
        )
        VALUES (?, ?, ?, ?, 'MANAGER', 1, ?, ?)
      `).bind(
        crypto.randomUUID(),
        yearMonth,
        op.id,
        op.name,
        JSON.stringify(inquiryIds),
        completedAtIso
      ).run();
    }
  }
}

async function completeInquiryToArchive(request, env, inquiryId) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);
    if (!isGM(user)) {
      return errorResponse("문의 최종 처리 완료 및 비공개 기록지 이관은 GM만 수행할 수 있습니다.", 403);
    }

    await ensureSupportTables(env);
    const inquiry = await env.DB.prepare(`SELECT * FROM inquiries WHERE id = ? LIMIT 1`).bind(inquiryId).first();
    if (!inquiry) return errorResponse("문의를 찾을 수 없습니다.", 404);
    if (inquiry.status === "ARCHIVED") {
      return errorResponse("이미 처리 완료되어 비공개 기록지로 이관된 문의입니다.", 400);
    }

    const existingArchive = await env.DB.prepare(`
      SELECT archive_number FROM inquiry_archives WHERE inquiry_id = ? LIMIT 1
    `).bind(inquiryId).first();
    if (existingArchive) {
      return errorResponse("이미 기록지가 생성된 문의입니다.", 409);
    }

    const msgsRes = await env.DB.prepare(`
      SELECT sender_gamertag, sender_nickname, sender_role, message, attachments_json, created_at
      FROM inquiry_messages
      WHERE inquiry_id = ?
      ORDER BY datetime(created_at) ASC, rowid ASC
    `).bind(inquiryId).all();

    const report = await env.DB.prepare(`
      SELECT * FROM inquiry_reports WHERE inquiry_id = ? ORDER BY datetime(created_at) DESC LIMIT 1
    `).bind(inquiryId).first();

    const collabsRes = await env.DB.prepare(`
      SELECT user_id, user_name, user_role
      FROM inquiry_collaborators
      WHERE inquiry_id = ?
    `).bind(inquiryId).all();

    const handledIds = new Set();
    const handledNames = new Set();
    for (const c of collabsRes.results || []) {
      handledIds.add(c.user_id);
      handledNames.add(c.user_name);
    }
    if (inquiry.primary_handler_id) {
      handledIds.add(inquiry.primary_handler_id);
      if (inquiry.primary_handler_name) handledNames.add(inquiry.primary_handler_name);
    }
    if (inquiry.gm_handler_id) {
      handledIds.add(inquiry.gm_handler_id);
      if (inquiry.gm_handler_name) handledNames.add(inquiry.gm_handler_name);
    }
    handledIds.add(user.id);
    handledNames.add(user.nickname);

    const nowIso = new Date().toISOString();
    const kst = getKstDateParts(new Date(nowIso));
    const { dailySeq, archiveNumber } = await generateNextArchiveNumber(env, kst.ymd, inquiry.author_gamertag);

    const completionType = inquiry.handling_mode === "GM_ASSIST"
      ? "GM_ASSIST_COMPLETED"
      : (inquiry.primary_handler_role === "MANAGER" ? "MANAGER_COMPLETED" : "GM_COMPLETED");

    const messagesSnapshot = (msgsRes.results || []).map((m) => ({
      senderGamertag: m.sender_gamertag,
      senderNickname: m.sender_nickname,
      senderRole: m.sender_role,
      message: m.message,
      attachments: safeParseJson(m.attachments_json, []),
      createdAt: m.created_at
    }));

    await env.DB.batch([
      env.DB.prepare(`
        INSERT INTO inquiry_archives (
          archive_number, archive_date, daily_seq, inquiry_id,
          author_id, author_gamertag, inquiry_type, title, content,
          attachments_json, messages_json, report_json,
          handled_by_ids_json, handled_by_names,
          completion_type, completed_by_id, completed_by_name,
          created_at, completed_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        archiveNumber,
        kst.ymd,
        dailySeq,
        inquiry.id,
        inquiry.author_id,
        inquiry.author_gamertag,
        inquiry.inquiry_type,
        inquiry.title,
        inquiry.content,
        inquiry.attachments_json || "[]",
        JSON.stringify(messagesSnapshot),
        report ? JSON.stringify(report) : null,
        JSON.stringify([...handledIds]),
        [...handledNames].join(", "),
        completionType,
        user.id,
        user.nickname,
        inquiry.created_at,
        nowIso,
        nowIso
      ),
      env.DB.prepare(`
        UPDATE inquiries
        SET status = 'ARCHIVED', archived_at = ?, updated_at = ?
        WHERE id = ?
      `).bind(nowIso, nowIso, inquiryId)
    ]);

    await recordMonthlyStats(env, inquiry, nowIso);

    await createNotificationsForUsers(env, [inquiry.author_id], {
      category: "INQUIRY_COMPLETED",
      title: "문의 처리 완료",
      body: `작성하신 [${INQUIRY_TYPE_LABELS[inquiry.inquiry_type]}] 문의가 처리 완료되었습니다. (기록번호: ${archiveNumber})`,
      inquiryId,
      inquiryType: inquiry.inquiry_type,
      actorName: user.nickname,
      targetGamertag: inquiry.author_gamertag
    });

    await writeAuditLog(env, request, user, {
      action: "INQUIRY_ARCHIVE_COMPLETE",
      targetType: "INQUIRY_ARCHIVE",
      targetId: archiveNumber,
      detail: { inquiryId, completionType, handledBy: [...handledNames] }
    });

    return json({
      success: true,
      message: "문의가 처리 완료되어 비공개 기록지로 이관되었습니다.",
      archiveNumber
    });
  } catch (error) {
    console.error("문의 완료 이관 오류:", error);
    return errorResponse("문의 처리 완료 중 오류가 발생했습니다.", 500);
  }
}

async function listArchives(request, env) {
  try {
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);
    if (!isGM(user)) return errorResponse("비공개 기록지는 GM만 열람할 수 있습니다.", 403);

    await ensureSupportTables(env);
    const url = new URL(request.url);
    const rawType = url.searchParams.get("type");
    const filterType = rawType ? normalizeInquiryType(rawType) : null;

    const rows = filterType
      ? await env.DB.prepare(`
          SELECT * FROM inquiry_archives WHERE inquiry_type = ? ORDER BY datetime(completed_at) DESC LIMIT 200
        `).bind(filterType).all()
      : await env.DB.prepare(`
          SELECT * FROM inquiry_archives ORDER BY datetime(completed_at) DESC LIMIT 200
        `).all();

    return json({
      success: true,
      archives: (rows.results || []).map((a) => ({
        archiveNumber: a.archive_number,
        archiveDate: a.archive_date,
        inquiryId: a.inquiry_id,
        authorId: a.author_id,
        authorGamertag: a.author_gamertag,
        inquiryType: a.inquiry_type,
        inquiryTypeLabel: INQUIRY_TYPE_LABELS[a.inquiry_type] || a.inquiry_type,
        title: a.title,
        content: a.content,
        attachments: safeParseJson(a.attachments_json, []),
        messages: safeParseJson(a.messages_json, []),
        report: safeParseJson(a.report_json, null),
        handledByNames: a.handled_by_names,
        completionType: a.completion_type,
        completedByName: a.completed_by_name,
        createdAt: a.created_at,
        completedAt: a.completed_at,
        updatedAt: a.updated_at
      }))
    });
  } catch (error) {
    console.error("비공개 기록지 조회 오류:", error);
    return errorResponse("비공개 기록지를 불러오지 못했습니다.", 500);
  }
}

async function updateArchive(request, env, archiveNumber) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);
    if (!isGM(user)) return errorResponse("비공개 기록지 수정은 GM만 가능합니다.", 403);

    await ensureSupportTables(env);
    const existing = await env.DB.prepare(`
      SELECT * FROM inquiry_archives WHERE archive_number = ? LIMIT 1
    `).bind(archiveNumber).first();
    if (!existing) return errorResponse("기록지를 찾을 수 없습니다.", 404);

    const data = await request.json();
    const nextTitle = data.title !== undefined ? String(data.title).trim() : existing.title;
    const nextContent = data.content !== undefined ? String(data.content).trim() : existing.content;
    const nextReport = data.report !== undefined ? JSON.stringify(data.report) : existing.report_json;
    const nowIso = new Date().toISOString();

    await env.DB.prepare(`
      UPDATE inquiry_archives
      SET title = ?, content = ?, report_json = ?, updated_at = ?
      WHERE archive_number = ?
    `).bind(nextTitle, nextContent, nextReport, nowIso, archiveNumber).run();

    await writeAuditLog(env, request, user, {
      action: "INQUIRY_ARCHIVE_UPDATE",
      targetType: "INQUIRY_ARCHIVE",
      targetId: archiveNumber,
      detail: { beforeTitle: existing.title, afterTitle: nextTitle }
    });

    return json({ success: true, message: "비공개 기록지가 수정되었습니다." });
  } catch (error) {
    console.error("비공개 기록지 수정 오류:", error);
    return errorResponse("비공개 기록지 수정 중 오류가 발생했습니다.", 500);
  }
}

async function deleteArchiveByMasterGM(request, env, archiveNumber) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);
    if (!isMasterGM(user)) {
      return errorResponse("비공개 기록지 영구 삭제는 최초 관리자(HWARIN1824)만 수행할 수 있습니다.", 403);
    }

    await ensureSupportTables(env);
    const existing = await env.DB.prepare(`
      SELECT * FROM inquiry_archives WHERE archive_number = ? LIMIT 1
    `).bind(archiveNumber).first();
    if (!existing) return errorResponse("기록지를 찾을 수 없습니다.", 404);

    await env.DB.prepare(`
      DELETE FROM inquiry_archives WHERE archive_number = ?
    `).bind(archiveNumber).run();

    await writeAuditLog(env, request, user, {
      action: "INQUIRY_ARCHIVE_DELETE",
      targetType: "INQUIRY_ARCHIVE",
      targetId: archiveNumber,
      detail: { deletedTitle: existing.title, authorGamertag: existing.author_gamertag }
    });

    return json({ success: true, message: "비공개 기록지가 영구 삭제되었습니다." });
  } catch (error) {
    console.error("비공개 기록지 삭제 오류:", error);
    return errorResponse("비공개 기록지 삭제 중 오류가 발생했습니다.", 500);
  }
}

async function getMonthlyStats(request, env) {
  try {
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    await ensureSupportTables(env);

    const permRow = await env.DB.prepare(`
      SELECT user_id FROM stats_view_permissions WHERE user_id = ? LIMIT 1
    `).bind(user.id).first();

    if (!isGM(user) && !permRow) {
      return errorResponse("월별 응대 실적 열람 권한이 없습니다.", 403);
    }

    const url = new URL(request.url);
    const nowParts = getKstDateParts(new Date());
    const yearMonth = String(url.searchParams.get("month") || nowParts.yearMonth).trim();
    const targetYear = String(url.searchParams.get("year") || yearMonth.slice(0, 4) || nowParts.year).trim();

    const master = isMasterGM(user);
    if (master && url.searchParams.get("year")) {
      const allStatsRes = await env.DB.prepare(`
        SELECT * FROM operator_monthly_stats
        WHERE year_month LIKE ?
        ORDER BY year_month ASC, operator_name ASC
      `).bind(`${targetYear}-%`).all();

      const usersRes = await env.DB.prepare(`
        SELECT id, username, nickname, role FROM users
      `).all();

      const activeUserMap = new Map();
      for (const u of usersRes.results || []) {
        activeUserMap.set(u.id, u);
      }

      const staffRowsMap = new Map();

      for (const u of usersRes.results || []) {
        const r = normalizeRole(u.role);
        if (r === "MANAGER" || r === "GM" || isMasterGM(u)) {
          staffRowsMap.set(u.id, {
            operatorId: u.id,
            operatorName: u.nickname,
            gamertag: u.username,
            role: r,
            roleLabel: isMasterGM(u) ? "최초GM" : r,
            isFormer: false,
            months: Array(12).fill(0),
            totalCount: 0
          });
        }
      }

      for (const st of allStatsRes.results || []) {
        const parts = String(st.year_month || "").split("-");
        const mIdx = Number(parts[1] || 0) - 1;
        const cnt = Number(st.handled_count || 0);
        const activeUser = activeUserMap.get(st.operator_id);

        if (!staffRowsMap.has(st.operator_id)) {
          staffRowsMap.set(st.operator_id, {
            operatorId: st.operator_id,
            operatorName: activeUser ? activeUser.nickname : st.operator_name,
            gamertag: activeUser ? activeUser.username : "퇴사/변경자",
            role: activeUser ? normalizeRole(activeUser.role) : "FORMER",
            roleLabel: activeUser ? `${normalizeRole(activeUser.role)} (권한변경)` : "퇴사/전직",
            isFormer: !activeUser || (normalizeRole(activeUser.role) !== "MANAGER" && normalizeRole(activeUser.role) !== "GM"),
            months: Array(12).fill(0),
            totalCount: 0
          });
        }

        const entry = staffRowsMap.get(st.operator_id);
        if (mIdx >= 0 && mIdx < 12) {
          entry.months[mIdx] += cnt;
        }
        entry.totalCount = entry.months.reduce((a, b) => a + b, 0);
      }

      const items = [...staffRowsMap.values()].sort((a, b) => b.totalCount - a.totalCount || a.operatorName.localeCompare(b.operatorName, "ko"));
      return json({ success: true, year: targetYear, yearMonth, items });
    }

    const rows = await env.DB.prepare(`
      SELECT * FROM operator_monthly_stats
      WHERE year_month = ?
      ORDER BY handled_count DESC, operator_name ASC
    `).bind(yearMonth).all();

    const usersRes = await env.DB.prepare(`SELECT id, username, nickname FROM users`).all();
    const tagMap = new Map((usersRes.results || []).map((u) => [u.id, u.username]));

    return json({
      success: true,
      yearMonth,
      items: (rows.results || []).map((r) => ({
        id: r.id,
        yearMonth: r.year_month,
        operatorId: r.operator_id,
        operatorName: r.operator_name,
        gamertag: tagMap.get(r.operator_id) || "-",
        operatorRole: r.operator_role,
        handledCount: Number(r.handled_count || 0),
        updatedAt: r.updated_at
      }))
    });
  } catch (error) {
    console.error("월별 실적 조회 오류:", error);
    return errorResponse("월별 응대 실적을 불러오지 못했습니다.", 500);
  }
}

async function grantStatsPermission(request, env) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);
    if (!isGM(user)) return errorResponse("실적 열람 권한 부여는 GM만 가능합니다.", 403);

    await ensureSupportTables(env);
    const data = await request.json();
    const targetUserId = String(data.userId || "").trim();
    if (!targetUserId) return errorResponse("대상 회원을 선택해 주세요.");

    if (data.revoke === true) {
      await env.DB.prepare(`DELETE FROM stats_view_permissions WHERE user_id = ?`).bind(targetUserId).run();
      await writeAuditLog(env, request, user, {
        action: "STATS_PERMISSION_REVOKE",
        targetType: "USER",
        targetId: targetUserId,
        detail: {}
      });
      return json({ success: true, message: "실적 열람 권한이 회수되었습니다." });
    }

    await env.DB.prepare(`
      INSERT INTO stats_view_permissions (user_id, granted_by_id, granted_at)
      VALUES (?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        granted_by_id = excluded.granted_by_id,
        granted_at = excluded.granted_at
    `).bind(targetUserId, user.id, new Date().toISOString()).run();

    await writeAuditLog(env, request, user, {
      action: "STATS_PERMISSION_GRANT",
      targetType: "USER",
      targetId: targetUserId,
      detail: {}
    });

    return json({ success: true, message: "월별 응대 실적 열람 권한이 부여되었습니다." });
  } catch (error) {
    console.error("실적 권한 부여 오류:", error);
    return errorResponse("실적 열람 권한 처리 중 오류가 발생했습니다.", 500);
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
      ORDER BY datetime(created_at) DESC, rowid DESC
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

    const unreadCount = list.filter((n) => !n.isRead).length;

    return json({
      success: true,
      unreadCount,
      notifications: list
    });
  } catch (error) {
    console.error("알림 목록 조회 오류:", error);
    return errorResponse("알림 목록을 불러오지 못했습니다.", 500);
  }
}

async function markNotificationsRead(request, env) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    await ensureSupportTables(env);
    const data = await request.json().catch(() => ({}));

    if (data.all === true) {
      await env.DB.prepare(`
        UPDATE notifications SET is_read = 1 WHERE recipient_id = ?
      `).bind(user.id).run();
    } else if (data.id) {
      await env.DB.prepare(`
        UPDATE notifications SET is_read = 1 WHERE id = ? AND recipient_id = ?
      `).bind(String(data.id), user.id).run();
    }

    return json({ success: true, message: "알림 읽음 처리가 완료되었습니다." });
  } catch (error) {
    console.error("알림 읽음 처리 오류:", error);
    return errorResponse("알림 읽음 처리 중 오류가 발생했습니다.", 500);
  }
}

async function deleteNotifications(request, env, notificationId = null) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    await ensureSupportTables(env);

    if (notificationId) {
      await env.DB.prepare(`
        DELETE FROM notifications WHERE id = ? AND recipient_id = ?
      `).bind(String(notificationId), user.id).run();
      return json({ success: true, message: "알림을 삭제했습니다." });
    }

    await env.DB.prepare(`
      DELETE FROM notifications WHERE recipient_id = ?
    `).bind(user.id).run();
    return json({ success: true, message: "모든 알림을 삭제했습니다." });
  } catch (error) {
    console.error("알림 삭제 오류:", error);
    return errorResponse("알림 삭제 중 오류가 발생했습니다.", 500);
  }
}

async function savePushSubscription(request, env) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);

    await ensureSupportTables(env);
    const data = await request.json();
    const sub = data.subscription || {};
    const endpoint = String(sub.endpoint || data.endpoint || "").trim();
    if (!endpoint) {
      return errorResponse("푸시 구독 정보가 올바르지 않습니다.");
    }

    const nowIso = new Date().toISOString();
    await env.DB.prepare(`
      INSERT INTO push_subscriptions (id, user_id, endpoint, subscription_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(endpoint) DO UPDATE SET
        user_id = excluded.user_id,
        subscription_json = excluded.subscription_json,
        updated_at = excluded.updated_at
    `).bind(
      crypto.randomUUID(),
      user.id,
      endpoint,
      JSON.stringify(sub),
      nowIso,
      nowIso
    ).run();

    return json({ success: true, message: "푸시 알림 구독이 등록되었습니다." });
  } catch (error) {
    console.error("푸시 구독 저장 오류:", error);
    return errorResponse("푸시 구독 저장 중 오류가 발생했습니다.", 500);
  }
}

async function listAuditLogs(request, env) {
  try {
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);
    if (!isMasterGM(user)) {
      return errorResponse("감사 로그는 최초 관리자(HWARIN1824)만 열람할 수 있습니다.", 403);
    }

    await ensureSupportTables(env);
    const rows = await env.DB.prepare(`
      SELECT *
      FROM audit_logs
      ORDER BY datetime(created_at) DESC, rowid DESC
      LIMIT 300
    `).all();

    return json({
      success: true,
      logs: (rows.results || []).map((l) => ({
        id: l.id,
        actorId: l.actor_id,
        actorName: l.actor_name,
        actorRole: l.actor_role,
        action: l.action,
        targetType: l.target_type,
        targetId: l.target_id,
        detail: safeParseJson(l.detail_json, {}),
        ipAddress: l.ip_address,
        createdAt: l.created_at
      }))
    });
  } catch (error) {
    console.error("감사 로그 조회 오류:", error);
    return errorResponse("감사 로그를 불러오지 못했습니다.", 500);
  }
}

async function deleteAuditLogById(request, env, logId) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);
    if (!isMasterGM(user)) {
      return errorResponse("감사 로그 삭제는 최초 관리자(HWARIN1824)만 수행할 수 있습니다.", 403);
    }

    await ensureSupportTables(env);
    const existing = await env.DB.prepare(`SELECT id FROM audit_logs WHERE id = ? LIMIT 1`).bind(logId).first();
    if (!existing) return errorResponse("삭제할 감사 로그를 찾을 수 없습니다.", 404);

    await env.DB.prepare(`DELETE FROM audit_logs WHERE id = ?`).bind(logId).run();
    return json({ success: true, message: "선택한 감사 로그가 영구 삭제되었습니다." });
  } catch {
    return errorResponse("감사 로그 삭제 중 오류가 발생했습니다.", 500);
  }
}

async function clearAllAuditLogs(request, env) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const user = await getCurrentUser(request, env);
    if (!user) return errorResponse("로그인이 필요합니다.", 401);
    if (!isMasterGM(user)) {
      return errorResponse("감사 로그 일괄 삭제는 최초 관리자(HWARIN1824)만 수행할 수 있습니다.", 403);
    }

    await ensureSupportTables(env);
    await env.DB.prepare(`DELETE FROM audit_logs`).run();
    return json({ success: true, message: "모든 감사 로그가 일괄 영구 삭제되었습니다." });
  } catch {
    return errorResponse("감사 로그 일괄 삭제 중 오류가 발생했습니다.", 500);
  }
}

async function deleteMemberByMasterGM(request, env, targetUserId) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const actor = await getCurrentUser(request, env);
    if (!actor) return errorResponse("로그인이 필요합니다.", 401);
    if (!isMasterGM(actor)) {
      return errorResponse("회원 계정 삭제는 최초 관리자(HWARIN1824)만 수행할 수 있습니다.", 403);
    }

    const targetUser = await env.DB.prepare(`
      SELECT id, username, nickname, email, role FROM users WHERE id = ? LIMIT 1
    `).bind(targetUserId).first();

    if (!targetUser) return errorResponse("삭제할 회원을 찾을 수 없습니다.", 404);
    if (isMasterGM(targetUser)) {
      return errorResponse("최초 관리자 계정은 삭제할 수 없습니다.", 400);
    }

    await env.DB.batch([
      env.DB.prepare(`DELETE FROM sessions WHERE user_id = ?`).bind(targetUserId),
      env.DB.prepare(`DELETE FROM notifications WHERE recipient_id = ?`).bind(targetUserId),
      env.DB.prepare(`DELETE FROM stats_view_permissions WHERE user_id = ?`).bind(targetUserId),
      env.DB.prepare(`DELETE FROM users WHERE id = ?`).bind(targetUserId)
    ]);

    await writeAuditLog(env, request, actor, {
      action: "USER_ACCOUNT_DELETE",
      targetType: "USER",
      targetId: targetUserId,
      detail: {
        deletedUsername: targetUser.username,
        deletedNickname: targetUser.nickname,
        deletedRole: targetUser.role
      }
    });

    return json({
      success: true,
      message: `${targetUser.nickname}(${targetUser.username}) 회원 계정이 영구 삭제되었습니다.`
    });
  } catch (error) {
    console.error("회원 삭제 오류:", error);
    return errorResponse("회원 계정 삭제 중 오류가 발생했습니다.", 500);
  }
}

/* =========================
   AUTH & USER HELPERS
========================= */

function parseCookies(request) {
  const cookieHeader = request.headers.get("Cookie") || "";
  const cookies = {};
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

function createSessionCookie(token, maxAge = SESSION_DURATION) {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}

function clearSessionCookie() {
  return `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;
}

function generateSessionToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function hashPassword(password, salt = null) {
  const enc = new TextEncoder();
  const usedSalt =
    salt ||
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: enc.encode(usedSalt), iterations: 100000, hash: "SHA-256" },
    keyMaterial,
    256
  );
  const hashHex = Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, "0")).join("");
  return `${usedSalt}:${hashHex}`;
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyPassword(password, storedHash) {
  if (!password || !storedHash || typeof storedHash !== "string") return false;
  const enc = new TextEncoder();

  try {
    // 기존 형식 지원: pbkdf2_sha256$<iterations>$<salt>$<hash>
    if (storedHash.startsWith("pbkdf2_")) {
      const parts = storedHash.split("$");
      if (parts.length !== 4) return false;
      const [, iterStr, salt, expectedHash] = parts;
      const iterations = Number(iterStr);
      if (!salt || !expectedHash || !Number.isFinite(iterations) || iterations <= 0 || iterations > 1000000) {
        return false;
      }

      const keyMaterial = await crypto.subtle.importKey(
        "raw",
        enc.encode(password),
        { name: "PBKDF2" },
        false,
        ["deriveBits"]
      );
      const bits = await crypto.subtle.deriveBits(
        { name: "PBKDF2", salt: enc.encode(salt), iterations, hash: "SHA-256" },
        keyMaterial,
        256
      );
      const bytes = new Uint8Array(bits);
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
      const b64 = btoa(String.fromCharCode(...bytes));
      return timingSafeEqualStr(hex, expectedHash) || timingSafeEqualStr(b64, expectedHash);
    }

    // 콜론 형식 지원: <salt>:<hash>
    if (storedHash.includes(":")) {
      const [salt, originalHash] = storedHash.split(":");
      if (!salt || !originalHash) return false;
      const computed = await hashPassword(password, salt);
      const [, computedHash] = computed.split(":");
      return timingSafeEqualStr(computedHash, originalHash);
    }
  } catch {
    return false;
  }

  return false;
}

async function getCurrentUser(request, env) {
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;

  const session = await env.DB.prepare(`SELECT user_id, expires_at FROM sessions WHERE token = ? LIMIT 1`).bind(token).first();
  if (!session) return null;
  if (new Date(session.expires_at) <= new Date()) {
    await env.DB.prepare(`DELETE FROM sessions WHERE token = ?`).bind(token).run();
    return null;
  }

  const user = await env.DB.prepare(`SELECT id, email, username, nickname, role, created_at FROM users WHERE id = ? LIMIT 1`).bind(session.user_id).first();
  if (!user) return null;

  const master = isMasterGM(user);
  const role = master ? "GM" : normalizeRole(user.role);

  await ensureSupportTables(env);
  const permRow = await env.DB.prepare(`SELECT user_id FROM stats_view_permissions WHERE user_id = ? LIMIT 1`).bind(user.id).first();

  return {
    id: user.id,
    email: user.email,
    username: user.username,
    nickname: user.nickname,
    role,
    roleName: master ? "GM (최초관리자)" : (ROLE_NAMES[role] || role),
    isMasterGM: master,
    canManageRoles: isGM({ ...user, role }),
    canViewArchive: isGM({ ...user, role }),
    canViewStats: isGM({ ...user, role }) || Boolean(permRow),
    createdAt: user.created_at
  };
}

async function deliverVerificationEmail(env, { to, subject, html, code, purpose }) {
  const mailUrl = String(env.MAIL_API_URL || "").trim();
  const mailSecret = String(env.MAIL_API_SECRET || env.MAIL_TEST_TOKEN || "").trim();

  if (mailUrl) {
    const res = await fetch(mailUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret: mailSecret,
        to,
        email: to,
        subject,
        html,
        code,
        purpose
      })
    });

    const rawText = await res.text();
    let parsed = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }

    if (!res.ok) {
      throw new Error(`MAIL_API_URL HTTP ${res.status}: ${rawText.slice(0, 300)}`);
    }
    if (parsed && (parsed.ok === false || parsed.success === false)) {
      throw new Error(`MAIL_API_URL 실패: ${parsed.error || parsed.message || rawText.slice(0, 300)}`);
    }
    if (!parsed && /error|fail|unauthorized|invalid/i.test(rawText)) {
      throw new Error(`MAIL_API_URL 응답 오류: ${rawText.slice(0, 300)}`);
    }
    return;
  }

  if (env.RESEND_API_KEY) {
    const resendRes = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: env.SENDER_EMAIL || "onboarding@resend.dev",
        to: [to],
        subject,
        html
      })
    });

    if (!resendRes.ok) {
      const errText = await resendRes.text();
      throw new Error(`Resend 실패: ${errText}`);
    }
    return;
  }

  throw new Error("이메일 발송 환경변수(MAIL_API_URL)가 설정되지 않았습니다.");
}

async function sendVerificationCode(request, env) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    await ensureVerificationTable(env);

    const data = await request.json();
    const email = String(data.email || "").trim().toLowerCase();
    if (!email || !email.includes("@") || email.length > 120) return errorResponse("올바른 이메일 주소를 입력해 주세요.");

    const existing = await env.DB.prepare(`SELECT id FROM users WHERE lower(email) = ? LIMIT 1`).bind(email).first();
    if (existing) return errorResponse("이미 가입된 이메일 주소입니다.");

    const code = String(Math.floor(100000 + Math.random() * 900000));
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    await env.DB.prepare(`
      INSERT INTO email_verifications (email, code, verified, expires_at)
      VALUES (?, ?, 0, ?)
      ON CONFLICT(email) DO UPDATE SET code = excluded.code, verified = 0, expires_at = excluded.expires_at
    `).bind(email, code, expiresAt).run();

    await deliverVerificationEmail(env, {
      to: email,
      subject: "[SELERIA FARM] 회원가입 이메일 인증번호",
      html: `<div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:12px;"><h2 style="margin:0 0 12px;color:#111827;">SELERIA FARM 이메일 인증</h2><p style="margin:0 0 16px;color:#4b5563;">회원가입을 완료하려면 아래 인증번호 6자리를 입력해 주세요.</p><div style="font-size:28px;font-weight:700;letter-spacing:8px;padding:14px;text-align:center;background:#f3f4f6;border-radius:8px;color:#111827;">${code}</div><p style="margin:16px 0 0;font-size:12px;color:#6b7280;">인증번호는 10분간 유효합니다.</p></div>`,
      code,
      purpose: "REGISTER"
    });

    return json({ success: true, message: "인증번호가 이메일로 발송되었습니다. (10분간 유효)" });
  } catch (error) {
    console.error("인증번호 발송 오류:", error);
    return errorResponse("인증번호 발송 중 오류가 발생했습니다.", 500);
  }
}

async function verifyEmailCode(request, env) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    await ensureVerificationTable(env);

    const data = await request.json();
    const email = String(data.email || "").trim().toLowerCase();
    const code = String(data.code || "").trim();
    if (!email || !code) return errorResponse("이메일과 인증번호를 입력해 주세요.");

    const record = await env.DB.prepare(`SELECT email, code, verified, expires_at FROM email_verifications WHERE email = ? LIMIT 1`).bind(email).first();
    if (!record) return errorResponse("인증번호 요청 내역이 없습니다. 먼저 인증받기를 눌러주세요.");
    if (new Date(record.expires_at) <= new Date()) return errorResponse("인증번호가 만료되었습니다. 다시 요청해 주세요.");
    if (record.code !== code) return errorResponse("인증번호가 일치하지 않습니다.");

    await env.DB.prepare(`UPDATE email_verifications SET verified = 1 WHERE email = ?`).bind(email).run();
    return json({ success: true, message: "이메일 인증이 완료되었습니다." });
  } catch (error) {
    console.error("인증번호 확인 오류:", error);
    return errorResponse("인증번호 확인 중 오류가 발생했습니다.", 500);
  }
}

async function sendResetPasswordCode(request, env) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    await ensureVerificationTable(env);

    const data = await request.json();
    const email = String(data.email || "").trim().toLowerCase();
    if (!email || !email.includes("@") || email.length > 120) {
      return errorResponse("올바른 이메일 주소를 입력해 주세요.");
    }

    const user = await env.DB.prepare(
      `SELECT id, username, nickname FROM users WHERE lower(email) = ? LIMIT 1`
    ).bind(email).first();
    if (!user) {
      return errorResponse("해당 이메일로 가입된 계정을 찾을 수 없습니다.", 404);
    }

    const code = String(Math.floor(100000 + Math.random() * 900000));
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    await env.DB.prepare(`
      INSERT INTO email_verifications (email, code, verified, expires_at)
      VALUES (?, ?, 0, ?)
      ON CONFLICT(email) DO UPDATE SET code = excluded.code, verified = 0, expires_at = excluded.expires_at
    `).bind(email, code, expiresAt).run();

    await deliverVerificationEmail(env, {
      to: email,
      subject: "[SELERIA FARM] 비밀번호 재설정 인증번호",
      html: `<div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:12px;"><h2 style="margin:0 0 12px;color:#111827;">SELERIA FARM 비밀번호 찾기</h2><p style="margin:0 0 16px;color:#4b5563;">비밀번호를 재설정하려면 아래 인증번호 6자리를 입력해 주세요.</p><div style="font-size:28px;font-weight:700;letter-spacing:8px;padding:14px;text-align:center;background:#f3f4f6;border-radius:8px;color:#111827;">${code}</div><p style="margin:16px 0 0;font-size:12px;color:#6b7280;">인증번호는 10분간 유효합니다.</p></div>`,
      code,
      purpose: "RESET_PASSWORD"
    });

    return json({ success: true, message: "비밀번호 재설정 인증번호가 발송되었습니다. (10분간 유효)" });
  } catch (error) {
    console.error("비밀번호 재설정 인증번호 오류:", error);
    return errorResponse("인증번호 발송 중 오류가 발생했습니다.", 500);
  }
}

async function confirmResetPassword(request, env) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    await ensureVerificationTable(env);

    const data = await request.json();
    const email = String(data.email || "").trim().toLowerCase();
    const code = String(data.code || "").trim();
    const newPassword = String(data.newPassword || "");
    const newPasswordConfirm = String(data.newPasswordConfirm ?? newPassword);

    if (!email || !code || !newPassword) {
      return errorResponse("이메일, 인증번호, 새 비밀번호를 모두 입력해 주세요.");
    }
    if (newPassword.length < 8) {
      return errorResponse("새 비밀번호는 8자 이상이어야 합니다.");
    }
    if (newPassword !== newPasswordConfirm) {
      return errorResponse("새 비밀번호 확인이 일치하지 않습니다.");
    }

    const record = await env.DB.prepare(
      `SELECT email, code, expires_at FROM email_verifications WHERE email = ? LIMIT 1`
    ).bind(email).first();

    if (!record) return errorResponse("먼저 인증번호를 요청해 주세요.");
    if (new Date(record.expires_at) <= new Date()) return errorResponse("인증번호가 만료되었습니다. 다시 요청해 주세요.");
    if (record.code !== code) return errorResponse("인증번호가 일치하지 않습니다.");

    const user = await env.DB.prepare(
      `SELECT id, username, nickname, role FROM users WHERE lower(email) = ? LIMIT 1`
    ).bind(email).first();
    if (!user) return errorResponse("해당 이메일로 가입된 계정을 찾을 수 없습니다.", 404);

    const passwordHash = await hashPassword(newPassword);

    await env.DB.batch([
      env.DB.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).bind(passwordHash, user.id),
      env.DB.prepare(`DELETE FROM sessions WHERE user_id = ?`).bind(user.id),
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

async function register(request, env) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    await ensureVerificationTable(env);

    const data = await request.json();
    const email = String(data.email || "").trim().toLowerCase();
    const username = String(data.username || "").trim();
    const nickname = String(data.nickname || "").trim();
    const password = String(data.password || "");
    const passwordConfirm = String(data.passwordConfirm ?? data.password ?? "");

    if (!email || !username || !nickname || !password) return errorResponse("모든 필수 항목을 입력해 주세요.");
    if (password !== passwordConfirm) return errorResponse("비밀번호가 일치하지 않습니다.");
    if (!/^[A-Za-z0-9_ ]{2,20}$/.test(username)) return errorResponse("Xbox 게이머태그는 영문, 숫자, 밑줄(_), 공백 2~20자만 가능합니다.");
    if (nickname.length < 2 || nickname.length > 20) return errorResponse("닉네임은 2~20자 이내로 입력해 주세요.");
    if (password.length < 8) return errorResponse("비밀번호는 8자 이상이어야 합니다.");

    const verification = await env.DB.prepare(`SELECT email, verified, expires_at FROM email_verifications WHERE email = ? LIMIT 1`).bind(email).first();
    if (!verification || Number(verification.verified) !== 1) return errorResponse("이메일 인증이 완료되지 않았습니다.");
    if (new Date(verification.expires_at) <= new Date()) return errorResponse("이메일 인증 유효시간이 만료되었습니다. 다시 인증해 주세요.");

    const existingUser = await env.DB.prepare(`SELECT id FROM users WHERE lower(username) = lower(?) OR lower(email) = ? LIMIT 1`).bind(username, email).first();
    if (existingUser) return errorResponse("이미 사용 중인 게이머태그 또는 이메일입니다.");

    const passwordHash = await hashPassword(password);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const assignedRole = username.toLowerCase() === MASTER_GM_USERNAME.toLowerCase() ? "GM" : "USER";

    await env.DB.batch([
      env.DB.prepare(`INSERT INTO users (id, email, username, nickname, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(id, email, username, nickname, passwordHash, assignedRole, now),
      env.DB.prepare(`DELETE FROM email_verifications WHERE email = ?`).bind(email)
    ]);

    return json({ success: true, message: "회원가입이 완료되었습니다.", user: { id, email, username, nickname, role: assignedRole, createdAt: now } }, 201);
  } catch (error) {
    console.error("회원가입 오류:", error);
    return errorResponse("회원가입 처리 중 오류가 발생했습니다.", 500);
  }
}

async function login(request, env) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const data = await request.json();
    const username = String(data.username || "").trim();
    const password = String(data.password || "");
    if (!username || !password) return errorResponse("게이머태그(아이디)와 비밀번호를 모두 입력해 주세요.");

    const user = await env.DB.prepare(`SELECT id, email, username, nickname, password_hash, role, created_at FROM users WHERE lower(username) = lower(?) OR lower(email) = lower(?) LIMIT 1`).bind(username, username).first();
    if (!user) return errorResponse("존재하지 않는 계정입니다.", 401);

    const valid = await verifyPassword(password, user.password_hash);
    if (!valid) return errorResponse("비밀번호가 올바르지 않습니다.", 401);

    let effectiveRole = normalizeRole(user.role);
    if (isMasterGM(user) && effectiveRole !== "GM") {
      effectiveRole = "GM";
      await env.DB.prepare(`UPDATE users SET role = 'GM' WHERE id = ?`).bind(user.id).run();
    }

    const token = generateSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_DURATION * 1000).toISOString();
    await env.DB.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)`).bind(token, user.id, expiresAt).run();

    const master = isMasterGM(user);
    return json({
      success: true,
      message: "로그인되었습니다.",
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        nickname: user.nickname,
        role: effectiveRole,
        roleName: master ? "GM (최초관리자)" : (ROLE_NAMES[effectiveRole] || effectiveRole),
        isMasterGM: master,
        canManageRoles: isGM({ ...user, role: effectiveRole }),
        createdAt: user.created_at
      }
    }, 200, { "Set-Cookie": createSessionCookie(token) });
  } catch (error) {
    console.error("로그인 오류:", error);
    return errorResponse("로그인 처리 중 오류가 발생했습니다.", 500);
  }
}

async function me(request, env) {
  try {
    const user = await getCurrentUser(request, env);
    if (!user) return json({ success: true, loggedIn: false, user: null });
    return json({ success: true, loggedIn: true, user });
  } catch (error) {
    console.error("세션 확인 오류:", error);
    return json({ success: true, loggedIn: false, user: null });
  }
}

async function logout(request, env) {
  try {
    const cookies = parseCookies(request);
    const token = cookies[SESSION_COOKIE];
    if (token) await env.DB.prepare(`DELETE FROM sessions WHERE token = ?`).bind(token).run();
    return json({ success: true, message: "로그아웃되었습니다." }, 200, { "Set-Cookie": clearSessionCookie() });
  } catch (error) {
    console.error("로그아웃 오류:", error);
    return json({ success: true, message: "로그아웃되었습니다." }, 200, { "Set-Cookie": clearSessionCookie() });
  }
}

async function updateNickname(request, env) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const currentUser = await getCurrentUser(request, env);
    if (!currentUser) return errorResponse("로그인이 필요합니다.", 401);

    const data = await request.json();
    const nickname = String(data.nickname || "").trim();
    if (nickname.length < 2 || nickname.length > 20) return errorResponse("닉네임은 2~20자 이내로 입력해 주세요.");

    await env.DB.prepare(`UPDATE users SET nickname = ? WHERE id = ?`).bind(nickname, currentUser.id).run();
    return json({ success: true, message: "닉네임이 변경되었습니다.", user: { ...currentUser, nickname } });
  } catch (error) {
    console.error("닉네임 변경 오류:", error);
    return errorResponse("닉네임 변경 중 오류가 발생했습니다.", 500);
  }
}

async function listMembers(request, env) {
  try {
    const currentUser = await getCurrentUser(request, env);
    if (!currentUser) return errorResponse("로그인이 필요합니다.", 401);
    if (!canManageRoles(currentUser)) return errorResponse("회원 및 권한 관리 권한이 없습니다.", 403);

    const rows = await env.DB.prepare(`SELECT id, email, username, nickname, role, created_at FROM users ORDER BY datetime(created_at) DESC`).all();
    return json({
      success: true,
      members: (rows.results || []).map((u) => ({
        id: u.id,
        email: u.email,
        username: u.username,
        nickname: u.nickname,
        role: isMasterGM(u) ? "GM" : normalizeRole(u.role),
        isMasterGM: isMasterGM(u),
        createdAt: u.created_at
      }))
    });
  } catch (error) {
    console.error("회원 목록 조회 오류:", error);
    return errorResponse("회원 목록을 불러오지 못했습니다.", 500);
  }
}

async function updateMemberRole(request, env) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const currentUser = await getCurrentUser(request, env);
    if (!currentUser) return errorResponse("로그인이 필요합니다.", 401);
    if (!canManageRoles(currentUser)) return errorResponse("회원 권한 변경 권한이 없습니다.", 403);

    const data = await request.json();
    const userId = String(data.userId || "").trim();
    const nextRole = String(data.role || "").trim().toUpperCase();

    if (!userId || !ROLES.includes(nextRole)) return errorResponse("올바른 대상 회원과 등급(GM, MANAGER, GUIDE, USER)을 선택해 주세요.");

    const targetUser = await env.DB.prepare(`SELECT id, username, nickname, role FROM users WHERE id = ? LIMIT 1`).bind(userId).first();
    if (!targetUser) return errorResponse("대상 회원을 찾을 수 없습니다.", 404);
    if (isMasterGM(targetUser)) return errorResponse("최초 관리자 계정의 등급은 변경할 수 없습니다.", 403);

    const prevRole = normalizeRole(targetUser.role);
    const masterActor = isMasterGM(currentUser);
    const targetIsGM = isMasterGM(targetUser) || prevRole === "GM";
    if (!masterActor && (targetIsGM || nextRole === "GM")) {
      return errorResponse("일반 GM은 GM 등급을 부여하거나 기존 GM의 등급을 변경할 수 없습니다.", 403);
    }
    if (prevRole === nextRole) {
      return json({ success: true, message: "변경된 등급이 없습니다.", member: { id: targetUser.id, username: targetUser.username, nickname: targetUser.nickname, role: nextRole } });
    }

    await env.DB.prepare(`UPDATE users SET role = ? WHERE id = ?`).bind(nextRole, userId).run();
    const actorName = currentUser.nickname || currentUser.username || "최초 관리자";
    await createNotificationsForUsers(env, [userId], {
      category: "USER_ROLE_CHANGED",
      title: "회원 등급 변경",
      body: `${actorName}님이 회원님의 등급을 ${prevRole}에서 ${nextRole}(으)로 변경했습니다.`,
      actorName,
      targetGamertag: targetUser.username
    });

    await writeAuditLog(env, request, currentUser, {
      action: "USER_ROLE_UPDATE",
      targetType: "USER",
      targetId: userId,
      detail: { targetUsername: targetUser.username, targetNickname: targetUser.nickname, prevRole, nextRole }
    });

    return json({ success: true, message: "회원 등급이 변경되었으며 당사자에게 알림을 보냈습니다.", member: { id: targetUser.id, username: targetUser.username, nickname: targetUser.nickname, role: nextRole } });
  } catch (error) {
    console.error("회원 등급 변경 오류:", error);
    return errorResponse("회원 등급 변경 중 오류가 발생했습니다.", 500);
  }
}

async function updateMemberGamertag(request, env) {
  try {
    if (!requireSameOrigin(request)) return errorResponse("잘못된 요청입니다.", 403);
    const actor = await getCurrentUser(request, env);
    if (!actor) return errorResponse("로그인이 필요합니다.", 401);
    if (!isMasterGM(actor)) return errorResponse("게이머태그 변경은 최초 관리자만 할 수 있습니다.", 403);

    const data = await request.json();
    const userId = String(data.userId || "").trim();
    const nextGamertag = String(data.gamertag || "").trim();
    if (!userId) return errorResponse("대상 회원을 선택해 주세요.");
    if (!/^[A-Za-z0-9_ ]{2,20}$/.test(nextGamertag)) {
      return errorResponse("Xbox 게이머태그는 영문, 숫자, 밑줄(_), 공백 2~20자만 가능합니다.");
    }
    if (nextGamertag.toLowerCase() === MASTER_GM_USERNAME.toLowerCase() && userId !== MASTER_GM_USER_ID) {
      return errorResponse("최초 관리자 전용 게이머태그는 다른 회원이 사용할 수 없습니다.", 403);
    }

    const target = await env.DB.prepare(`SELECT id, username, nickname, role FROM users WHERE id = ? LIMIT 1`).bind(userId).first();
    if (!target) return errorResponse("대상 회원을 찾을 수 없습니다.", 404);
    const previousGamertag = String(target.username || "");
    if (previousGamertag === nextGamertag) {
      return json({ success: true, message: "변경된 게이머태그가 없습니다.", gamertag: previousGamertag });
    }

    const duplicate = await env.DB.prepare(`SELECT id FROM users WHERE lower(username) = lower(?) AND id != ? LIMIT 1`).bind(nextGamertag, userId).first();
    if (duplicate) return errorResponse("이미 사용 중인 게이머태그입니다.");

    await env.DB.prepare(`UPDATE users SET username = ? WHERE id = ?`).bind(nextGamertag, userId).run();
    const actorName = actor.nickname || actor.username || "최초 관리자";
    await createNotificationsForUsers(env, [userId], {
      category: "GAMERTAG_CHANGED",
      title: "게이머태그 변경",
      body: `${actorName}님이 회원님의 Xbox 게이머태그를 변경했습니다.\n변경 전: ${previousGamertag}\n변경 후: ${nextGamertag}\n로그인할 때도 새 게이머태그를 사용해 주세요.`,
      actorName,
      targetGamertag: nextGamertag
    });

    await writeAuditLog(env, request, actor, {
      action: "USER_GAMERTAG_UPDATE",
      targetType: "USER",
      targetId: userId,
      detail: { previousGamertag, nextGamertag, targetNickname: target.nickname }
    });

    return json({ success: true, message: "게이머태그가 변경되었으며 당사자에게 알림을 보냈습니다.", previousGamertag, gamertag: nextGamertag });
  } catch (error) {
    console.error("게이머태그 변경 오류:", error);
    return errorResponse("게이머태그 변경 중 오류가 발생했습니다.", 500);
  }
}

/* =========================
   API ROUTER & ENTRYPOINT
========================= */

async function handleApi(request, env, pathname) {
  const method = request.method.toUpperCase();

  if (pathname === "/api/health" && method === "GET") return json({ ok: true, service: "seleria-farm-worker" });
  if (pathname === "/api/cache/meta" && method === "GET") return getCacheMeta(request, env);
  if (pathname === "/api/admin/cache/clear" && method === "POST") return clearCacheByMasterGM(request, env);

  if (pathname === "/api/admin/backups" && method === "GET") return listBackupsByMasterGM(request, env);
  if (pathname === "/api/admin/backups" && method === "POST") return createManualBackupByMasterGM(request, env);
  const backupActionMatch = pathname.match(/^\/api\/admin\/backups\/([a-f0-9-]+)(?:\/(download|restore))?$/i);
  if (backupActionMatch) {
    const [, bId, bAct] = backupActionMatch;
    if (bAct === "download" && method === "GET") return downloadBackupByMasterGM(request, env, bId);
    if (bAct === "restore" && method === "POST") return restoreBackupByMasterGM(request, env, bId);
  }

  if (pathname === "/api/gm-direct/targets" && method === "GET") return listGmDirectTargets(request, env);
  if (pathname === "/api/gm-direct/threads" && method === "GET") return listGmDirectThreads(request, env);
  if (pathname === "/api/gm-direct/threads" && method === "POST") return createGmDirectThread(request, env);
  const gmDirectSubMatch = pathname.match(/^\/api\/gm-direct\/threads\/([a-f0-9-]+)(?:\/(messages|close))?$/i);
  if (gmDirectSubMatch) {
    const [, tId, sub] = gmDirectSubMatch;
    if (sub === "messages" && method === "GET") return getGmDirectMessages(request, env, tId);
    if (sub === "messages" && method === "POST") return postGmDirectMessage(request, env, tId);
    if (sub === "close" && method === "POST") return closeGmDirectForGm(request, env, tId);
  }

  if (pathname === "/api/send-code" && method === "POST") return sendVerificationCode(request, env);
  if (pathname === "/api/verify-code" && method === "POST") return verifyEmailCode(request, env);
  if (pathname === "/api/reset-password/send-code" && method === "POST") return sendResetPasswordCode(request, env);
  if (pathname === "/api/reset-password/confirm" && method === "POST") return confirmResetPassword(request, env);
  if (pathname === "/api/register" && method === "POST") return register(request, env);
  if (pathname === "/api/login" && method === "POST") return login(request, env);
  if (pathname === "/api/me" && method === "GET") return me(request, env);
  if (pathname === "/api/logout" && method === "POST") return logout(request, env);
  if (pathname === "/api/profile/nickname" && method === "POST") return updateNickname(request, env);

  if (pathname === "/api/admin/members" && method === "GET") return listMembers(request, env);
  if (pathname === "/api/admin/members/role" && method === "POST") return updateMemberRole(request, env);
  if (pathname === "/api/admin/members/gamertag" && method === "POST") return updateMemberGamertag(request, env);
  const memberDeleteMatch = pathname.match(/^\/api\/admin\/members\/([^/]+)$/);
  if (memberDeleteMatch && method === "DELETE") return deleteMemberByMasterGM(request, env, decodeURIComponent(memberDeleteMatch[1]));

  const boardRoutes = [
    { prefix: "/api/notices", type: "notice" },
    { prefix: "/api/events", type: "event" },
    { prefix: "/api/community", type: "community" }
  ];

  for (const br of boardRoutes) {
    if (pathname === br.prefix && method === "GET") return listRichPosts(request, env, br.type);
    if (pathname === br.prefix && method === "POST") return createRichPost(request, env, br.type);

    const itemMatch = pathname.match(new RegExp(`^${br.prefix}/([^/]+)$`));
    if (itemMatch && method === "PUT") return updateRichPost(request, env, br.type, decodeURIComponent(itemMatch[1]));
    if (itemMatch && method === "DELETE") return deleteRichPost(request, env, br.type, decodeURIComponent(itemMatch[1]));

    const cListMatch = pathname.match(new RegExp(`^${br.prefix}/([^/]+)/comments$`));
    if (cListMatch && method === "GET") return listRichComments(request, env, br.type, decodeURIComponent(cListMatch[1]));
    if (cListMatch && method === "POST") return createRichComment(request, env, br.type, decodeURIComponent(cListMatch[1]));

    const cDelMatch = pathname.match(new RegExp(`^${br.prefix}/([^/]+)/comments/([^/]+)$`));
    if (cDelMatch && method === "DELETE") {
      return deleteRichComment(request, env, br.type, decodeURIComponent(cDelMatch[1]), decodeURIComponent(cDelMatch[2]));
    }
  }

  const noticeReadMatch = pathname.match(/^\/api\/notices\/([^/]+)\/read$/);
  if (noticeReadMatch && method === "POST") return markNoticeRead(request, env, decodeURIComponent(noticeReadMatch[1]));

  if (pathname === "/api/staff-guides" && method === "GET") return listStaffGuides(request, env);
  if (pathname === "/api/staff-guides" && method === "POST") return createStaffGuide(request, env);
  const sgMatch = pathname.match(/^\/api\/staff-guides\/([^/]+)$/);
  if (sgMatch && method === "PUT") return updateStaffGuide(request, env, decodeURIComponent(sgMatch[1]));
  if (sgMatch && method === "DELETE") return deleteStaffGuide(request, env, decodeURIComponent(sgMatch[1]));
  const sgReadMatch = pathname.match(/^\/api\/staff-guides\/([^/]+)\/read$/);
  if (sgReadMatch && method === "POST") return markStaffGuideRead(request, env, decodeURIComponent(sgReadMatch[1]));

  if (pathname === "/api/inquiries" && method === "GET") return listInquiries(request, env);
  if (pathname === "/api/inquiries" && method === "POST") return createInquiry(request, env);

  const inquiryDetailMatch = pathname.match(/^\/api\/inquiries\/([^/]+)$/);
  if (inquiryDetailMatch && method === "GET") return getInquiryDetail(request, env, decodeURIComponent(inquiryDetailMatch[1]));

  const claimMatch = pathname.match(/^\/api\/inquiries\/([^/]+)\/claim$/);
  if (claimMatch && method === "POST") return claimInquiry(request, env, decodeURIComponent(claimMatch[1]));

  const callGmMatch = pathname.match(/^\/api\/inquiries\/([^/]+)\/call-gm$/);
  if (callGmMatch && method === "POST") return callGmForInquiry(request, env, decodeURIComponent(callGmMatch[1]));

  const gmAssignMatch = pathname.match(/^\/api\/inquiries\/([^/]+)\/gm-assign$/);
  if (gmAssignMatch && method === "POST") return assignGmDirect(request, env, decodeURIComponent(gmAssignMatch[1]));

  const collabMatch = pathname.match(/^\/api\/inquiries\/([^/]+)\/collaborators$/);
  if (collabMatch && method === "POST") return manageCollaborator(request, env, decodeURIComponent(collabMatch[1]));

  const msgsMatch = pathname.match(/^\/api\/inquiries\/([^/]+)\/messages$/);
  if (msgsMatch && method === "GET") return listInquiryMessages(request, env, decodeURIComponent(msgsMatch[1]));
  if (msgsMatch && method === "POST") return sendInquiryMessage(request, env, decodeURIComponent(msgsMatch[1]));

  const reportMatch = pathname.match(/^\/api\/inquiries\/([^/]+)\/reports$/);
  if (reportMatch && method === "POST") return submitInquiryReport(request, env, decodeURIComponent(reportMatch[1]));

  const completeMatch = pathname.match(/^\/api\/inquiries\/([^/]+)\/complete$/);
  if (completeMatch && method === "POST") return completeInquiryToArchive(request, env, decodeURIComponent(completeMatch[1]));

  const reviewMatch = pathname.match(/^\/api\/reports\/([^/]+)\/review$/);
  if (reviewMatch && method === "POST") return reviewInquiryReport(request, env, decodeURIComponent(reviewMatch[1]));

  if (pathname === "/api/archives" && method === "GET") return listArchives(request, env);
  const archiveMatch = pathname.match(/^\/api\/archives\/([^/]+)$/);
  if (archiveMatch && method === "PUT") return updateArchive(request, env, decodeURIComponent(archiveMatch[1]));
  if (archiveMatch && method === "DELETE") return deleteArchiveByMasterGM(request, env, decodeURIComponent(archiveMatch[1]));

  if (pathname === "/api/stats/monthly" && method === "GET") return getMonthlyStats(request, env);
  if (pathname === "/api/stats/permissions" && method === "POST") return grantStatsPermission(request, env);

  if (pathname === "/api/notifications" && method === "GET") return listNotifications(request, env);
  if (pathname === "/api/notifications/read" && method === "POST") return markNotificationsRead(request, env);
  if (pathname === "/api/notifications" && method === "DELETE") return deleteNotifications(request, env);
  const notificationDeleteMatch = pathname.match(/^\/api\/notifications\/([^/]+)$/);
  if (notificationDeleteMatch && method === "DELETE") return deleteNotifications(request, env, decodeURIComponent(notificationDeleteMatch[1]));
  if (pathname === "/api/push/subscribe" && method === "POST") return savePushSubscription(request, env);

  if (pathname === "/api/audit-logs" && method === "GET") return listAuditLogs(request, env);
  if (pathname === "/api/audit-logs" && method === "DELETE") return clearAllAuditLogs(request, env);
  const auditDelMatch = pathname.match(/^\/api\/audit-logs\/([^/]+)$/);
  if (auditDelMatch && method === "DELETE") return deleteAuditLogById(request, env, decodeURIComponent(auditDelMatch[1]));

  if (pathname === "/api/upload/inquiry-image" && method === "POST") return uploadInquiryImage(request, env);
  const mediaMatch = pathname.match(/^\/api\/media\/(.+)$/);
  if (mediaMatch && method === "GET") return serveInquiryMedia(request, env, mediaMatch[1]);

  return errorResponse("요청한 API 경로를 찾을 수 없습니다.", 404);
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runSystemBackup(env, "AUTO_CRON", "SYSTEM_CRON"));
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (pathname.startsWith("/api/")) {
      return handleApi(request, env, pathname);
    }

    if (env.ASSETS && typeof env.ASSETS.fetch === "function") {
      const assetRes = await env.ASSETS.fetch(request);
      if (assetRes.status !== 404 || pathname.includes(".")) {
        return assetRes;
      }
      const indexUrl = new URL("/index.html", request.url);
      return env.ASSETS.fetch(new Request(indexUrl.toString(), request));
    }

    return new Response("Not Found", { status: 404 });
  }
};
