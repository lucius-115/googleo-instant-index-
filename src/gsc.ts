import { webmasters_v3 } from "googleapis";
import { Status } from "./types";

/** 带重试的 fetch */
export async function fetchRetry(url: string, options: RequestInit, retries = 5): Promise<Response> {
  try {
    const response = await fetch(url, options);
    if (response.status >= 500) {
      const body = await response.text();
      throw new Error(`Server error ${response.status}: ${body}`);
    }
    return response;
  } catch (err) {
    if (retries <= 0) throw err;
    await new Promise((r) => setTimeout(r, 1000));
    return fetchRetry(url, options, retries - 1);
  }
}

export function convertToSiteUrl(input: string) {
  if (input.startsWith("http://") || input.startsWith("https://")) {
    return input.endsWith("/") ? input : `${input}/`;
  }
  return `sc-domain:${input}`;
}

export function convertToFilePath(p: string) {
  return p
    .replace("http://", "http_")
    .replace("https://", "https_")
    .replaceAll("/", "_")
    .replaceAll(":", "_");
}

function convertToSCDomain(httpUrl: string) {
  return `sc-domain:${httpUrl.replace("http://", "").replace("https://", "").replace("/", "")}`;
}

function convertToHTTP(domain: string) {
  return `http://${domain}/`;
}

function convertToHTTPS(domain: string) {
  return `https://${domain}/`;
}

/** 获取 service account 有权限访问的站点列表 */
export async function getSites(accessToken: string): Promise<string[]> {
  const response = await fetchRetry("https://www.googleapis.com/webmasters/v3/sites", {
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (response.status === 403) return [];
  const body = (await response.json()) as webmasters_v3.Schema$SitesListResponse;
  if (!body.siteEntry) return [];
  return body.siteEntry.map((x) => x.siteUrl!).filter(Boolean);
}

/** 给定站点和账号列表，找到对应的 siteUrl 格式（sc-domain: 或 https://） */
export async function resolveSiteUrl(
  accessTokens: string[],
  siteInput: string
): Promise<string | null> {
  const candidates: string[] = [];
  if (siteInput.startsWith("https://")) {
    candidates.push(siteInput, convertToHTTP(siteInput.replace("https://", "")), convertToSCDomain(siteInput));
  } else if (siteInput.startsWith("http://")) {
    candidates.push(siteInput, convertToHTTPS(siteInput.replace("http://", "")), convertToSCDomain(siteInput));
  } else if (siteInput.startsWith("sc-domain:")) {
    candidates.push(
      siteInput,
      convertToHTTP(siteInput.replace("sc-domain:", "")),
      convertToHTTPS(siteInput.replace("sc-domain:", ""))
    );
  } else {
    candidates.push(`sc-domain:${siteInput}`, `https://${siteInput}/`, `http://${siteInput}/`);
  }

  for (const token of accessTokens) {
    const sites = await getSites(token);
    for (const c of candidates) {
      if (sites.includes(c)) return c;
    }
  }
  return null;
}

/**
 * 根据 URL 列表推断站点。
 * 取出现次数最多的域名作为站点。
 */
export function inferSiteFromUrls(urls: string[]): string | null {
  const domainCount: Record<string, number> = {};
  for (const u of urls) {
    try {
      const parsed = new URL(u);
      const key = `${parsed.protocol}//${parsed.host}/`;
      domainCount[key] = (domainCount[key] || 0) + 1;
    } catch {
    }
  }
  const sorted = Object.entries(domainCount).sort((a, b) => b[1] - a[1]);
  return sorted[0]?.[0] || null;
}

export function normalizeUrls(siteUrl: string, urls: string[]): string[] {
  const protocol = siteUrl.startsWith("http://") ? "http://" : "https://";
  const domain = siteUrl.replace("https://", "").replace("http://", "").replace("sc-domain:", "").replace(/\/$/, "");
  return urls.map((url) => {
    url = url.trim();
    if (!url) return url;
    if (url.startsWith("/")) return `${protocol}${domain}${url}`;
    if (url.startsWith("http://") || url.startsWith("https://")) return url;
    if (url.startsWith(domain)) return `${protocol}${url}`;
    return `${protocol}${domain}/${url}`;
  });
}

/** 查询单个 URL 的索引状态 */
export async function getPageIndexingStatus(
  accessToken: string,
  siteUrl: string,
  inspectionUrl: string
): Promise<Status> {
  try {
    const response = await fetchRetry("https://searchconsole.googleapis.com/v1/urlInspection/index:inspect", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ inspectionUrl, siteUrl }),
    });

    if (response.status === 403) return Status.Forbidden;
    if (response.status === 429) return Status.RateLimited;
    if (response.status >= 300) return Status.Error;

    const body: any = await response.json();
    return body.inspectionResult?.indexStatusResult?.coverageState || Status.Error;
  } catch {
    return Status.Error;
  }
}

/** 查询发布元数据 */
export async function getPublishMetadata(accessToken: string, url: string): Promise<number> {
  const response = await fetchRetry(
    `https://indexing.googleapis.com/v3/urlNotifications/metadata?url=${encodeURIComponent(url)}`,
    {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );
  return response.status;
}

/** 发布（提交索引请求） */
export async function requestIndexing(
  accessToken: string,
  url: string
): Promise<{ ok: boolean; status: number; body?: string }> {
  const response = await fetchRetry("https://indexing.googleapis.com/v3/urlNotifications:publish", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ url, type: "URL_UPDATED" }),
  });
  if (response.status < 300) return { ok: true, status: response.status };
  const body = await response.text();
  return { ok: false, status: response.status, body };
}
