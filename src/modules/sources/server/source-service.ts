import { companyProfile, sourceRegistry } from "@/modules/catalog";
import {
  crawlMetrics, crawlPerformance, crawlSource, isWorkdayHost, normalizeSource, readWorkdayCooldown, requestLimiter,
  saveWorkdayCooldown, WorkdayRateLimitError, type SourceAdapter, type SourceRecord, type WorkdayRateLimit,
} from "@/modules/crawling";
import { withSyncSignal } from "@/shared/lib/cancellation";
import { AppError } from "@/shared/lib/errors";

export async function listSources(db: D1Database) {
  const rows = await db.prepare(`SELECT s.*,
    (SELECT COUNT(*) FROM jobs j WHERE j.source_id=s.id) AS job_count
    FROM sources s ORDER BY s.created_at DESC`).all();
  return rows.results;
}

export type NewSource = { name?: string; url?: string; adapter?: SourceAdapter; enabled?: boolean; lastError?: string };

export async function createSource(db: D1Database, payload: NewSource) {
  const name = payload.name?.trim();
  const inputUrl = payload.url?.trim();
  if (!name || !inputUrl) throw new AppError(400, "公司名称和招聘网站 URL 必填");
  const normalized = normalizeSource(inputUrl, payload.adapter ?? "auto");
  try {
    const result = await db.prepare(`INSERT INTO sources (name,url,adapter,enabled,last_error,created_at,updated_at)
      VALUES (?1,?2,?3,?4,?5,?6,?6)`).bind(name, normalized.canonicalInput, normalized.adapter,
        payload.enabled === false ? 0 : 1, payload.lastError?.slice(0, 500) || null, new Date().toISOString()).run();
    return { id: result.meta.last_row_id, adapter: normalized.adapter };
  } catch (error) {
    if (error instanceof Error && /UNIQUE/i.test(error.message)) throw new AppError(400, "这个来源已经添加过了");
    throw error;
  }
}

/** Pause or resume sources. Paused sources are skipped by sync; their jobs age out normally. */
export async function setSourcesPaused(db: D1Database, ids: number[], paused: boolean) {
  const unique = [...new Set(ids)].filter(id => Number.isSafeInteger(id) && id > 0);
  if (!unique.length) throw new AppError(400, "请选择要操作的来源");
  const now = new Date().toISOString();
  const results = await db.batch(unique.map(id => db.prepare("UPDATE sources SET paused=?1,paused_at=?2,updated_at=?3 WHERE id=?4")
    .bind(paused ? 1 : 0, paused ? now : null, now, id)));
  const changed = results.reduce((sum, result) => sum + Number(result.meta.changes ?? 0), 0);
  if (!changed) throw new AppError(404, "来源不存在");
  return { changed, paused };
}

export async function deleteSource(db: D1Database, sourceId: number) {
  await db.batch([
    db.prepare("DELETE FROM jobs WHERE source_id=?1").bind(sourceId),
    db.prepare("DELETE FROM sources WHERE id=?1").bind(sourceId),
  ]);
}

/**
 * Crawl one source now and record whether it works. A valid board may have zero
 * postings today; empty results are healthy. Workday sources respect the shared
 * 429 cooldown and never run next to a sync.
 */
export async function verifySource(db: D1Database, sourceId: number, signal: AbortSignal) {
  const source = await db.prepare("SELECT id,name,url,adapter FROM sources WHERE id=?1").bind(sourceId).first<SourceRecord>();
  if (!source) throw new AppError(404, "来源不存在");
  const profile = companyProfile(source);
  const url = profile?.url ?? source.url;
  const workday = URL.canParse(url) && isWorkdayHost(new URL(url).hostname);
  const limited = (cooldown: WorkdayRateLimit) => {
    const wait = cooldown.retryAt === null ? null : Math.max(0, Math.ceil((cooldown.retryAt - Date.now()) / 1000));
    return new AppError(429, `HTTP 429 · ${cooldown.address}`, { ok: false, id: sourceId, name: source.name, cooldown },
      wait === null ? {} : { "Retry-After": String(wait) });
  };
  if (workday) {
    const cooldown = await readWorkdayCooldown(db);
    if (cooldown) throw limited(cooldown);
    const running = await db.prepare(`SELECT 1 FROM scrape_runs WHERE id=(SELECT MAX(id) FROM scrape_runs)
      AND status IN ('running','cancelling')`).first();
    if (running) throw new AppError(409, "同步进行中，完成后再验证 Workday 来源");
  }
  try {
    const jobs = workday ? await withSyncSignal(signal, () =>
      crawlPerformance.run({ metrics: crawlMetrics(), limit: requestLimiter(1) }, () => crawlSource(source))) : await crawlSource(source);
    const now = new Date().toISOString();
    const adapter = profile?.adapter ?? source.adapter;
    const warning = jobs.warnings?.join("\n") || null;
    await db.prepare("UPDATE sources SET enabled=1,last_error=?4,last_success_at=?1,updated_at=?1,adapter=?3,url=?5 WHERE id=?2")
      .bind(now, sourceId, adapter, warning, url).run();
    return { ok: true, empty: !jobs.length, partial: !!warning, warning, id: sourceId, name: source.name, jobs: jobs.length, adapter };
  } catch (error) {
    if (error instanceof WorkdayRateLimitError) {
      await saveWorkdayCooldown(db, error.cooldown);
      throw limited(error.cooldown);
    }
    if (workday && signal.aborted) throw new AppError(408, "验证已取消");
    const message = error instanceof Error ? error.message : "验证失败";
    await db.prepare("UPDATE sources SET enabled=0,last_error=?1,updated_at=?2,url=?4,adapter=?5 WHERE id=?3")
      .bind(message.slice(0, 500), new Date().toISOString(), sourceId, url, profile?.adapter ?? source.adapter).run();
    throw new AppError(422, message, { ok: false, id: sourceId, name: source.name });
  }
}

/** Upsert the catalog's sources (disabled until verified); corrected URLs keep job history. */
export async function importRegistry(db: D1Database) {
  const now = new Date().toISOString();
  let imported = 0;
  for (const item of sourceRegistry) {
    const profile = companyProfile(item);
    const normalized = normalizeSource(profile?.url ?? item.url, profile?.adapter ?? "auto");
    const existing = await db.prepare("SELECT id,url FROM sources WHERE name=?1 LIMIT 1").bind(item.name).first<{ id: number; url: string }>();
    if (existing && existing.url !== normalized.canonicalInput) {
      // A corrected career URL must not destroy saved jobs or candidate history.
      await db.prepare("UPDATE sources SET url=?1,adapter=?2,enabled=0,last_error=?3,updated_at=?4 WHERE id=?5")
        .bind(normalized.canonicalInput, normalized.adapter, "招聘入口已更新，等待实际验证", now, existing.id).run();
    }
  }
  for (let i = 0; i < sourceRegistry.length; i += 40) {
    const statements = sourceRegistry.slice(i, i + 40).map((item) => {
      const provider = item.kind === "provider";
      const profile = companyProfile(item);
      const normalized = normalizeSource(profile?.url ?? item.url, profile?.adapter ?? "auto");
      const reason = provider ? item.note ?? "ATS 平台本身不是单一职位源" : "等待实际抓取验证";
      return db.prepare(`INSERT INTO sources (name,url,adapter,enabled,last_error,created_at,updated_at)
        VALUES (?1,?2,?3,0,?4,?5,?5)
        ON CONFLICT(url) DO UPDATE SET name=excluded.name,adapter=excluded.adapter,
        enabled=CASE WHEN sources.last_success_at IS NOT NULL THEN sources.enabled ELSE 0 END,
        last_error=CASE WHEN sources.last_success_at IS NOT NULL THEN sources.last_error ELSE excluded.last_error END,
        updated_at=excluded.updated_at`)
        .bind(item.name, normalized.canonicalInput, normalized.adapter, reason, now);
    });
    const results = await db.batch(statements);
    imported += results.reduce((sum, result) => sum + Number(result.meta.changes ?? 0), 0);
  }
  return { total: sourceRegistry.length, imported };
}
