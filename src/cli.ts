import fs from "fs";
import path from "path";
import pc from "picocolors";
import { loadAllServiceAccounts } from "./auth";
import { QuotaManager } from "./quota";
import {
  convertToFilePath,
  getPageIndexingStatus,
  getPublishMetadata,
  inferSiteFromUrls,
  normalizeUrls,
  requestIndexing,
  resolveSiteUrl,
} from "./gsc";
import { ask, promptPasteUrls, readUrlsFromFile } from "./input";
import { INDEXABLE_STATUSES, Status, UrlStatusCache, getEmojiForStatus } from "./types";

const ARGS = process.argv.slice(2);
const AUTO_YES = ARGS.includes("--yes") || ARGS.includes("-y");
const FROM_FILE_ONLY = ARGS.includes("--file");

const ROOT = process.cwd();
const ACCOUNTS_DIR = path.join(ROOT, "accounts");
const CACHE_DIR = path.join(ROOT, ".cache");
const URLS_FILE = path.join(ROOT, "urls.txt");
const REPORTS_DIR = path.join(ROOT, "reports");

const STATUS_CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 天内的状态缓存复用

function printHeader() {
  console.log("");
  console.log(pc.bold(pc.cyan("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")));
  console.log(pc.bold(pc.cyan("   Google 批量索引工具  (Google Batch Indexer)")));
  console.log(pc.bold(pc.cyan("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")));
  console.log("");
}

async function chooseInputMode(): Promise<"file" | "paste" | "both"> {
  if (FROM_FILE_ONLY) return "file";
  console.log(pc.bold("请选择 URL 来源："));
  console.log(`  ${pc.green("1")}) 读取 ${pc.cyan("urls.txt")} 文件`);
  console.log(`  ${pc.green("2")}) 手动粘贴（每行一个，空行结束）`);
  console.log(`  ${pc.green("3")}) 两者都要（文件 + 粘贴，自动去重）`);
  const ans = (await ask("请输入 1 / 2 / 3 (默认 1): ")) || "1";
  if (ans === "2") return "paste";
  if (ans === "3") return "both";
  return "file";
}

async function collectUrls(mode: "file" | "paste" | "both"): Promise<string[]> {
  const fromFile = mode !== "paste" ? readUrlsFromFile(URLS_FILE) : [];
  if (mode !== "paste") {
    console.log(pc.gray(`  已从 urls.txt 读取 ${fromFile.length} 个 URL`));
  }
  const fromPaste = mode !== "file" ? await promptPasteUrls() : [];
  if (mode !== "file") {
    console.log(pc.gray(`  粘贴输入 ${fromPaste.length} 个 URL`));
  }
  return Array.from(new Set([...fromFile, ...fromPaste]));
}

function buildStatusCachePath(siteUrl: string) {
  return path.join(CACHE_DIR, `${convertToFilePath(siteUrl)}.json`);
}

function loadStatusCache(cachePath: string): Record<string, UrlStatusCache> {
  if (!fs.existsSync(cachePath)) return {};
  try {
    return JSON.parse(fs.readFileSync(cachePath, "utf8"));
  } catch {
    return {};
  }
}

function saveStatusCache(cachePath: string, data: Record<string, UrlStatusCache>) {
  fs.mkdirSync(path.dirname(cachePath), { recursive: true });
  fs.writeFileSync(cachePath, JSON.stringify(data, null, 2));
}

function shouldRecheck(entry: UrlStatusCache): boolean {
  const indexable = INDEXABLE_STATUSES.includes(entry.status);
  const isOld = new Date(entry.lastCheckedAt).getTime() < Date.now() - STATUS_CACHE_TTL_MS;
  return indexable && isOld;
}

async function concurrentMap<T, R>(
  items: T[],
  concurrency: number,
  task: (item: T, i: number) => Promise<R>,
  onProgress?: (done: number, total: number) => void
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  let done = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++;
      results[i] = await task(items[i], i);
      done++;
      onProgress?.(done, items.length);
    }
  });
  await Promise.all(workers);
  return results;
}

function writeCsvReport(
  siteUrl: string,
  rows: Array<{ url: string; prevStatus: string; submitted: boolean; submitMsg: string; account: string }>
) {
  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = path.join(REPORTS_DIR, `${convertToFilePath(siteUrl)}_${stamp}.csv`);
  const header = "url,prev_status,submitted,message,account\n";
  const body = rows
    .map((r) => {
      const esc = (s: string) => `"${(s || "").replace(/"/g, '""')}"`;
      return [esc(r.url), esc(r.prevStatus), r.submitted, esc(r.submitMsg), esc(r.account)].join(",");
    })
    .join("\n");
  fs.writeFileSync(file, header + body);
  console.log(pc.gray(`📝 报告已保存: ${path.relative(ROOT, file)}`));
}

async function main() {
  printHeader();

  const accounts = await loadAllServiceAccounts(ACCOUNTS_DIR);
  const quota = new QuotaManager(accounts, CACHE_DIR);

  const mode = await chooseInputMode();
  const urls = await collectUrls(mode);

  if (urls.length === 0) {
    console.log(pc.yellow("\n⚠️  没有任何 URL，程序结束。"));
    return;
  }
  console.log(pc.bold(`\n🔢 共收到 ${urls.length} 个 URL（已去重）`));

  // 推断站点
  const inferred = inferSiteFromUrls(urls);
  if (!inferred) {
    console.error(pc.red("❌ 无法从 URL 中解析出站点域名，请检查输入。"));
    process.exit(1);
  }
  console.log(pc.gray(`🔎 自动识别站点: ${inferred}`));

  // 在所有账号中寻找有权限的 siteUrl
  const tokens = accounts.map((a) => a.accessToken);
  const siteUrl = await resolveSiteUrl(tokens, inferred);
  if (!siteUrl) {
    console.error(pc.red(`❌ 没有任何 service account 拥有站点 ${inferred} 的权限。`));
    console.error(pc.yellow("   请在 Google Search Console 中把账号邮箱添加为「所有者」。"));
    process.exit(1);
  }
  console.log(pc.green(`✅ 匹配到 Search Console 站点: ${siteUrl}\n`));

  const normalized = normalizeUrls(siteUrl, urls);

  // 第 1 步：查索引状态
  console.log(pc.bold("━━ 第 1 步：检测索引状态 ━━"));
  const cachePath = buildStatusCachePath(siteUrl);
  const statusCache = loadStatusCache(cachePath);
  const inspectorToken = accounts[0].accessToken; // URL Inspection 配额 2000/天/站点，一个账号足够
  const urlStatuses: Record<string, Status> = {};

  await concurrentMap(
    normalized,
    10,
    async (url) => {
      const cached = statusCache[url];
      if (cached && !shouldRecheck(cached)) {
        urlStatuses[url] = cached.status;
        return;
      }
      const status = await getPageIndexingStatus(inspectorToken, siteUrl, url);
      urlStatuses[url] = status;
      statusCache[url] = { status, lastCheckedAt: new Date().toISOString() };
    },
    (done, total) => {
      if (done % 10 === 0 || done === total) {
        process.stdout.write(pc.gray(`\r  进度: ${done}/${total}`));
      }
    }
  );
  console.log("");
  saveStatusCache(cachePath, statusCache);

  const buckets: Record<string, string[]> = {};
  for (const url of normalized) {
    const s = urlStatuses[url] || Status.Error;
    (buckets[s] ||= []).push(url);
  }
  console.log("");
  for (const [s, list] of Object.entries(buckets)) {
    console.log(`  ${getEmojiForStatus(s as Status)} ${s}: ${pc.bold(String(list.length))}`);
  }

  const indexable = normalized.filter((u) => INDEXABLE_STATUSES.includes(urlStatuses[u]));
  if (indexable.length === 0) {
    console.log(pc.green("\n🎉 所有 URL 都已经被 Google 收录，无需提交。"));
    quota.printSummary();
    return;
  }

  console.log(pc.bold(`\n✨ 有 ${pc.yellow(String(indexable.length))} 个 URL 可以提交索引`));
  if (!AUTO_YES) {
    const confirm = (await ask(`是否开始提交？(Y/n): `)) || "y";
    if (confirm.toLowerCase() !== "y" && confirm.toLowerCase() !== "yes") {
      console.log(pc.gray("已取消。"));
      return;
    }
  } else {
    console.log(pc.gray("（--yes 已启用，自动确认提交）"));
  }

  // 第 2 步：逐个提交，自动轮换账号
  console.log(pc.bold("\n━━ 第 2 步：提交到 Google Indexing API ━━\n"));

  const rows: Array<{ url: string; prevStatus: string; submitted: boolean; submitMsg: string; account: string }> = [];
  let success = 0;
  let alreadyRequested = 0;
  let failed = 0;

  for (let i = 0; i < indexable.length; i++) {
    const url = indexable[i];
    const acct = quota.getAvailable();
    if (!acct) {
      console.log(pc.red(`\n🚨 所有账号今日配额已用尽，剩余 ${indexable.length - i} 个 URL 未提交。`));
      console.log(pc.yellow("   可以明天再跑，或者添加更多 service account（不同 GCP 项目）。"));
      for (let j = i; j < indexable.length; j++) {
        rows.push({
          url: indexable[j],
          prevStatus: urlStatuses[indexable[j]],
          submitted: false,
          submitMsg: "quota exhausted",
          account: "",
        });
      }
      break;
    }

    const prefix = pc.gray(`[${i + 1}/${indexable.length}]`);
    const meta = await getPublishMetadata(acct.accessToken, url);

    if (meta === 404) {
      const res = await requestIndexing(acct.accessToken, url);
      quota.consume(acct.email);
      if (res.ok) {
        console.log(`${prefix} 🚀 已提交: ${url}`);
        success++;
        rows.push({
          url,
          prevStatus: urlStatuses[url],
          submitted: true,
          submitMsg: "submitted",
          account: acct.email,
        });
      } else {
        console.log(`${prefix} ${pc.red("❌ 失败")}: ${url} [${res.status}]`);
        failed++;
        rows.push({
          url,
          prevStatus: urlStatuses[url],
          submitted: false,
          submitMsg: `HTTP ${res.status}: ${(res.body || "").slice(0, 120)}`,
          account: acct.email,
        });
        if (res.status === 429) {
          console.log(pc.yellow(`   触发限流，当前账号标记为用满 200，切换下一个账号。`));
          quota.markExhausted(acct.email);
        }
      }
    } else if (meta < 400) {
      console.log(`${prefix} 🕛 之前已提交过: ${url}`);
      alreadyRequested++;
      rows.push({
        url,
        prevStatus: urlStatuses[url],
        submitted: false,
        submitMsg: "already requested previously",
        account: acct.email,
      });
    } else {
      console.log(`${prefix} ${pc.red("⚠️  获取元数据失败")}: ${url} [${meta}]`);
      failed++;
      rows.push({
        url,
        prevStatus: urlStatuses[url],
        submitted: false,
        submitMsg: `metadata HTTP ${meta}`,
        account: acct.email,
      });
      if (meta === 429) {
        quota.markExhausted(acct.email);
      }
    }
  }

  console.log("");
  console.log(pc.bold("━━ 结果汇总 ━━"));
  console.log(`  ${pc.green("✅ 成功提交")}: ${success}`);
  console.log(`  ${pc.cyan("🕛 之前已提交")}: ${alreadyRequested}`);
  console.log(`  ${pc.red("❌ 失败")}: ${failed}`);

  quota.printSummary();
  writeCsvReport(siteUrl, rows);

  console.log(pc.bold("👍 全部完成！"));
  console.log(pc.gray("   提示：Google 通常需要几小时到几天才会真正收录页面。\n"));
}

main().catch((err) => {
  console.error(pc.red("\n💥 程序异常退出："));
  console.error(err);
  process.exit(1);
});
