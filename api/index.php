<?php
declare(strict_types=1);

/**
 * Path of Strings — API front controller.
 * Routes are passed as ?r=/route (PATH_INFO also works).
 */

require __DIR__ . '/lib.php';

$cfg = pos_config();

/* ---------------- CORS ---------------- */
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$allowed = array_map('strval', (array)($cfg['allowed_origins'] ?? []));
if ($origin !== '' && in_array($origin, $allowed, true)) {
    header('Access-Control-Allow-Origin: ' . $origin);
    header('Vary: Origin');
    header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Admin-Key');
    header('Access-Control-Max-Age: 86400');
}
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    http_response_code(204);
    exit;
}

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$route = $_SERVER['PATH_INFO'] ?? ($_GET['r'] ?? '/');
$route = '/' . trim((string)$route, '/');
$route = preg_replace('#/+#', '/', $route) ?? $route;

function pos_user_public(array $u): array
{
    return [
        'id' => (int)$u['id'],
        'email' => (string)$u['email'],
        'name' => (string)$u['name'],
        'emailVerified' => (bool)$u['email_verified'],
        'createdAt' => (int)$u['created_at'],
    ];
}

function pos_lower(string $s): string
{
    return function_exists('mb_strtolower') ? mb_strtolower($s, 'UTF-8') : strtolower($s);
}

function pos_data_for_client(array $data): array
{
    if (empty($data['songs'])) {
        $data['songs'] = new stdClass();
    }
    if (empty($data['lyrics'])) {
        $data['lyrics'] = new stdClass();
    }
    if (empty($data['favorites'])) {
        $data['favorites'] = ['ids' => [], 'updatedAt' => 0];
    }
    if (empty($data['settings'])) {
        $data['settings'] = ['updatedAt' => 0];
    }
    // Normalized in PHP as [] when empty; always expose JSON objects/arrays with the right shape.
    $data['favorites']['ids'] = array_values((array)($data['favorites']['ids'] ?? []));
    foreach ($data['songs'] as $id => $sp) {
        if (isset($sp['checks']) && is_array($sp['checks']) && !$sp['checks']) {
            $data['songs'][$id]['checks'] = new stdClass();
        }
    }
    return $data;
}

function pos_practice_totals(PDO $db, int $userId): array
{
    $st = $db->prepare('SELECT date, SUM(seconds) AS sec FROM practice_sessions WHERE user_id = ? GROUP BY date ORDER BY date');
    $st->execute([$userId]);
    $out = [];
    foreach ($st->fetchAll() as $r) {
        $out[(string)$r['date']] = (int)$r['sec'];
    }
    return $out;
}

function pos_find_user_by_email(PDO $db, string $emailNorm): ?array
{
    $st = $db->prepare('SELECT * FROM users WHERE email_norm = ?');
    $st->execute([$emailNorm]);
    $row = $st->fetch();
    return $row ?: null;
}

function pos_send_code_mail(array $user, string $kind, string $code): array
{
    [$subject, $text, $html] = pos_mail_texts($kind, $code);
    return pos_send_mail((string)$user['email'], $subject, $text, $html);
}

try {
    switch (true) {

        /* ============================ HEALTH ============================ */
        case $route === '/health':
            $db = pos_db();
            $db->query('SELECT 1');
            pos_json([
                'ok' => true,
                'service' => 'path-of-strings-api',
                'php' => PHP_VERSION,
                'time' => time(),
                'db' => true,
                'mail' => pos_mail_configured(),
            ]);

            /* ============================ AUTH ============================ */
        case $route === '/auth/register' && $method === 'POST':
            pos_rate_limit('register:' . pos_client_ip(), 20, 3600);
            $body = pos_body_json();
            $email = trim((string)($body['email'] ?? ''));
            $password = (string)($body['password'] ?? '');
            $name = (string)($body['name'] ?? '');
            if (!pos_valid_email($email)) {
                pos_fail(422, 'invalid_email', 'Похоже, в адресе почты опечатка');
            }
            if (strlen($password) < 8) {
                pos_fail(422, 'weak_password', 'Пароль должен быть не короче 8 символов');
            }
            if (strlen($password) > 200) {
                pos_fail(422, 'weak_password', 'Слишком длинный пароль');
            }
            $db = pos_db();
            $emailNorm = pos_lower($email);
            if (pos_find_user_by_email($db, $emailNorm)) {
                pos_fail(409, 'email_taken', 'Эта почта уже зарегистрирована — попробуйте войти');
            }
            $now = time();
            $hash = password_hash($password, PASSWORD_DEFAULT);
            $cleanName = pos_clean_name($name, (string)strstr($email, '@', true));
            try {
                $db->prepare('INSERT INTO users (email, email_norm, password_hash, name, email_verified, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)')
                    ->execute([$email, $emailNorm, $hash, $cleanName, $now, $now]);
            } catch (PDOException $e) {
                if (str_contains($e->getMessage(), 'UNIQUE')) {
                    pos_fail(409, 'email_taken', 'Эта почта уже зарегистрирована — попробуйте войти');
                }
                throw $e;
            }
            $userId = (int)$db->lastInsertId();
            $token = pos_create_session($userId);
            $mailSent = false;
            if (pos_mail_configured()) {
                $code = pos_issue_code($userId, 'verify');
                $mailRes = pos_send_code_mail(['email' => $email], 'verify', $code);
                $mailSent = $mailRes['ok'];
            }
            pos_json([
                'token' => $token,
                'user' => ['id' => $userId, 'email' => $email, 'name' => $cleanName, 'emailVerified' => false, 'createdAt' => $now],
                'mailSent' => $mailSent,
                'mailConfigured' => pos_mail_configured(),
            ], 201);

        case $route === '/auth/login' && $method === 'POST':
            pos_rate_limit('login-ip:' . pos_client_ip(), 80, 900);
            $body = pos_body_json();
            $email = trim((string)($body['email'] ?? ''));
            $password = (string)($body['password'] ?? '');
            $emailNorm = pos_lower($email);
            pos_rate_limit('login-em:' . sha1($emailNorm), 12, 900);
            $db = pos_db();
            $row = pos_find_user_by_email($db, $emailNorm);
            if (!$row || !password_verify($password, (string)$row['password_hash'])) {
                pos_fail(401, 'invalid_credentials', 'Неверная почта или пароль');
            }
            if (password_needs_rehash((string)$row['password_hash'], PASSWORD_DEFAULT)) {
                $db->prepare('UPDATE users SET password_hash = ? WHERE id = ?')
                    ->execute([password_hash($password, PASSWORD_DEFAULT), (int)$row['id']]);
            }
            $token = pos_create_session((int)$row['id']);
            pos_json(['token' => $token, 'user' => pos_user_public($row)]);

        case $route === '/auth/me' && $method === 'GET':
            $user = pos_auth_user(true);
            pos_json(['user' => $user]);

        case $route === '/auth/logout' && $method === 'POST':
            $token = pos_bearer_token();
            if ($token !== null) {
                pos_db()->prepare('DELETE FROM sessions WHERE token_hash = ?')->execute([hash('sha256', $token)]);
            }
            pos_json(['ok' => true]);

        case $route === '/auth/profile' && $method === 'POST':
            $user = pos_auth_user(true);
            $body = pos_body_json();
            $name = pos_clean_name((string)($body['name'] ?? ''), 'Гитарист');
            pos_db()->prepare('UPDATE users SET name = ?, updated_at = ? WHERE id = ?')
                ->execute([$name, time(), $user['id']]);
            $user['name'] = $name;
            pos_json(['user' => $user]);

        case $route === '/auth/verify/send' && $method === 'POST':
            $user = pos_auth_user(true);
            if ($user['emailVerified']) {
                pos_json(['ok' => true, 'alreadyVerified' => true, 'mailSent' => false]);
            }
            if (!pos_mail_configured()) {
                pos_fail(503, 'mail_not_configured', 'Отправка писем пока не настроена на сервере');
            }
            pos_rate_limit('verify-send:' . $user['id'], 5, 900);
            $code = pos_issue_code((int)$user['id'], 'verify');
            $res = pos_send_code_mail(['email' => $user['email']], 'verify', $code);
            if (!$res['ok']) {
                pos_fail(502, 'mail_failed', 'Не удалось отправить письмо. Попробуйте позже.');
            }
            pos_json(['ok' => true, 'mailSent' => true]);

        case $route === '/auth/verify/confirm' && $method === 'POST':
            $user = pos_auth_user(true);
            pos_rate_limit('verify-confirm:' . $user['id'], 15, 900);
            $body = pos_body_json();
            $code = trim((string)($body['code'] ?? ''));
            if (!pos_check_code((int)$user['id'], 'verify', $code)) {
                pos_fail(400, 'invalid_code', 'Неверный или просроченный код');
            }
            pos_db()->prepare('UPDATE users SET email_verified = 1, updated_at = ? WHERE id = ?')->execute([time(), $user['id']]);
            $user['emailVerified'] = true;
            pos_json(['ok' => true, 'user' => $user]);

        case $route === '/auth/password/forgot' && $method === 'POST':
            pos_rate_limit('forgot-ip:' . pos_client_ip(), 15, 900);
            $body = pos_body_json();
            $email = trim((string)($body['email'] ?? ''));
            if (!pos_valid_email($email)) {
                pos_fail(422, 'invalid_email', 'Похоже, в адресе почты опечатка');
            }
            if (!pos_mail_configured()) {
                pos_fail(503, 'mail_not_configured', 'Отправка писем пока не настроена на сервере');
            }
            $db = pos_db();
            $row = pos_find_user_by_email($db, pos_lower($email));
            if ($row) {
                $rlKey = 'forgot-u:' . $row['id'];
                pos_rate_limit($rlKey, 5, 900);
                $code = pos_issue_code((int)$row['id'], 'reset');
                pos_send_code_mail(['email' => (string)$row['email']], 'reset', $code);
            }
            // Always the same answer to avoid email enumeration.
            pos_json(['ok' => true]);

        case $route === '/auth/password/reset' && $method === 'POST':
            pos_rate_limit('reset-ip:' . pos_client_ip(), 20, 900);
            $body = pos_body_json();
            $email = trim((string)($body['email'] ?? ''));
            $code = trim((string)($body['code'] ?? ''));
            $password = (string)($body['password'] ?? '');
            if (!pos_valid_email($email)) {
                pos_fail(400, 'invalid_code', 'Неверный или просроченный код');
            }
            if (strlen($password) < 8 || strlen($password) > 200) {
                pos_fail(422, 'weak_password', 'Пароль должен быть не короче 8 символов');
            }
            $db = pos_db();
            $row = pos_find_user_by_email($db, pos_lower($email));
            if (!$row) {
                pos_fail(400, 'invalid_code', 'Неверный или просроченный код');
            }
            pos_rate_limit('reset-u:' . $row['id'], 12, 900);
            if (!pos_check_code((int)$row['id'], 'reset', $code)) {
                pos_fail(400, 'invalid_code', 'Неверный или просроченный код');
            }
            $db->prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
                ->execute([password_hash($password, PASSWORD_DEFAULT), time(), (int)$row['id']]);
            $db->prepare('DELETE FROM sessions WHERE user_id = ?')->execute([(int)$row['id']]);
            pos_json(['ok' => true]);

            /* ============================ SYNC ============================ */
        case $route === '/sync' && $method === 'GET':
            $user = pos_auth_user(true);
            $db = pos_db();
            $st = $db->prepare('SELECT data_json FROM user_data WHERE user_id = ?');
            $st->execute([$user['id']]);
            $row = $st->fetch();
            $data = $row ? json_decode((string)$row['data_json'], true) : null;
            $data = pos_normalize_data(is_array($data) ? $data : []);
            pos_json([
                'data' => pos_data_for_client($data),
                'practice' => (object)pos_practice_totals($db, (int)$user['id']),
                'serverTime' => time(),
            ]);

        case $route === '/sync' && $method === 'POST':
            $user = pos_auth_user(true);
            $body = pos_body_json();
            $incoming = pos_normalize_data($body['data'] ?? []);
            if (strlen(pos_utf8_json($incoming)) > POS_SYNC_JSON_LIMIT) {
                pos_fail(413, 'too_large', 'Слишком большой объём данных для синхронизации');
            }
            $sessions = is_array($body['sessions'] ?? null) ? $body['sessions'] : [];
            $db = pos_db();
            $accepted = 0;
            $userId = (int)$user['id'];
            $db->exec('BEGIN IMMEDIATE');
            try {
                $st = $db->prepare('SELECT data_json FROM user_data WHERE user_id = ?');
                $st->execute([$userId]);
                $row = $st->fetch();
                $remote = $row ? json_decode((string)$row['data_json'], true) : null;
                $remote = pos_normalize_data(is_array($remote) ? $remote : []);
                $merged = pos_merge_data($remote, $incoming);
                $mergedForClient = pos_data_for_client($merged);
                $db->prepare('INSERT INTO user_data (user_id, data_json, updated_at) VALUES (?, ?, ?)
                    ON CONFLICT(user_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at')
                    ->execute([$userId, pos_utf8_json($mergedForClient), time()]);
                $ins = $db->prepare('INSERT OR IGNORE INTO practice_sessions (user_id, client_id, date, seconds, created_at) VALUES (?, ?, ?, ?, ?)');
                $count = 0;
                foreach ($sessions as $s) {
                    if ($count++ >= 500) {
                        break;
                    }
                    if (!is_array($s)) {
                        continue;
                    }
                    $cid = (string)($s['id'] ?? '');
                    $date = (string)($s['date'] ?? '');
                    $sec = (int)($s['seconds'] ?? 0);
                    if (!preg_match('/^[A-Za-z0-9_-]{8,64}$/', $cid) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) || $sec < 5 || $sec > 36000) {
                        continue;
                    }
                    $ins->execute([$userId, $cid, $date, $sec, time()]);
                    $accepted += $ins->rowCount();
                }
                $db->exec('COMMIT');
            } catch (Throwable $e) {
                if ($db->inTransaction()) {
                    $db->exec('ROLLBACK');
                }
                throw $e;
            }
            pos_json([
                'data' => $mergedForClient,
                'practice' => (object)pos_practice_totals($db, $userId),
                'acceptedSessions' => $accepted,
                'serverTime' => time(),
            ]);

            /* ============================ CONTENT ============================ */
        case $route === '/content/songs' && $method === 'GET':
            $db = pos_db();
            $rows = $db->query('SELECT id, data_json FROM songs ORDER BY sort ASC, id ASC')->fetchAll();
            $songs = [];
            foreach ($rows as $r) {
                $full = json_decode((string)$r['data_json'], true);
                if (!is_array($full)) {
                    continue;
                }
                $songs[] = [
                    'id' => (string)$full['id'],
                    'title' => (string)$full['title'],
                    'artist' => (string)$full['artist'],
                    'tier' => (int)($full['tier'] ?? 1),
                    'difficulty' => (int)($full['difficulty'] ?? 1),
                    'difficultyLabel' => (string)($full['difficultyLabel'] ?? ''),
                    'bpm' => (int)($full['bpm'] ?? 80),
                    'key' => (string)($full['key'] ?? ''),
                    'capo' => (int)($full['capo'] ?? 0),
                    'durationSec' => (int)($full['durationSec'] ?? 0),
                    'skills' => array_values((array)($full['skills'] ?? [])),
                    'description' => (string)($full['description'] ?? ''),
                    'sort' => (int)($full['sort'] ?? 0),
                    'chordsUsed' => array_values((array)($full['chordsUsed'] ?? [])),
                ];
            }
            header('Cache-Control: public, max-age=30');
            pos_json(['songs' => $songs, 'serverTime' => time()]);

        case $route === '/content/song' && $method === 'GET':
            $id = (string)($_GET['id'] ?? '');
            if (!preg_match('/^[a-z0-9-]{2,64}$/', $id)) {
                pos_fail(400, 'bad_id', 'Некорректный идентификатор песни');
            }
            $st = pos_db()->prepare('SELECT data_json FROM songs WHERE id = ?');
            $st->execute([$id]);
            $row = $st->fetch();
            if (!$row) {
                pos_fail(404, 'not_found', 'Песня не найдена');
            }
            $full = json_decode((string)$row['data_json'], true);
            header('Cache-Control: public, max-age=30');
            pos_json(['song' => $full, 'serverTime' => time()]);

            /* ============================ ADMIN ============================ */
        case str_starts_with($route, '/admin/'):
            $key = (string)($_SERVER['HTTP_X_ADMIN_KEY'] ?? '');
            $expected = (string)($cfg['admin_key'] ?? '');
            if ($expected === '' || !hash_equals($expected, $key)) {
                pos_fail(403, 'forbidden', 'Admin key required');
            }
            $db = pos_db();

            if ($route === '/admin/content' && $method === 'POST') {
                $body = pos_body_json(6 * 1024 * 1024);
                $songs = isset($body['songs']) && is_array($body['songs']) ? $body['songs'] : (isset($body['song']) ? [$body['song']] : []);
                if (!$songs) {
                    pos_fail(400, 'no_songs', 'No songs in payload');
                }
                $upsert = $db->prepare('INSERT INTO songs (id, data_json, updated_at, sort) VALUES (?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at, sort = excluded.sort');
                $ids = [];
                $now = time();
                foreach ($songs as $song) {
                    if (!is_array($song)) {
                        pos_fail(422, 'bad_song', 'Song must be an object');
                    }
                    $id = (string)($song['id'] ?? '');
                    if (!preg_match('/^[a-z0-9-]{2,64}$/', $id)) {
                        pos_fail(422, 'bad_song_id', 'Bad song id: ' . $id);
                    }
                    foreach (['title', 'artist', 'bpm', 'sections'] as $req) {
                        if (!isset($song[$req])) {
                            pos_fail(422, 'bad_song', "Song {$id} misses {$req}");
                        }
                    }
                    if (!is_array($song['sections']) || count($song['sections']) === 0) {
                        pos_fail(422, 'bad_song', "Song {$id} has no sections");
                    }
                    $upsert->execute([$id, pos_utf8_json($song), $now, (int)($song['sort'] ?? 0)]);
                    $ids[] = $id;
                }
                pos_json(['ok' => true, 'saved' => $ids, 'count' => count($ids)]);

            } elseif ($route === '/admin/delete' && $method === 'POST') {
                $body = pos_body_json();
                $id = (string)($body['id'] ?? '');
                $st = $db->prepare('DELETE FROM songs WHERE id = ?');
                $st->execute([$id]);
                pos_json(['ok' => true, 'deleted' => $st->rowCount()]);

            } elseif ($route === '/admin/list' && $method === 'GET') {
                $rows = $db->query('SELECT id, sort, updated_at, length(data_json) AS bytes FROM songs ORDER BY sort, id')->fetchAll();
                pos_json(['songs' => $rows]);
            }
            pos_fail(404, 'not_found', 'Unknown admin route');

        default:
            pos_fail(404, 'not_found', 'Unknown route: ' . $route);
    }
} catch (Throwable $e) {
    error_log('[pos] unhandled: ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    if (!headers_sent()) {
        pos_json(['error' => ['code' => 'server_error', 'message' => 'Внутренняя ошибка сервера']], 500);
    }
    echo json_encode(['error' => ['code' => 'server_error', 'message' => 'Внутренняя ошибка сервера']]);
}
