ALTER TABLE images ADD COLUMN partition_number INTEGER NOT NULL DEFAULT 0 CHECK(partition_number BETWEEN 0 AND 128);
CREATE TRIGGER image_scope BEFORE UPDATE OF partition_number ON images
WHEN OLD.partition_number != NEW.partition_number BEGIN
 SELECT RAISE(ABORT,'Create a separate image for another partition or disk')
 WHERE OLD.captured_at IS NOT NULL OR EXISTS (SELECT 1 FROM tasks WHERE image_id=OLD.id AND status IN ('pending','active'));
END;
