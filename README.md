# Google 批量索引工具 (Google Batch Indexer)

基于 [goenning/google-indexing-script](https://github.com/goenning/google-indexing-script) 二次开发，针对实际使用做了三处增强：

1. **多 service account 自动轮换**  
   把多个账号 JSON 丢进 `accounts/`，工具会自动追踪每个账号的每日 200 次配额，用完一个切下一个。
2. **先查状态再提交**  
   对每个 URL 先用 URL Inspection API 查询索引状态，只对 **"未收录 / 已发现未抓取 / 已抓取未索引"** 等状态的页面调用配额宝贵的 Publish 接口，节省配额。
3. **两种输入方式**  
   支持从 `urls.txt` 批量读取，或直接在终端里交互式粘贴；两种可同时使用并自动去重。

---

## 一、前置条件

### 1. Google Cloud 端

- 在 Google Cloud Console 启用两个 API：
  - **Web Search Indexing API**（提交索引用）
  - **Google Search Console API**（查询索引状态用）
- 创建 **Service Account**，下载 JSON 凭证文件。

> 每个 GCP 项目的 Indexing API 发布配额为 **200 次/天**。  
> 想提升上限就创建多个 GCP 项目、每个项目里建一个 service account。

### 2. Search Console 端

把 service account 的邮箱（JSON 里的 `client_email` 字段）在 **Google Search Console** 里添加为站点的「所有者」。

> 注意是「所有者（Owner）」级别，不是普通用户。  
> 多个账号要分别添加。

---

## 二、安装

项目已经初始化好了，首次运行只需要：

```powershell
npm install
```

（如果已经装过可以跳过。Node.js 建议 18+，推荐 20+。）

---

## 三、配置凭证

把下载的 service account JSON 文件都丢到项目根目录的 `accounts/` 文件夹里：

```
accounts/
  ├─ project-a.json
  ├─ project-b.json
  └─ project-c.json
```

名字随便取，工具会扫描所有 `.json` 文件。

> 也支持原项目的老做法：在项目根放一个叫 `service_account.json` 的文件。  
> `accounts/` 里的文件和根目录下的 `service_account.json` 可以同时存在。

---

## 四、使用

### 方式 1：文件 + 交互命令

```powershell
npm run index
```

工具会交互式地问你：
- URL 从哪来？（文件 / 粘贴 / 两者）
- 是否确认开始提交？

**推荐工作流**：把要提交的 URL 复制到 `urls.txt`（每行一个），然后运行上面的命令，选 `1`。

### urls.txt 示例

```
# 以 # 开头的行会被忽略，可以写注释
https://your-domain.com/article-1
https://your-domain.com/article-2
https://your-domain.com/2026/04/new-post
# 也支持相对路径
/blog/post-3
```

### 方式 2：手动粘贴

运行后选 `2`，把 URL 列表粘到终端，最后按一次空回车结束输入。

---

## 五、运行示例

```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   Google 批量索引工具  (Google Batch Indexer)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

✅ 已加载账号: bot-a@project-a.iam.gserviceaccount.com (project-a.json)
✅ 已加载账号: bot-b@project-b.iam.gserviceaccount.com (project-b.json)
🔑 共加载 2 个 service account

请选择 URL 来源：
  1) 读取 urls.txt 文件
  2) 手动粘贴（每行一个，空行结束）
  3) 两者都要（文件 + 粘贴，自动去重）
请输入 1 / 2 / 3 (默认 1): 1
  已从 urls.txt 读取 350 个 URL

🔢 共收到 350 个 URL（已去重）
🔎 自动识别站点: https://your-domain.com/
✅ 匹配到 Search Console 站点: sc-domain:your-domain.com

━━ 第 1 步：检测索引状态 ━━
  进度: 350/350
  ✅ Submitted and indexed: 210
  👀 Discovered - currently not indexed: 98
  👀 Crawled - currently not indexed: 35
  ❓ URL is unknown to Google: 7

✨ 有 140 个 URL 可以提交索引
是否开始提交？(Y/n): y

━━ 第 2 步：提交到 Google Indexing API ━━

[1/140] 🚀 已提交: https://your-domain.com/...
...
[200/140] 🔄 切换账号: bot-b@project-b.iam.gserviceaccount.com（剩余 200 次）
...

━━ 结果汇总 ━━
  ✅ 成功提交: 138
  🕛 之前已提交: 2
  ❌ 失败: 0

📊 账号配额使用情况（今日）
  bot-a@project-a.iam.gserviceaccount.com  [████████████████████] 200/200
  bot-b@project-b.iam.gserviceaccount.com  [████░░░░░░░░░░░░░░░░]  38/200

📝 报告已保存: reports\sc-domain_your-domain.com_2026-04-24T....csv
👍 全部完成！
```

---

## 六、目录结构

```
.
├─ src/
│  ├─ cli.ts        # 主程序入口（交互流程）
│  ├─ auth.ts       # 多账号加载 + token 获取
│  ├─ quota.ts      # 每日配额追踪和账号轮换
│  ├─ gsc.ts        # GSC 站点匹配 + 索引状态 + 提交
│  ├─ input.ts      # TXT 读取 + 交互粘贴
│  └─ types.ts
├─ accounts/        # 放 service account JSON（被 gitignore）
├─ urls.txt         # 待处理的 URL 列表
├─ reports/         # 自动生成的 CSV 报告
├─ .cache/          # 状态缓存 + 配额状态（自动生成）
├─ package.json
├─ tsconfig.json
└─ README.md
```

---

## 七、常见问题

**Q：配额提示耗尽，但 Google 后台显示我还没用完？**  
A：工具里的配额是本地记账。如果运行了其他脚本绕开了本工具，或者想强制重置，直接删除 `.cache/quota-state.json` 即可。

**Q：状态检测结果会缓存多久？**  
A：对于已收录状态永久缓存；对于「未收录」状态默认 14 天后重查。删除 `.cache/*.json` 可强制重查。

**Q：我只有一个 service account 可以用吗？**  
A：可以。工具照样能跑，只是配额上限是 200/天。

**Q：Google 收到提交后多久会真正索引？**  
A：通常几小时到几天不等。这个工具只是"催 Google"尽快来抓取，不能保证一定收录。页面本身质量（原创性、内链、加载速度等）才是决定能否收录的关键。

**Q：出现 `403 Forbidden` 怎么办？**  
A：99% 的情况是 service account 的邮箱没被加到 Search Console 的「所有者」里。去 GSC 的「设置 → 用户和权限」检查一下。

---

## 八、原项目致谢

核心的 Indexing API 调用逻辑参考自 [goenning/google-indexing-script](https://github.com/goenning/google-indexing-script)（MIT License）。感谢原作者 Guilherme Oenning。
