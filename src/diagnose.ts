import { loadAllServiceAccounts } from "./auth";
import { getSites } from "./gsc";
import pc from "picocolors";
import path from "path";

async function main() {
  const accounts = await loadAllServiceAccounts(path.join(process.cwd(), "accounts"));
  console.log(pc.bold("\n🔍 每个账号能访问的 Search Console 站点列表：\n"));

  for (const acct of accounts) {
    console.log(pc.cyan(`📧 ${acct.email}`));
    const sites = await getSites(acct.accessToken);
    if (sites.length === 0) {
      console.log(pc.red(`   (没有任何站点权限)`));
    } else {
      for (const s of sites) console.log(`   • ${s}`);
    }
    console.log("");
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
