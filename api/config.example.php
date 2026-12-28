<?php
// Example server config. Place the real file OUTSIDE the web root, e.g. /home/container/strings-config.php
// (or set the POS_CONFIG environment variable to its path).
return [
    'db_path' => __DIR__ . '/strings-data/pos.sqlite', // outside www/
    'admin_key' => 'replace-with-a-long-random-hex-string',
    'allowed_origins' => [
        'https://facters.github.io',
        'http://localhost:5173',
        'http://127.0.0.1:5173',
        'http://localhost:4173',
        'http://127.0.0.1:4173',
    ],
    'smtp' => [
        'enabled' => false,
        'host' => 'smtp.yandex.ru',
        'port' => 465,
        'secure' => 'ssl', // ssl | tls | none
        'user' => 'noreply@example.com',
        'pass' => 'app-password',
        'from' => 'noreply@example.com',
        'from_name' => 'Path of Strings',
    ],
    'app_url' => 'https://facters.github.io/path-of-strings/',
];
