/**
 * 部署前同步线上留言
 *
 * 自动部署会把仓库里的 data/comments.json 覆盖上线，留言云函数写进服务器
 * 的新留言就会被冲掉。这个脚本在部署前拉一次线上接口，把最新留言写回
 * data/comments.json，让上传内容与线上保持一致。
 *
 * 抓取或校验失败时不阻断部署：保留仓库里的版本，只打印警告。
 *
 * 用法：deno run -A tools/sync-comments.ts
 * 环境变量：COMMENTS_URL（默认 https://macroying.cn/api/comment.php）
 */

const API = Deno.env.get("COMMENTS_URL") ?? "https://macroying.cn/api/comment.php";
const TARGET = "data/comments.json";

type Comment = {
  content: string;
  name: string;
  is_displayed?: boolean;
  date?: string;
};

async function readLocalCount(): Promise<number> {
  try {
    const data = JSON.parse(await Deno.readTextFile(TARGET));
    return Array.isArray(data?.comments) ? data.comments.length : 0;
  } catch {
    return 0;
  }
}

const localCount = await readLocalCount();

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
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.warn(`留言同步失败，沿用仓库版本（${localCount} 条）：${message}`);
}
