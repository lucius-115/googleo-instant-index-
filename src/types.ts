export enum Status {
  SubmittedAndIndexed = "Submitted and indexed",
  DuplicateWithoutUserSelectedCanonical = "Duplicate without user-selected canonical",
  CrawledCurrentlyNotIndexed = "Crawled - currently not indexed",
  DiscoveredCurrentlyNotIndexed = "Discovered - currently not indexed",
  PageWithRedirect = "Page with redirect",
  URLIsUnknownToGoogle = "URL is unknown to Google",
  RateLimited = "RateLimited",
  Forbidden = "Forbidden",
  Error = "Error",
}

export const INDEXABLE_STATUSES: Status[] = [
  Status.DiscoveredCurrentlyNotIndexed,
  Status.CrawledCurrentlyNotIndexed,
  Status.URLIsUnknownToGoogle,
  Status.Forbidden,
  Status.Error,
  Status.RateLimited,
];

export interface ServiceAccount {
  file: string;
  email: string;
  privateKey: string;
  accessToken: string;
}

export interface UrlStatusCache {
  status: Status;
  lastCheckedAt: string;
}

export function getEmojiForStatus(status: Status): string {
  switch (status) {
    case Status.SubmittedAndIndexed:
      return "✅";
    case Status.DuplicateWithoutUserSelectedCanonical:
      return "😵";
    case Status.CrawledCurrentlyNotIndexed:
    case Status.DiscoveredCurrentlyNotIndexed:
      return "👀";
    case Status.PageWithRedirect:
      return "🔀";
    case Status.URLIsUnknownToGoogle:
      return "❓";
    case Status.RateLimited:
      return "🚦";
    default:
      return "❌";
  }
}
