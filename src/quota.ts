import fs from "fs";
import path from "path";
import pc from "picocolors";
import { ServiceAccount } from "./types";

const DAILY_PUBLISH_QUOTA = 200;

interface QuotaFile {
  date: string;
  usage: Record<string, number>;
}

/**
 * 追踪每个 service account 的每日 Indexing API 配额（200 次/天），
 * 并在当前账号用尽时自动轮换到下一个。
 */
export class QuotaManager {
  private stateFile: string;
  private today: string;
  private usage: Record<string, number> = {};
  private accounts: ServiceAccount[];
  private currentIndex = 0;

  constructor(accounts: ServiceAccount[], cacheDir: string) {
    this.accounts = accounts;
    this.today = new Date().toISOString().slice(0, 10);
    this.stateFile = path.join(cacheDir, "quota-state.json");
    fs.mkdirSync(cacheDir, { recursive: true });
    this.load();
  }

  private load() {
    if (fs.existsSync(this.stateFile)) {
      try {
        const data = JSON.parse(fs.readFileSync(this.stateFile, "utf8")) as QuotaFile;
        if (data.date === this.today) this.usage = data.usage || {};
      } catch {
      }
    }
    for (const a of this.accounts) {
      if (!(a.email in this.usage)) this.usage[a.email] = 0;
    }
    for (let i = 0; i < this.accounts.length; i++) {
      if (this.usage[this.accounts[i].email] < DAILY_PUBLISH_QUOTA) {
        this.currentIndex = i;
        break;
      }
    }
  }

  private save() {
    const data: QuotaFile = { date: this.today, usage: this.usage };
    fs.writeFileSync(this.stateFile, JSON.stringify(data, null, 2));
  }

  /** 返回一个当前还有配额的账号；如果全部用完返回 null */
  getAvailable(): ServiceAccount | null {
    for (let i = 0; i < this.accounts.length; i++) {
      const idx = (this.currentIndex + i) % this.accounts.length;
      if (this.usage[this.accounts[idx].email] < DAILY_PUBLISH_QUOTA) {
        if (idx !== this.currentIndex) {
          console.log(
            pc.cyan(
              `🔄 切换账号: ${this.accounts[idx].email}（剩余 ${
                DAILY_PUBLISH_QUOTA - this.usage[this.accounts[idx].email]
              } 次）`
            )
          );
        }
        this.currentIndex = idx;
        return this.accounts[idx];
      }
    }
    return null;
  }

  /** 记录一次发布调用 */
  consume(email: string) {
    this.usage[email] = (this.usage[email] || 0) + 1;
    this.save();
  }

  /** 把某个账号的今日配额直接标记为用尽（用于命中 429 限流后快速切换） */
  markExhausted(email: string) {
    this.usage[email] = DAILY_PUBLISH_QUOTA;
    this.save();
  }

  /** 返回某账号今日剩余配额 */
  remaining(email: string): number {
    return DAILY_PUBLISH_QUOTA - (this.usage[email] || 0);
  }

  printSummary() {
    console.log(pc.bold("\n📊 账号配额使用情况（今日）"));
    for (const a of this.accounts) {
      const used = this.usage[a.email] || 0;
      const remain = DAILY_PUBLISH_QUOTA - used;
      const bar = buildBar(used, DAILY_PUBLISH_QUOTA);
      const color = remain === 0 ? pc.red : remain < 50 ? pc.yellow : pc.green;
      console.log(`  ${color(a.email.padEnd(50))} ${bar} ${used}/${DAILY_PUBLISH_QUOTA}`);
    }
    console.log("");
  }
}

function buildBar(used: number, total: number, width = 20) {
  const filled = Math.round((used / total) * width);
  return `[${"█".repeat(filled)}${"░".repeat(width - filled)}]`;
}
