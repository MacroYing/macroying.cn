<?php
/*
  留言云函数（热铁盒 PHP 云函数）

  GET  api/comment.php  → { comments: [ ... ] }
  POST api/comment.php  → { ok, comment, total }

  请求体（POST）：JSON 或表单，字段
    name         留言者名称，必填，最多 24 字
    content      留言内容（Markdown 原文），必填，最多 800 字
    is_displayed 是否展示在首页留言墙，默认 true
    parent       回复的留言序号（0 起，可为空）。回复默认沿用被回复留言的展示状态。

  数据保存在 data/comments.json，结构与前端 data/comments.json 完全一致：
    { "comments": [ { content, name, is_displayed, date, parent? } ] }
  其中 parent 只在回复时出现，值是它回复的那条留言在数组中的序号。

  说明：这是按站点 README 记录的行为重写的兼容实现（原始 PHP 源码未能归档），
  接口字段与返回结构已对齐 assets/js/home/wall.js。
*/

const MAX_NAME = 24;
const MAX_CONTENT = 800;
const DATA_FILE = 'data/comments.json';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function rth_respond(array $payload, int $status = 200)
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function rth_text_len($value)
{
    return function_exists('mb_strlen') ? mb_strlen($value, 'UTF-8') : strlen($value);
}

function rth_read_comments()
{
    if (!is_file(DATA_FILE)) {
        return array();
    }
    $raw = @file_get_contents(DATA_FILE);
    if ($raw === false || trim($raw) === '') {
        return array();
    }
    $data = json_decode($raw, true);
    if (!is_array($data) || !isset($data['comments']) || !is_array($data['comments'])) {
        return array();
    }
    return array_values($data['comments']);
}

function rth_write_comments(array $comments)
{
    $json = json_encode(
        array('comments' => $comments),
        JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT
    );
    if ($json === false) {
        return false;
    }
    if (!is_dir('data')) {
        @mkdir('data', 0755, true);
    }
    return @file_put_contents(DATA_FILE, $json . "\n", LOCK_EX) !== false;
}

$method = isset($_SERVER['REQUEST_METHOD']) ? strtoupper($_SERVER['REQUEST_METHOD']) : 'GET';

if ($method === 'GET') {
    rth_respond(array('comments' => rth_read_comments()));
}

if ($method === 'POST') {
    $input = $_POST;
    if (empty($input)) {
        $raw = file_get_contents('php://input');
        if (is_string($raw) && $raw !== '') {
            $decoded = json_decode($raw, true);
            if (is_array($decoded)) {
                $input = $decoded;
            }
        }
    }

    $name = isset($input['name']) ? trim((string) $input['name']) : '';
    $content = isset($input['content']) ? trim((string) $input['content']) : '';
    $parent = null;
    if (array_key_exists('parent', $input) && $input['parent'] !== null && $input['parent'] !== '') {
        if (!is_numeric($input['parent'])) {
            rth_respond(array('ok' => false, 'error' => '回复目标无效。'), 400);
        }
        $parent = (int) $input['parent'];
    }
    $displayed = array_key_exists('is_displayed', $input) ? $input['is_displayed'] : true;
    $displayed = !(
        $displayed === false ||
        $displayed === 0 ||
        $displayed === '0' ||
        $displayed === 'false'
    );

    if ($name === '') {
        rth_respond(array('ok' => false, 'error' => '请填写留言者名称。'), 400);
    }
    if (rth_text_len($name) > MAX_NAME) {
        rth_respond(array('ok' => false, 'error' => '留言者名称不能超过 24 字。'), 400);
    }
    if ($content === '') {
        rth_respond(array('ok' => false, 'error' => '请填写留言内容。'), 400);
    }
    if (rth_text_len($content) > MAX_CONTENT) {
        rth_respond(array('ok' => false, 'error' => '留言内容不能超过 800 字。'), 400);
    }

    $comments = rth_read_comments();

    if ($parent !== null) {
        if ($parent < 0 || $parent >= count($comments)) {
            rth_respond(array('ok' => false, 'error' => '要回复的留言不存在。'), 400);
        }
        /* 没显式指定时，回复跟随被回复留言的首页展示状态。 */
        if (!array_key_exists('is_displayed', $input)) {
            $target = $comments[$parent];
            $displayed = !(isset($target['is_displayed']) && $target['is_displayed'] === false);
        }
    }

    $comment = array(
        'content' => $content,
        'name' => $name,
        'is_displayed' => $displayed,
        'date' => date('Y-m-d'),
    );
    if ($parent !== null) {
        $comment['parent'] = $parent;
    }

    $comments[] = $comment;

    if (!rth_write_comments($comments)) {
        rth_respond(array('ok' => false, 'error' => '留言写入失败'), 500);
    }

    rth_respond(array('ok' => true, 'comment' => $comment, 'total' => count($comments)));
}

header('Allow: GET, POST');
rth_respond(array('ok' => false, 'error' => '仅支持 GET / POST 请求'), 405);
