import fs from "fs";
import readline from "readline";
import pc from "picocolors";

/** 从 txt 文件读取 URL 列表，忽略空行和以 # 开头的注释行 */
export function readUrlsFromFile(filePath: string): string[] {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, "utf8");
  return raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("#"));
}

/** 交互式粘贴 URL；空行结束 */
export async function promptPasteUrls(): Promise<string[]> {
  console.log(pc.cyan("\n📋 请粘贴要提交的 URL（每行一个，输入空行结束）："));
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const urls: string[] = [];
  return new Promise((resolve) => {
    const onLine = (line: string) => {
      const t = line.trim();
      if (t === "") {
        rl.removeListener("line", onLine);
        rl.close();
        resolve(urls);
        return;
      }
      if (!t.startsWith("#")) urls.push(t);
    };
    rl.on("line", onLine);
  });
}

export function ask(question: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}
