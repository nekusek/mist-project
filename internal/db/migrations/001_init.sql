CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'admin',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS images (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    slug TEXT NOT NULL UNIQUE,
    os_type TEXT NOT NULL DEFAULT 'windows',
    disk_layout TEXT NOT NULL DEFAULT 'gpt',
    resizable INTEGER NOT NULL DEFAULT 1,
    size_bytes INTEGER NOT NULL DEFAULT 0,
    compressed_bytes INTEGER NOT NULL DEFAULT 0,
    compression TEXT NOT NULL DEFAULT 'zstd',
    description TEXT NOT NULL DEFAULT '',
    manifest_json TEXT NOT NULL DEFAULT '{}',
    captured_at DATETIME,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS rooms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    subnet_cidr TEXT NOT NULL DEFAULT '',
    broadcast_ip TEXT NOT NULL DEFAULT '255.255.255.255',
    default_image_id INTEGER REFERENCES images(id) ON DELETE SET NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS hosts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    room_id INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
    primary_mac TEXT NOT NULL UNIQUE,
    ip_address TEXT NOT NULL DEFAULT '',
    image_id INTEGER REFERENCES images(id) ON DELETE SET NULL,
    arch TEXT NOT NULL DEFAULT 'x86_64',
    boot_mode TEXT NOT NULL DEFAULT 'uefi',
    manufacturer TEXT NOT NULL DEFAULT '',
    product_name TEXT NOT NULL DEFAULT '',
    serial_number TEXT NOT NULL DEFAULT '',
    cpu_model TEXT NOT NULL DEFAULT '',
    ram_bytes INTEGER NOT NULL DEFAULT 0,
    disk_model TEXT NOT NULL DEFAULT '',
    disk_size_bytes INTEGER NOT NULL DEFAULT 0,
    last_seen_at DATETIME,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS host_nics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    host_id INTEGER NOT NULL REFERENCES hosts(id) ON DELETE CASCADE,
    mac_address TEXT NOT NULL,
    interface_name TEXT NOT NULL DEFAULT '',
    link_speed_mbps INTEGER NOT NULL DEFAULT 0,
    driver TEXT NOT NULL DEFAULT '',
    is_primary INTEGER NOT NULL DEFAULT 0,
    last_carrier INTEGER NOT NULL DEFAULT 0,
    UNIQUE(host_id, mac_address)
);

CREATE TABLE IF NOT EXISTS multicast_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
    image_id INTEGER NOT NULL REFERENCES images(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'waiting',
    interface_name TEXT NOT NULL DEFAULT '',
    mcast_addr TEXT NOT NULL DEFAULT '239.10.10.10',
    port INTEGER NOT NULL DEFAULT 9000,
    min_receivers INTEGER NOT NULL DEFAULT 1,
    max_wait_sec INTEGER NOT NULL DEFAULT 120,
    max_bitrate TEXT NOT NULL DEFAULT '',
    ttl INTEGER NOT NULL DEFAULT 1,
    connected_clients INTEGER NOT NULL DEFAULT 0,
    current_partition INTEGER NOT NULL DEFAULT 0,
    total_partitions INTEGER NOT NULL DEFAULT 0,
    progress_percent REAL NOT NULL DEFAULT 0,
    speed_bps INTEGER NOT NULL DEFAULT 0,
    pid INTEGER NOT NULL DEFAULT 0,
    error_message TEXT NOT NULL DEFAULT '',
    started_at DATETIME,
    finished_at DATETIME,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,
    host_id INTEGER NOT NULL REFERENCES hosts(id) ON DELETE CASCADE,
    room_id INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
    image_id INTEGER NOT NULL REFERENCES images(id) ON DELETE CASCADE,
    multicast_session_id INTEGER REFERENCES multicast_sessions(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending',
    progress_percent REAL NOT NULL DEFAULT 0,
    speed_bps INTEGER NOT NULL DEFAULT 0,
    bytes_transferred INTEGER NOT NULL DEFAULT 0,
    bytes_total INTEGER NOT NULL DEFAULT 0,
    eta_seconds INTEGER NOT NULL DEFAULT 0,
    active_nic TEXT NOT NULL DEFAULT '',
    active_mac TEXT NOT NULL DEFAULT '',
    token TEXT NOT NULL UNIQUE,
    error_message TEXT NOT NULL DEFAULT '',
    started_at DATETIME,
    finished_at DATETIME,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_hosts_room_id ON hosts(room_id);
CREATE INDEX IF NOT EXISTS idx_host_nics_mac ON host_nics(mac_address);
CREATE INDEX IF NOT EXISTS idx_tasks_host_status ON tasks(host_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_mcast_id ON tasks(multicast_session_id);
