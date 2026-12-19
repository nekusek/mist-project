ALTER TABLE multicast_sessions ADD COLUMN name TEXT NOT NULL DEFAULT '';
ALTER TABLE multicast_sessions ADD COLUMN bytes_sent INTEGER NOT NULL DEFAULT 0;
ALTER TABLE multicast_sessions ADD COLUMN bytes_total INTEGER NOT NULL DEFAULT 0;
ALTER TABLE multicast_sessions ADD COLUMN average_bps INTEGER NOT NULL DEFAULT 0;
ALTER TABLE multicast_sessions ADD COLUMN retransmissions INTEGER;
ALTER TABLE tasks ADD COLUMN ready_partition INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tasks ADD COLUMN link_speed_mbps INTEGER NOT NULL DEFAULT 0;
ALTER TABLE hosts ADD COLUMN board_model TEXT NOT NULL DEFAULT '';
ALTER TABLE hosts ADD COLUMN disks_json TEXT NOT NULL DEFAULT '[]';
CREATE INDEX idx_tasks_image_status ON tasks(image_id,status);
CREATE TRIGGER check_task BEFORE INSERT ON tasks BEGIN
 SELECT RAISE(ABORT,'Host is disabled or missing') WHERE NOT EXISTS (SELECT 1 FROM hosts WHERE id=NEW.host_id AND enabled=1);
 SELECT RAISE(ABORT,'Host already has an unfinished task') WHERE EXISTS (SELECT 1 FROM tasks WHERE host_id=NEW.host_id AND status IN ('pending','active'));
 SELECT RAISE(ABORT,'Image is disabled, missing or protected against capture') WHERE NOT EXISTS (SELECT 1 FROM images WHERE id=NEW.image_id AND is_enabled=1 AND (NEW.type!='capture' OR is_protected=0));
 SELECT RAISE(ABORT,'Image has a conflicting task') WHERE EXISTS (SELECT 1 FROM tasks WHERE image_id=NEW.image_id AND status IN ('pending','active') AND (type='capture' OR NEW.type='capture'));
 SELECT RAISE(ABORT,'Update in progress') WHERE EXISTS (SELECT 1 FROM settings WHERE key='update_lock' AND value!='');
END;
CREATE TRIGGER guard_image_delete BEFORE DELETE ON images BEGIN
 SELECT RAISE(ABORT,'Image protected or in use') WHERE OLD.is_protected=1 OR EXISTS (SELECT 1 FROM tasks WHERE image_id=OLD.id AND status IN ('pending','active'));
END;
CREATE TRIGGER guard_host_delete BEFORE DELETE ON hosts BEGIN
 SELECT RAISE(ABORT,'Host has an unfinished task') WHERE EXISTS (SELECT 1 FROM tasks WHERE host_id=OLD.id AND status IN ('pending','active'));
END;
CREATE TRIGGER guard_admin BEFORE DELETE ON users WHEN OLD.role='admin' BEGIN
 SELECT RAISE(ABORT,'Last admin account') WHERE (SELECT COUNT(*) FROM users WHERE role='admin')<=1;
END;
