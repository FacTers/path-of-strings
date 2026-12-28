<?php
declare(strict_types=1);

/**
 * Path of Strings — shared backend helpers (SQLite, auth, sync merge, SMTP).
 * No external dependencies; PHP 8.1+ with pdo_sqlite and openssl.
 */

const POS_SESSION_TTL = 180 * 86400;      // 180 days
const POS_CODE_TTL = 15 * 60;             // 15 minutes
const POS_MAX_BODY = 2 * 1024 * 1024;     // 2 MB
const POS_SYNC_JSON_LIMIT = 600 * 1024;   // 600 KB of user data

function pos_config(): array
{
    static $cfg = null;
    if ($cfg === null) {
        $path = getenv('POS_CONFIG') ?: dirname(__DIR__, 2) . '/strings-config.php';
        if (!is_file($path)) {
            pos_plain_error(500, 'config_missing', 'Server config not found');
        }
        $loaded = require $path;
        if (!is_array($loaded)) {
            pos_plain_error(500, 'config_broken', 'Server config is invalid');
        }
        $cfg = $loaded + [
            'db_path' => dirname(__DIR__, 2) . '/strings-data/pos.sqlite',
            'admin_key' => '',
            'allowed_origins' => [],
            'smtp' => ['enabled' => false],
            'app_url' => '',
        ];
    }
    return $cfg;
}

function pos_plain_error(int $status, string $code, string $message): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['error' => ['code' => $code, 'message' => $message]], JSON_UNESCAPED_UNICODE);
    exit;
}

function pos_json(mixed $data, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function pos_fail(int $status, string $code, string $message): never
{
    pos_json(['error' => ['code' => $code, 'message' => $message]], $status);
}

function pos_db(): PDO
{
    static $db = null;
    if ($db instanceof PDO) {
        return $db;
    }
    $cfg = pos_config();
    $path = (string)$cfg['db_path'];
    $dir = dirname($path);
    if (!is_dir($dir) && !@mkdir($dir, 0775, true) && !is_dir($dir)) {
        pos_plain_error(500, 'db_dir', 'Cannot create data directory');
    }
    try {
        $db = new PDO('sqlite:' . $path, null, null, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
        $db->exec('PRAGMA journal_mode = WAL');
        $db->exec('PRAGMA busy_timeout = 5000');
        $db->exec('PRAGMA foreign_keys = ON');
    } catch (Throwable $e) {
        error_log('[pos] db connect failed: ' . $e->getMessage());
        pos_plain_error(500, 'db_error', 'Database unavailable');
    }
    pos_migrate($db);
    return $db;
}

function pos_migrate(PDO $db): void
{
    $db->exec('CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL,
        email_norm TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        name TEXT NOT NULL DEFAULT \'\',
        email_verified INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
    )');
    $db->exec('CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL
    )');
    $db->exec('CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)');
    $db->exec('CREATE TABLE IF NOT EXISTS email_codes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        kind TEXT NOT NULL,
        code_hash TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        used INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
    )');
    $db->exec('CREATE INDEX IF NOT EXISTS idx_codes_user ON email_codes(user_id, kind)');
    $db->exec('CREATE TABLE IF NOT EXISTS user_data (
        user_id INTEGER PRIMARY KEY,
        data_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
    )');
    $db->exec('CREATE TABLE IF NOT EXISTS practice_sessions (
        user_id INTEGER NOT NULL,
        client_id TEXT NOT NULL,
        date TEXT NOT NULL,
        seconds INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, client_id)
    )');
    $db->exec('CREATE TABLE IF NOT EXISTS songs (
        id TEXT PRIMARY KEY,
        data_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        sort INTEGER NOT NULL DEFAULT 0
    )');
    $db->exec('CREATE TABLE IF NOT EXISTS rate_limits (
        bucket TEXT PRIMARY KEY,
        count INTEGER NOT NULL,
        reset_at INTEGER NOT NULL
    )');
}

/* ------------------------------------------------------------------ */
/* Request helpers                                                     */
/* ------------------------------------------------------------------ */

function pos_body_json(int $limit = POS_MAX_BODY): array
{
    $raw = file_get_contents('php://input', false, null, 0, $limit + 1);
    if ($raw === false) {
        pos_fail(400, 'bad_body', 'Cannot read request body');
    }
    if (strlen($raw) > $limit) {
        pos_fail(413, 'too_large', 'Request body is too large');
    }
    if (trim($raw) === '') {
        return [];
    }
    try {
        $data = json_decode($raw, true, 64, JSON_THROW_ON_ERROR);
    } catch (JsonException) {
        pos_fail(400, 'bad_json', 'Invalid JSON body');
    }
    if (!is_array($data)) {
        pos_fail(400, 'bad_json', 'JSON body must be an object');
    }
    return $data;
}

function pos_client_ip(): string
{
    $ip = $_SERVER['HTTP_CF_CONNECTING_IP'] ?? $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';
    return substr((string)$ip, 0, 64);
}

function pos_rate_limit(string $bucket, int $limit, int $windowSec): void
{
    $db = pos_db();
    $now = time();
    $key = substr($bucket, 0, 180);
    try {
        $db->beginTransaction();
        $st = $db->prepare('SELECT count, reset_at FROM rate_limits WHERE bucket = ?');
        $st->execute([$key]);
        $row = $st->fetch();
        if (!$row || (int)$row['reset_at'] <= $now) {
            $db->prepare('INSERT INTO rate_limits (bucket, count, reset_at) VALUES (?, 1, ?)
                ON CONFLICT(bucket) DO UPDATE SET count = 1, reset_at = excluded.reset_at')
                ->execute([$key, $now + $windowSec]);
            $db->commit();
            return;
        }
        $count = (int)$row['count'] + 1;
        $db->prepare('UPDATE rate_limits SET count = ? WHERE bucket = ?')->execute([$count, $key]);
        $db->commit();
    } catch (Throwable $e) {
        if ($db->inTransaction()) {
            $db->rollBack();
        }
        error_log('[pos] rate limit error: ' . $e->getMessage());
        return;
    }
    if ($count > $limit) {
        header('Retry-After: ' . max(1, (int)$row['reset_at'] - $now));
        pos_fail(429, 'rate_limited', 'Слишком много попыток. Попробуйте чуть позже.');
    }
}

function pos_bearer_token(): ?string
{
    $h = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
    if ($h === '' && function_exists('getallheaders')) {
        foreach (getallheaders() as $k => $v) {
            if (strtolower((string)$k) === 'authorization') {
                $h = (string)$v;
                break;
            }
        }
    }
    if (preg_match('/^Bearer\s+([A-Fa-f0-9]{64})$/', trim($h), $m)) {
        return strtolower($m[1]);
    }
    return null;
}

function pos_auth_user(bool $required = true): ?array
{
    $token = pos_bearer_token();
    $user = null;
    if ($token !== null) {
        $db = pos_db();
        $st = $db->prepare('SELECT u.id, u.email, u.name, u.email_verified, u.created_at, s.expires_at, s.token_hash
            FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?');
        $st->execute([hash('sha256', $token)]);
        $row = $st->fetch();
        if ($row && (int)$row['expires_at'] > time()) {
            $user = [
                'id' => (int)$row['id'],
                'email' => (string)$row['email'],
                'name' => (string)$row['name'],
                'emailVerified' => (bool)$row['email_verified'],
                'createdAt' => (int)$row['created_at'],
            ];
            // Touch last_seen_at at most once a minute.
            $db->prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ? AND last_seen_at < ?')
                ->execute([time(), $row['token_hash'], time() - 60]);
        }
    }
    if ($user === null && $required) {
        pos_fail(401, 'unauthorized', 'Нужно войти в аккаунт');
    }
    return $user;
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

function pos_valid_email(string $email): bool
{
    return strlen($email) <= 190 && filter_var($email, FILTER_VALIDATE_EMAIL) !== false;
}

function pos_clean_name(?string $name, string $fallback): string
{
    $n = trim(preg_replace('/\s+/u', ' ', (string)$name) ?? '');
    if ($n === '') {
        $n = $fallback;
    }
    if (function_exists('mb_substr')) {
        $n = mb_substr($n, 0, 40);
    } else {
        $n = substr($n, 0, 40);
    }
    return $n;
}

/* ------------------------------------------------------------------ */
/* Sessions & email codes                                              */
/* ------------------------------------------------------------------ */

function pos_create_session(int $userId): string
{
    $db = pos_db();
    $token = bin2hex(random_bytes(32));
    $now = time();
    $db->prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?)')
        ->execute([hash('sha256', $token), $userId, $now, $now + POS_SESSION_TTL, $now]);
    // Housekeeping: drop expired sessions now and then.
    if (random_int(1, 20) === 1) {
        $db->prepare('DELETE FROM sessions WHERE expires_at < ?')->execute([$now]);
        $db->prepare('DELETE FROM email_codes WHERE expires_at < ?')->execute([$now - 3600]);
    }
    return $token;
}

function pos_code_hash(int $userId, string $kind, string $code): string
{
    $cfg = pos_config();
    return hash('sha256', $userId . '|' . $kind . '|' . $code . '|' . (string)$cfg['admin_key']);
}

function pos_issue_code(int $userId, string $kind): string
{
    $db = pos_db();
    $code = (string)random_int(100000, 999999);
    $now = time();
    $db->prepare('UPDATE email_codes SET used = 1 WHERE user_id = ? AND kind = ? AND used = 0')
        ->execute([$userId, $kind]);
    $db->prepare('INSERT INTO email_codes (user_id, kind, code_hash, expires_at, used, created_at) VALUES (?, ?, ?, ?, 0, ?)')
        ->execute([$userId, $kind, pos_code_hash($userId, $kind, $code), $now + POS_CODE_TTL, $now]);
    return $code;
}

function pos_check_code(int $userId, string $kind, string $code): bool
{
    if (!preg_match('/^\d{6}$/', $code)) {
        return false;
    }
    $db = pos_db();
    $st = $db->prepare('SELECT id, code_hash, expires_at FROM email_codes
        WHERE user_id = ? AND kind = ? AND used = 0 ORDER BY id DESC LIMIT 1');
    $st->execute([$userId, $kind]);
    $row = $st->fetch();
    if (!$row || (int)$row['expires_at'] < time()) {
        return false;
    }
    if (!hash_equals((string)$row['code_hash'], pos_code_hash($userId, $kind, $code))) {
        return false;
    }
    $db->prepare('UPDATE email_codes SET used = 1 WHERE id = ?')->execute([(int)$row['id']]);
    return true;
}

/* ------------------------------------------------------------------ */
/* Mail (minimal SMTP client)                                          */
/* ------------------------------------------------------------------ */

function pos_mail_configured(): bool
{
    $smtp = pos_config()['smtp'];
    return !empty($smtp['enabled']) && !empty($smtp['host']) && !empty($smtp['from']);
}

function pos_mime_header(string $value): string
{
    return '=?UTF-8?B?' . base64_encode($value) . '?=';
}

/**
 * Sends a plain-text + HTML email through configured SMTP.
 * @return array{ok:bool,error?:string}
 */
function pos_send_mail(string $to, string $subject, string $text, string $html): array
{
    $smtp = pos_config()['smtp'];
    if (!pos_mail_configured()) {
        return ['ok' => false, 'error' => 'smtp_not_configured'];
    }
    $host = (string)$smtp['host'];
    $port = (int)($smtp['port'] ?? 465);
    $secure = strtolower((string)($smtp['secure'] ?? 'ssl')); // ssl | tls | none
    $user = (string)($smtp['user'] ?? '');
    $pass = (string)($smtp['pass'] ?? '');
    $from = (string)$smtp['from'];
    $fromName = (string)($smtp['from_name'] ?? 'Path of Strings');
    $timeout = 15;

    $transport = $secure === 'ssl' ? 'ssl://' : 'tcp://';
    $ctx = stream_context_create(['ssl' => [
        'verify_peer' => true,
        'verify_peer_name' => true,
        'peer_name' => $host,
        'SNI_enabled' => true,
    ]]);
    $errno = 0;
    $errstr = '';
    $fp = @stream_socket_client($transport . $host . ':' . $port, $errno, $errstr, $timeout, STREAM_CLIENT_CONNECT, $ctx);
    if ($fp === false) {
        return ['ok' => false, 'error' => 'connect: ' . $errstr . ' (' . $errno . ')'];
    }
    stream_set_timeout($fp, $timeout);
    $log = [];

    $read = static function () use ($fp, &$log): string {
        $data = '';
        while (($line = fgets($fp, 600)) !== false) {
            $data .= $line;
            if (strlen($line) < 4 || $line[3] !== '-') {
                break;
            }
        }
        $log[] = '< ' . rtrim($data);
        return $data;
    };
    $cmd = static function (string $line, array $expect, bool $secret = false) use ($fp, $read, &$log): string {
        if ($line !== '') {
            fwrite($fp, $line . "\r\n");
            $log[] = '> ' . ($secret ? '***' : substr($line, 0, 120));
        }
        $resp = $read();
        $code = (int)substr($resp, 0, 3);
        if (!in_array($code, $expect, true)) {
            throw new RuntimeException('unexpected SMTP reply: ' . trim(substr($resp, 0, 200)));
        }
        return $resp;
    };

    try {
        $cmd('', [220]);
        $ehloHost = 'pathofstrings.local';
        $resp = $cmd('EHLO ' . $ehloHost, [250]);
        if ($secure === 'tls') {
            $cmd('STARTTLS', [220]);
            $crypto = STREAM_CRYPTO_METHOD_TLS_CLIENT;
            if (defined('STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT')) {
                $crypto |= STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT;
            }
            if (@stream_socket_enable_crypto($fp, true, $crypto) !== true) {
                throw new RuntimeException('STARTTLS failed');
            }
            $resp = $cmd('EHLO ' . $ehloHost, [250]);
        }
        if ($user !== '') {
            $cmd('AUTH LOGIN', [334]);
            $cmd(base64_encode($user), [334], true);
            $cmd(base64_encode($pass), [235], true);
        }
        $cmd('MAIL FROM:<' . $from . '>', [250]);
        $cmd('RCPT TO:<' . $to . '>', [250, 251]);

        $domain = substr(strrchr($from, '@') ?: '@localhost', 1);
        $boundary = '=_pos_' . bin2hex(random_bytes(8));
        $headers = [
            'Date: ' . date('r'),
            'From: ' . pos_mime_header($fromName) . ' <' . $from . '>',
            'To: <' . $to . '>',
            'Subject: ' . pos_mime_header($subject),
            'Message-ID: <' . bin2hex(random_bytes(12)) . '@' . $domain . '>',
            'MIME-Version: 1.0',
            'Content-Type: multipart/alternative; boundary="' . $boundary . '"',
        ];
        $body = "--{$boundary}\r\n"
            . "Content-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"
            . chunk_split(base64_encode($text), 76, "\r\n")
            . "--{$boundary}\r\n"
            . "Content-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"
            . chunk_split(base64_encode($html), 76, "\r\n")
            . "--{$boundary}--\r\n";
        $message = implode("\r\n", $headers) . "\r\n\r\n" . $body;
        // dot-stuffing
        $message = preg_replace('/^\./m', '..', $message) ?? $message;

        $cmd('DATA', [354]);
        fwrite($fp, $message . "\r\n.\r\n");
        $log[] = '> [message ' . strlen($message) . ' bytes]';
        $resp = $read();
        if ((int)substr($resp, 0, 3) !== 250) {
            throw new RuntimeException('message rejected: ' . trim(substr($resp, 0, 200)));
        }
        try {
            $cmd('QUIT', [221]);
        } catch (Throwable) {
        }
        fclose($fp);
        return ['ok' => true];
    } catch (Throwable $e) {
        @fclose($fp);
        error_log('[pos] mail failed: ' . $e->getMessage() . ' | ' . implode(' ', $log));
        return ['ok' => false, 'error' => $e->getMessage()];
    }
}

function pos_mail_texts(string $kind, string $code): array
{
    $brand = 'Path of Strings';
    if ($kind === 'reset') {
        $subject = $brand . ' — сброс пароля';
        $text = "Код для сброса пароля: {$code}\n\nКод действует 15 минут. Если вы не запрашивали сброс — просто проигнорируйте это письмо.\n\n— {$brand}";
        $intro = 'Сброс пароля';
    } else {
        $subject = $brand . ' — подтверждение почты';
        $text = "Код для подтверждения почты: {$code}\n\nКод действует 15 минут.\n\n— {$brand}";
        $intro = 'Подтверждение почты';
    }
    $html = '<!doctype html><html lang="ru"><body style="margin:0;padding:24px;background:#0b0a09;color:#f4ede2;font-family:Arial,Helvetica,sans-serif">'
        . '<div style="max-width:480px;margin:0 auto;background:#17140f;border:1px solid #2a241c;border-radius:16px;padding:28px">'
        . '<div style="font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:#ffb347;font-weight:700">' . $brand . '</div>'
        . '<h1 style="margin:14px 0 10px;font-size:22px;color:#f4ede2">' . htmlspecialchars($intro, ENT_QUOTES) . '</h1>'
        . '<p style="margin:0 0 18px;color:#a39a8b;font-size:15px;line-height:1.5">Введите этот код в приложении. Он действует 15 минут.</p>'
        . '<div style="font-size:34px;font-weight:800;letter-spacing:.22em;color:#ffb347;background:#0f0d0a;border:1px solid #2a241c;border-radius:12px;padding:16px 8px;text-align:center">' . $code . '</div>'
        . '<p style="margin:18px 0 0;color:#6f675c;font-size:13px;line-height:1.5">Если вы не запрашивали код — просто проигнорируйте письмо.</p>'
        . '</div></body></html>';
    return [$subject, $text, $html];
}

/* ------------------------------------------------------------------ */
/* User data merge (LWW)                                               */
/* ------------------------------------------------------------------ */

function pos_default_data(): array
{
    return [
        'songs' => new stdClass(),
        'settings' => ['updatedAt' => 0],
        'favorites' => ['ids' => [], 'updatedAt' => 0],
        'lyrics' => new stdClass(),
    ];
}

function pos_normalize_data(mixed $data): array
{
    if (!is_array($data)) {
        $data = [];
    }
    $out = [
        'songs' => [],
        'settings' => ['updatedAt' => 0],
        'favorites' => ['ids' => [], 'updatedAt' => 0],
        'lyrics' => [],
    ];
    if (isset($data['songs']) && is_array($data['songs'])) {
        foreach ($data['songs'] as $sid => $sp) {
            if (!is_string($sid) || !preg_match('/^[a-z0-9_-]{1,64}$/i', $sid) || !is_array($sp)) {
                continue;
            }
            $sp['updatedAt'] = max(0, (int)($sp['updatedAt'] ?? 0));
            $sp['status'] = in_array($sp['status'] ?? '', ['want', 'learning', 'learned'], true) ? $sp['status'] : null;
            $checks = [];
            if (isset($sp['checks']) && is_array($sp['checks'])) {
                foreach ($sp['checks'] as $ck => $cv) {
                    if (is_string($ck) && $cv) {
                        $checks[substr($ck, 0, 80)] = true;
                    }
                }
            }
            $sp['checks'] = $checks ?: new stdClass();
            $sp['bestTempo'] = max(0, min(150, (int)($sp['bestTempo'] ?? 0)));
            $out['songs'][$sid] = $sp;
        }
    }
    if (isset($data['settings']) && is_array($data['settings']) && $data['settings']) {
        $s = $data['settings'];
        $s['updatedAt'] = max(0, (int)($s['updatedAt'] ?? 0));
        $out['settings'] = $s;
    }
    if (isset($data['favorites']) && is_array($data['favorites']) && $data['favorites']) {
        $f = $data['favorites'];
        $f['updatedAt'] = max(0, (int)($f['updatedAt'] ?? 0));
        $f['ids'] = array_values(array_filter(is_array($f['ids'] ?? null) ? $f['ids'] : [], 'is_string'));
        $out['favorites'] = $f;
    }
    if (isset($data['lyrics']) && is_array($data['lyrics'])) {
        foreach ($data['lyrics'] as $sid => $ly) {
            if (!is_string($sid) || !preg_match('/^[a-z0-9_-]{1,64}$/i', $sid) || !is_array($ly)) {
                continue;
            }
            $text = is_string($ly['text'] ?? null) ? $ly['text'] : '';
            if (function_exists('mb_substr')) {
                $text = mb_substr($text, 0, 8000, 'UTF-8');
            } else {
                $text = substr($text, 0, 8000);
            }
            $out['lyrics'][$sid] = ['text' => $text, 'updatedAt' => max(0, (int)($ly['updatedAt'] ?? 0))];
        }
    }
    return $out;
}

function pos_merge_data(array $remote, array $incoming): array
{
    $remote = pos_normalize_data($remote);
    $incoming = pos_normalize_data($incoming);
    $out = [
        'songs' => [],
        'settings' => $remote['settings'],
        'favorites' => $remote['favorites'],
        'lyrics' => [],
    ];
    foreach ($remote['songs'] as $id => $sp) {
        $out['songs'][$id] = $sp;
    }
    foreach ($incoming['songs'] as $id => $sp) {
        if (!isset($out['songs'][$id]) || (int)$sp['updatedAt'] > (int)$out['songs'][$id]['updatedAt']) {
            $out['songs'][$id] = $sp;
        }
    }
    if ((int)$incoming['settings']['updatedAt'] > (int)$remote['settings']['updatedAt']) {
        $out['settings'] = $incoming['settings'];
    }
    if ((int)$incoming['favorites']['updatedAt'] > (int)$remote['favorites']['updatedAt']) {
        $out['favorites'] = $incoming['favorites'];
    }
    foreach ($remote['lyrics'] as $id => $ly) {
        $out['lyrics'][$id] = $ly;
    }
    foreach ($incoming['lyrics'] as $id => $ly) {
        if (!isset($out['lyrics'][$id]) || (int)$ly['updatedAt'] > (int)$out['lyrics'][$id]['updatedAt']) {
            $out['lyrics'][$id] = $ly;
        }
    }
    return $out;
}

function pos_utf8_json(mixed $value): string
{
    $json = json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    if ($json === false) {
        pos_fail(500, 'encode_error', 'Cannot encode response');
    }
    return $json;
}
