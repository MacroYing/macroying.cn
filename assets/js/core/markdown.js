/* ==========================================================================
   core/markdown.js — a tiny, safe Markdown subset for visitor messages.

   Visitor comments come from a Feishu form and land in data/comments.json, so
   they are untrusted input. Everything is HTML-escaped before any markup is
   injected; only a deliberately small set of constructs is supported:

     **bold**   *italic* / _italic_   `inline code`
     [label](https://link)             line breaks
     - unordered list                 1. ordered list

   Block level: paragraphs and lists. Links are restricted to http(s) URLs, so
   javascript:/data: URLs can never be produced. No HTML passes through.
   ========================================================================== */

const ESCAPES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

const INLINE_CODE = /`([^`\n]+)`/g;
const SAFE_LINK = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;
const BOLD = /\*\*([^*\n]+)\*\*/g;
const ITALIC_STAR = /(^|[^*])\*([^*\n]+)\*/g;
const ITALIC_UNDERSCORE = /(^|[^\w])_([^_\n]+)_([^\w]|$)/g;
const TOKEN = /\u0000(\d+)\u0000/g;

function escapeHtml(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
}

/**
 * Renders one line of inline Markdown.
 *
 * Inline code is stashed before escaping so that stars/underscores inside a
 * code span stay literal; all other text is escaped, then the handful of
 * inline constructs are turned into tags, and the code stash is restored.
 */
function renderInline(raw) {
  const stash = [];
  const keep = (html) => {
    stash.push(html);
    return `\u0000${stash.length - 1}\u0000`;
  };

  let text = String(raw == null ? "" : raw);

  text = text.replace(INLINE_CODE, (_, code) => keep(`<code>${escapeHtml(code)}</code>`));
  text = escapeHtml(text);

  // Only http(s) links become anchors; the escaped URL is safe in href.
  text = text.replace(SAFE_LINK, (_, label, url) => `<a href="${url}" rel="noopener">${label}</a>`);

  text = text.replace(BOLD, "<strong>$1</strong>");
  text = text.replace(ITALIC_STAR, "$1<em>$2</em>");
  text = text.replace(ITALIC_UNDERSCORE, "$1<em>$2</em>$3");

  return text.replace(TOKEN, (_, index) => stash[Number(index)] || "");
}

/**
 * Renders a Markdown string to a safe HTML fragment.
 *
 * Supports paragraphs, line breaks, unordered and ordered lists plus the inline
 * constructs listed above. Returns "" for empty input.
 *
 * @param {string} source
 * @returns {string}
 */
export function renderMarkdown(source) {
  const text = String(source == null ? "" : source)
    .replace(/\r\n?/g, "\n")
    .trim();
  if (!text) return "";

  const html = [];
  let paragraph = [];
  let list = null;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    html.push(`<p>${paragraph.map(renderInline).join("<br>")}</p>`);
    paragraph = [];
  };

  const flushList = () => {
    if (!list) return;
    const items = list.items.map((item) => `<li>${renderInline(item)}</li>`).join("");
    html.push(`<${list.type}>${items}</${list.type}>`);
    list = null;
  };

  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();

    if (!line) {
      flushParagraph();
      flushList();
      continue;
    }

    const bullet = /^[-*+]\s+(.*)$/.exec(line);
    if (bullet) {
      flushParagraph();
      if (!list || list.type !== "ul") {
        flushList();
        list = { type: "ul", items: [] };
      }
      list.items.push(bullet[1]);
      continue;
    }

    const numbered = /^\d+[.)]\s+(.*)$/.exec(line);
    if (numbered) {
      flushParagraph();
      if (!list || list.type !== "ol") {
        flushList();
        list = { type: "ol", items: [] };
      }
      list.items.push(numbered[1]);
      continue;
    }

    flushList();
    paragraph.push(line);
  }

  flushParagraph();
  flushList();
  return html.join("");
}
