/**
 * 部署前同步线上留言
 *
 * 自动部署会把仓库里的 data/comments.json 覆盖上线，留言云函数写进服务器
 * 的新留言就会被冲掉。这个脚本在部署前拉一次线上接口，把最新留言写回
 * data/comments.json，让上传内容与线上保持一致。
 *
 * 抓取或校验失败时不阻断部署：保留仓库里的版本，只打印警告。
 *
 * 同步完成后，如果内容有变化且提供了 GITHUB_TOKEN，会用 GitHub Contents API
 * 把 data/comments.json 回写到仓库（这样 README 的留言徽章能反映线上数据）。
 *
 * 用法：deno run -A tools/sync-comments.ts
 * 环境变量：COMMENTS_URL、GITHUB_TOKEN、GITHUB_REPOSITORY、GITHUB_REF_NAME
 */

const API = Deno.env.get("COMMENTS_URL") ?? "https://macroying.cn/api/comment.php";
const TARGET = "data/comments.json";

type Comment = {
  content: string;
  name: string;
  is_displayed?: boolean;
  date?: string;
  /* Replies carry the index of the message they answer (v0.3.4). */
  parent?: number;
};

async function readLocalText(): Promise<string | null> {
  try {
    return await Deno.readTextFile(TARGET);
  } catch {
    return null;
  }
}

function countOf(text: string | null): number {
  if (!text) return 0;
  try {
    const data = JSON.parse(text);
    return Array.isArray(data?.comments) ? data.comments.length : 0;
  } catch {
    return 0;
  }
}

const localText = await readLocalText();
const localCount = countOf(localText);

function toBase64(bytes: Uint8Array): string {
  const table = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const b1 = i + 1 < bytes.length ? bytes[i + 1]! : NaN;
    const b2 = i + 2 < bytes.length ? bytes[i + 2]! : NaN;
    const n = (b0 << 16) | ((Number.isNaN(b1) ? 0 : b1) << 8) | (Number.isNaN(b2) ? 0 : b2);
    out += table[(n >> 18) & 63];
    out += table[(n >> 12) & 63];
    out += Number.isNaN(b1) ? "=" : table[(n >> 6) & 63];
    out += Number.isNaN(b2) ? "=" : table[n & 63];
  }
  return out;
}

async function commitBack(text: string): Promise<void> {
  const token = Deno.env.get("GITHUB_TOKEN");
  const repo = Deno.env.get("GITHUB_REPOSITORY");
  const branch = Deno.env.get("GITHUB_REF_NAME") ?? "main";
  if (!token || !repo) {
    console.log("未提供 GITHUB_TOKEN / GITHUB_REPOSITORY，跳过回写仓库");
    return;
  }
  const url = `https://api.github.com/repos/${repo}/contents/${TARGET}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "macroying-cn-deploy",
  };

  let sha: string | undefined;
  const current = await fetch(`${url}?ref=${encodeURIComponent(branch)}`, { headers });
  if (current.ok) {
    const info = await current.json();
    sha = info?.sha;
  }

  const body = {
    message: "chore: 同步线上留言数据",
    content: toBase64(new TextEncoder().encode(text)),
    branch,
    ...(sha ? { sha } : {}),
  };
  const res = await fetch(url, {
    method: "PUT",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  console.log("留言数据已回写仓库");
}

try {
  const url = `${API}?t=${Date.now()}`;
  const res = await fetch(url, {
    headers: { "Cache-Control": "no-cache", Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  const payload = await res.json();
  const comments = payload?.comments;
  if (!Array.isArray(comments)) throw new Error("响应里没有 comments 数组");
  if (comments.length === 0 && localCount > 0) {
    throw new Error(`线上返回 0 条、仓库里有 ${localCount} 条，疑似接口异常，保留仓库版本`);
  }

  for (const item of comments as Comment[]) {
    if (typeof item?.content !== "string" || typeof item?.name !== "string") {
      throw new Error("留言字段不完整");
    }
  }

  const text = JSON.stringify({ comments }, null, 4) + "\n";
  await Deno.writeTextFile(TARGET, text);
  console.log(`线上留言已同步：${comments.length} 条（仓库原有 ${localCount} 条）`);

  if (text === localText) {
    console.log("仓库里的留言数据已是最新，无需回写");
  } else {
    try {
      await commitBack(text);
    } catch (error) {
      console.warn(`留言数据回写仓库失败：${error instanceof Error ? error.message : error}`);
    }
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.warn(`留言同步失败，沿用仓库版本（${localCount} 条）：${message}`);
}
