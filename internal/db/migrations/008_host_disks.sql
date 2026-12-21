ALTER TABLE hosts ADD COLUMN capture_disk_id TEXT NOT NULL DEFAULT '';
ALTER TABLE hosts ADD COLUMN deploy_disk_id TEXT NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN disk_id TEXT NOT NULL DEFAULT '';

-- Snapshot the operator's choice for all queue paths, including multicast receivers.
CREATE TRIGGER task_disk_on_insert AFTER INSERT ON tasks
BEGIN
    UPDATE tasks SET disk_id = (SELECT CASE WHEN NEW.type = 'capture'
        THEN capture_disk_id ELSE deploy_disk_id END FROM hosts WHERE id = NEW.host_id)
    WHERE id = NEW.id;
END;
