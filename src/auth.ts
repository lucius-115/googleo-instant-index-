import fs from "fs";
import path from "path";
import { google } from "googleapis";
import pc from "picocolors";
import { ServiceAccount } from "./types";

const SCOPES = [
  "https://www.googleapis.com/auth/webmasters.readonly",
  "https://www.googleapis.com/auth/indexing",
];

/**
 * 从 accounts 目录加载所有 service account JSON 文件。
 * 同时兼容项目根目录下的 service_account.json（原 goenning 项目的默认位置）。
 */
export async function loadAllServiceAccounts(accountsDir: string): Promise<ServiceAccount[]> {
  const files: string[] = [];

  if (fs.existsSync(accountsDir)) {
    const entries = fs.readdirSync(accountsDir).filter((f) => f.endsWith(".json"));
    for (const f of entries) files.push(path.join(accountsDir, f));
  }

  const rootKey = path.join(process.cwd(), "service_account.json");
  if (fs.existsSync(rootKey)) files.push(rootKey);

  if (files.length === 0) {
    console.error(pc.red("❌ 没有找到任何 service account 文件。"));
    console.error(pc.yellow(`   请把 JSON 凭证文件放到: ${accountsDir}`));
    console.error(pc.yellow(`   或者放在项目根目录并命名为 service_account.json`));
    process.exit(1);
  }

  const accounts: ServiceAccount[] = [];
  for (const file of files) {
    try {
      const raw = JSON.parse(fs.readFileSync(file, "utf8"));
      if (!raw.client_email || !raw.private_key) {
        console.warn(pc.yellow(`⚠️  跳过 ${path.basename(file)}（缺少 client_email 或 private_key）`));
        continue;
      }
      const jwt = new google.auth.JWT(raw.client_email, undefined, raw.private_key, SCOPES, undefined);
      const tokens = await jwt.authorize();
      if (!tokens.access_token) {
        console.warn(pc.yellow(`⚠️  ${raw.client_email} 获取 access token 失败，跳过`));
        continue;
      }
      accounts.push({
        file: path.basename(file),
        email: raw.client_email,
        privateKey: raw.private_key,
        accessToken: tokens.access_token,
      });
      console.log(pc.green(`✅ 已加载账号: ${raw.client_email} (${path.basename(file)})`));
    } catch (err) {
      console.warn(pc.yellow(`⚠️  加载 ${path.basename(file)} 失败: ${(err as Error).message}`));
    }
  }

  if (accounts.length === 0) {
    console.error(pc.red("❌ 没有可用的 service account。"));
    process.exit(1);
  }

  console.log(pc.cyan(`\n🔑 共加载 ${accounts.length} 个 service account\n`));
  return accounts;
}
