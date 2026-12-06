-- Rebuild the correction leaf table, which has no foreign-key children.
-- Copy before restoring triggers so historical rows never replay stock effects.
CREATE TABLE dose_corrections_clear (
  owner_id TEXT NOT NULL,
  schedule_id TEXT NOT NULL,
  due_at TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  action_id TEXT NOT NULL,
  expected_outcome TEXT NOT NULL CHECK (expected_outcome IN ('Taken', 'Skipped', 'Cleared')),
  outcome TEXT NOT NULL CHECK (outcome IN ('Taken', 'Skipped', 'Cleared')),
  taken_at TEXT,
  quantity REAL,
  recorded_at TEXT NOT NULL,
  strength_revision_id TEXT,
  strength TEXT,
  original_strength TEXT,
  medicine_label TEXT,
  unit TEXT,
  PRIMARY KEY (owner_id, schedule_id, due_at, revision),
  UNIQUE (owner_id, action_id),
  FOREIGN KEY (owner_id, schedule_id) REFERENCES daily_schedules(owner_id, id),
  CHECK ((outcome = 'Taken' AND taken_at IS NOT NULL AND quantity IS NOT NULL AND quantity > 0) OR
         (outcome IN ('Skipped', 'Cleared') AND taken_at IS NULL AND quantity IS NULL))
);
INSERT INTO dose_corrections_clear(rowid,owner_id,schedule_id,due_at,revision,action_id,expected_outcome,outcome,taken_at,quantity,recorded_at,strength_revision_id,strength,original_strength,medicine_label,unit) SELECT rowid,* FROM dose_corrections;
DROP TABLE dose_corrections;
CREATE TABLE dose_corrections (
  owner_id TEXT NOT NULL,
  schedule_id TEXT NOT NULL,
  due_at TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  action_id TEXT NOT NULL,
  expected_outcome TEXT NOT NULL CHECK (expected_outcome IN ('Taken', 'Skipped', 'Cleared')),
  outcome TEXT NOT NULL CHECK (outcome IN ('Taken', 'Skipped', 'Cleared')),
  taken_at TEXT,
  quantity REAL,
  recorded_at TEXT NOT NULL,
  strength_revision_id TEXT,
  strength TEXT,
  original_strength TEXT,
  medicine_label TEXT,
  unit TEXT,
  PRIMARY KEY (owner_id, schedule_id, due_at, revision),
  UNIQUE (owner_id, action_id),
  FOREIGN KEY (owner_id, schedule_id) REFERENCES daily_schedules(owner_id, id),
  CHECK ((outcome = 'Taken' AND taken_at IS NOT NULL AND quantity IS NOT NULL AND quantity > 0) OR
         (outcome IN ('Skipped', 'Cleared') AND taken_at IS NULL AND quantity IS NULL))
);
INSERT INTO dose_corrections(rowid,owner_id,schedule_id,due_at,revision,action_id,expected_outcome,outcome,taken_at,quantity,recorded_at,strength_revision_id,strength,original_strength,medicine_label,unit) SELECT rowid,* FROM dose_corrections_clear;
DROP TABLE dose_corrections_clear;
CREATE INDEX dose_corrections_owner_due ON dose_corrections(owner_id,due_at);

CREATE TRIGGER dose_corrections_strength AFTER INSERT ON dose_corrections BEGIN
  UPDATE user_medications SET ever_had_dose=1 WHERE owner_id=NEW.owner_id AND id=(SELECT medicine_id FROM
    daily_schedules WHERE owner_id=NEW.owner_id AND id=NEW.schedule_id);
  UPDATE dose_corrections SET strength_revision_id=COALESCE((SELECT strength_revision_id FROM (
     SELECT strength_revision_id, taken_at, outcome, revision FROM dose_corrections WHERE
       owner_id=NEW.owner_id AND schedule_id=NEW.schedule_id AND due_at=NEW.due_at AND revision=NEW.revision-1
     UNION ALL SELECT strength_revision_id, taken_at, outcome, 0 FROM dose_records WHERE owner_id=NEW.owner_id
       AND schedule_id=NEW.schedule_id AND due_at=NEW.due_at AND NEW.revision=1
     UNION ALL SELECT strength_revision_id, NULL, outcome, 0 FROM skipped_dose_records WHERE
       owner_id=NEW.owner_id AND schedule_id=NEW.schedule_id AND due_at=NEW.due_at AND NEW.revision=1
   ) WHERE taken_at IS NEW.taken_at AND outcome=NEW.outcome LIMIT 1),(SELECT id FROM
     medicine_strength_revisions WHERE owner_id=NEW.owner_id AND medicine_id=(SELECT medicine_id FROM
     daily_schedules WHERE owner_id=NEW.owner_id AND id=NEW.schedule_id) AND effective_at <=
     COALESCE(NEW.taken_at,NEW.due_at) ORDER BY effective_at DESC, sequence DESC LIMIT 1)) WHERE
     owner_id=NEW.owner_id AND schedule_id=NEW.schedule_id AND due_at=NEW.due_at AND revision=NEW.revision;
  UPDATE dose_corrections SET strength=(SELECT strength FROM medicine_strength_revisions WHERE
    owner_id=NEW.owner_id AND medicine_id=(SELECT medicine_id FROM daily_schedules WHERE owner_id=NEW.owner_id
    AND id=NEW.schedule_id) AND id=dose_corrections.strength_revision_id) WHERE owner_id=NEW.owner_id AND
    schedule_id=NEW.schedule_id AND due_at=NEW.due_at AND revision=NEW.revision;
  UPDATE dose_corrections SET original_strength=strength,
    medicine_label=(SELECT label FROM medicine_strength_revisions WHERE owner_id=NEW.owner_id AND
      id=dose_corrections.strength_revision_id AND medicine_id=(SELECT medicine_id FROM daily_schedules WHERE
      owner_id=NEW.owner_id AND id=NEW.schedule_id)),
    unit=(SELECT unit FROM medicine_strength_revisions WHERE owner_id=NEW.owner_id AND
      id=dose_corrections.strength_revision_id AND medicine_id=(SELECT medicine_id FROM daily_schedules WHERE
      owner_id=NEW.owner_id AND id=NEW.schedule_id)) WHERE owner_id=NEW.owner_id AND
      schedule_id=NEW.schedule_id AND due_at=NEW.due_at AND revision=NEW.revision;
END;

CREATE TRIGGER medicine_quantity_scheduled_revision AFTER INSERT ON dose_corrections BEGIN
 UPDATE user_medications SET quantity_review_revision=quantity_review_revision+1
 WHERE owner_id=NEW.owner_id AND id=(SELECT medicine_id FROM daily_schedules
   WHERE owner_id=NEW.owner_id AND id=NEW.schedule_id);
END;

CREATE TRIGGER medicine_quantity_scheduled_revision_guard BEFORE INSERT ON dose_corrections
WHEN NEW.outcome='Taken' AND EXISTS (
 SELECT 1 FROM daily_schedules s JOIN medicine_quantity_bounds m ON m.owner_id=s.owner_id AND m.id=s.medicine_id
 WHERE s.owner_id=NEW.owner_id AND s.id=NEW.schedule_id AND m.quantity_scale IS NOT NULL
   AND NOT (NEW.quantity BETWEEN 1.0/m.quantity_scale AND m.quantity_max
     AND ROUND(NEW.quantity*m.quantity_scale)/m.quantity_scale=NEW.quantity)
) BEGIN
 SELECT RAISE(ABORT, 'medicine_quantity_changed');
END;

CREATE TRIGGER dose_corrections_stock AFTER INSERT ON dose_corrections BEGIN
 INSERT INTO intake_stock_movements(owner_id,medicine_id,dose_key,revision,count_change,unit,occurred_at)
   SELECT * FROM (SELECT m.owner_id,m.id,'scheduled:'||NEW.schedule_id||':'||NEW.due_at,NEW.revision,
     COALESCE((SELECT CASE WHEN p.outcome='Taken' AND substr(p.taken_at,1,16)>=substr(m.stock_started_at,1,16)
         THEN COALESCE((SELECT quantity FROM medicine_dose_quantity_repairs q
           WHERE q.owner_id=NEW.owner_id AND q.dose_key='scheduled:'||NEW.schedule_id||':'||NEW.due_at
             AND q.revision=p.revision), p.quantity) ELSE 0 END FROM (
       SELECT outcome,taken_at,quantity,revision FROM dose_corrections WHERE owner_id=NEW.owner_id
         AND schedule_id=NEW.schedule_id AND due_at=NEW.due_at AND revision<NEW.revision
       UNION ALL SELECT outcome,taken_at,quantity,0 FROM dose_records WHERE owner_id=NEW.owner_id
         AND schedule_id=NEW.schedule_id AND due_at=NEW.due_at
       UNION ALL SELECT outcome,NULL,NULL,0 FROM skipped_dose_records WHERE owner_id=NEW.owner_id
         AND schedule_id=NEW.schedule_id AND due_at=NEW.due_at) p ORDER BY p.revision DESC LIMIT 1),0)
     -CASE WHEN NEW.outcome='Taken' AND substr(NEW.taken_at,1,16)>=substr(m.stock_started_at,1,16)
       THEN NEW.quantity ELSE 0 END AS count_change,
     m.unit,NEW.recorded_at
   FROM daily_schedules s JOIN user_medications m ON m.owner_id=s.owner_id AND m.id=s.medicine_id
   WHERE s.owner_id=NEW.owner_id AND s.id=NEW.schedule_id AND m.stock_count IS NOT NULL)
   WHERE count_change<>0;
END;

-- A saving attempt's action ID on originals tells its late retry from a re-log after Clear dose.
-- Older rows keep NULL: they predate the ID and only replay by payload before any revision.
ALTER TABLE dose_records ADD COLUMN action_id TEXT;
ALTER TABLE skipped_dose_records ADD COLUMN action_id TEXT;
