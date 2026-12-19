<?php
/*
  祝福云函数（热铁盒 PHP 云函数）

  GET  api/blessing.php  → { blessings: [ ... ] }
  POST api/blessing.php  → { ok, blessing, total }

  请求体（POST）：JSON 或表单，字段
    gift     礼物标识，必填，只能是下面白名单之一
    name     祝福者名称，必填，最多 24 字
    content  祝福内容，必填，最多 300 字

  数据保存在 data/blessing.json，结构与前端 data/blessing.json 完全一致：
    { "blessings": [ { gift, name, content, date } ] }

  接口字段与返回结构已对齐 assets/js/pages/festival.js。
*/

const MAX_NAME = 24;
const MAX_CONTENT = 300;
const DATA_FILE = 'data/blessing.json';
const GIFT_IDS = array(
    'switch',
    'deepseek',
    'redpacket',
    'hat',
    'book',
    'apple',
    'coffee',
    'chocolate',
    'snowflake',
);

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

function rth_read_blessings()
{
    if (!is_file(DATA_FILE)) {
        return array();
    }
    $raw = @file_get_contents(DATA_FILE);
    if ($raw === false || trim($raw) === '') {
        return array();
    }
    $data = json_decode($raw, true);
    if (!is_array($data) || !isset($data['blessings']) || !is_array($data['blessings'])) {
        return array();
    }
    return array_values($data['blessings']);
}

function rth_write_blessings(array $blessings)
{
    $json = json_encode(
        array('blessings' => $blessings),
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
    rth_respond(array('blessings' => rth_read_blessings()));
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

    $gift = isset($input['gift']) ? trim((string) $input['gift']) : '';
    $name = isset($input['name']) ? trim((string) $input['name']) : '';
    $content = isset($input['content']) ? trim((string) $input['content']) : '';

    if ($gift === '' || !in_array($gift, GIFT_IDS, true)) {
        rth_respond(array('ok' => false, 'error' => '请选择一件礼物。'), 400);
    }
    if ($name === '') {
        rth_respond(array('ok' => false, 'error' => '请填写祝福者名称。'), 400);
    }
    if (rth_text_len($name) > MAX_NAME) {
        rth_respond(array('ok' => false, 'error' => '祝福者名称不能超过 24 字。'), 400);
    }
    if ($content === '') {
        rth_respond(array('ok' => false, 'error' => '请填写祝福内容。'), 400);
    }
    if (rth_text_len($content) > MAX_CONTENT) {
        rth_respond(array('ok' => false, 'error' => '祝福内容不能超过 300 字。'), 400);
    }

    $blessings = rth_read_blessings();

    $blessing = array(
        'gift' => $gift,
        'name' => $name,
        'content' => $content,
        'date' => date('Y-m-d'),
    );

    $blessings[] = $blessing;

    if (!rth_write_blessings($blessings)) {
        rth_respond(array('ok' => false, 'error' => '祝福写入失败'), 500);
    }

    rth_respond(array('ok' => true, 'blessing' => $blessing, 'total' => count($blessings)));
}

header('Allow: GET, POST');
rth_respond(array('ok' => false, 'error' => '仅支持 GET / POST 请求'), 405);
