-- KAIST Lost and Found System - database schema (MySQL 8)
-- Based on SRS v1.1, section 3.3 "Logical Database Requirement".
--
-- Conventions
--   * POINT columns store X = longitude, Y = latitude (SRID 0, plain WGS84 degrees).
--     Insert with:  ST_GeomFromText('POINT(127.3604 36.3721)')   -- 'POINT(lng lat)'
--     Read with:    ST_X(col) AS lng, ST_Y(col) AS lat
--   * See docs/implementation-plan.md for where this schema deviates from / interprets the SRS.
--   * ENUM values must match server/src/constants.ts and client/src/types.ts (checked at server startup).

CREATE TABLE center (
  center_id           INT          NOT NULL AUTO_INCREMENT,
  name                VARCHAR(255) NOT NULL,
  location            POINT        NOT NULL,
  phone               VARCHAR(255) NULL,       -- SRS field "Number"
  email               VARCHAR(255) NULL,
  operating_hours     VARCHAR(255) NOT NULL,
  closure_information TEXT         NULL,       -- weekends / public holidays / regular closures
  -- FR-02 / FR-10: a deleted center must stay referenced by its items, so deletion is a soft delete.
  deleted_at          DATETIME     NULL,
  PRIMARY KEY (center_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE staff_user (
  user_id       INT          NOT NULL AUTO_INCREMENT,
  email         VARCHAR(255) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  display_name  VARCHAR(100) NOT NULL,
  role          ENUM('Staff', 'Administrator') NOT NULL,
  -- Required for role 'Staff' (FR-10), NULL allowed for 'Administrator'.
  -- This rule is enforced in the application (server), not with a CHECK constraint.
  center_id     INT          NULL,
  -- FR-10: an administrator can delete a Staff account. The row is really deleted; the items and status
  -- history it wrote are kept, and their staff columns become NULL (ON DELETE SET NULL below).
  PRIMARY KEY (user_id),
  UNIQUE KEY uq_staff_user_email (email),
  CONSTRAINT fk_staff_user_center FOREIGN KEY (center_id) REFERENCES center (center_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE item (
  item_id           INT          NOT NULL AUTO_INCREMENT,
  center_id         INT          NOT NULL,   -- storage center (FK). Never changes when staff are reassigned (FR-10).
  -- Staff columns are NULL only when that staff account has been deleted (FR-10). A new item must name
  -- who registered it, and an item marked Returned must name who returned it: see the triggers below.
  -- Queries that show staff names must use LEFT JOIN staff_user, or items of deleted staff disappear.
  registered_by     INT          NULL,
  returned_by       INT          NULL,
  name              VARCHAR(255) NOT NULL,
  category          ENUM('Electronics', 'Wallet/Card', 'Clothing', 'Bag', 'Stationery', 'Umbrella', 'Other') NOT NULL,
  found_date        DATE         NOT NULL,
  found_location    POINT        NOT NULL,
  description       TEXT         NOT NULL,
  image             VARCHAR(255) NULL,       -- uploaded file name (or URL)
  status            ENUM('Available', 'Returned', 'Removed', 'Disposed') NOT NULL DEFAULT 'Available',
  registration_date DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  return_date       DATETIME     NULL,
  PRIMARY KEY (item_id),
  KEY idx_item_status_registered (status, registration_date),
  KEY idx_item_center (center_id),
  KEY idx_item_category (category),
  CONSTRAINT fk_item_center        FOREIGN KEY (center_id)     REFERENCES center (center_id),
  CONSTRAINT fk_item_registered_by FOREIGN KEY (registered_by) REFERENCES staff_user (user_id) ON DELETE SET NULL,
  CONSTRAINT fk_item_returned_by   FOREIGN KEY (returned_by)   REFERENCES staff_user (user_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Status history (SRS 2.1.4, FR-09). Not in the 3.3 table. One row per change; from_status is NULL on registration.
-- Change status and insert history in one transaction (3.4.1), e.g.
--   UPDATE item SET status = 'Returned', return_date = NOW(), returned_by = ?
--     WHERE item_id = ? AND status = 'Available';      -- affectedRows = 0 -> reject
--   INSERT INTO item_status_history (item_id, from_status, to_status, changed_by)
--     VALUES (?, 'Available', 'Returned', ?);
CREATE TABLE item_status_history (
  history_id  INT      NOT NULL AUTO_INCREMENT,
  item_id     INT      NOT NULL,
  from_status ENUM('Available', 'Returned', 'Removed', 'Disposed') NULL,
  to_status   ENUM('Available', 'Returned', 'Removed', 'Disposed') NOT NULL,
  changed_by  INT      NULL,     -- NULL only after that staff account was deleted (see item.registered_by)
  changed_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (history_id),
  KEY idx_history_item (item_id, changed_at),
  CONSTRAINT fk_history_item FOREIGN KEY (item_id)    REFERENCES item (item_id),
  CONSTRAINT fk_history_user FOREIGN KEY (changed_by) REFERENCES staff_user (user_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- The staff columns above allow NULL so that deleting a staff account can clear them. These triggers keep
-- NULL out of NEW records: the database rejects a new item, a status change to Returned, or a history row
-- that does not name the staff user. The ON DELETE SET NULL updates do not fire triggers (MySQL never runs
-- triggers for foreign key actions), so deleting an account still works.
-- DELIMITER is a mysql command-line client command (used by the Docker init script); the API tests remove
-- it before sending this file (server/test/helpers.ts).
DELIMITER $$

CREATE TRIGGER trg_item_staff_on_insert BEFORE INSERT ON item
FOR EACH ROW
BEGIN
  IF NEW.registered_by IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'item.registered_by is required for a new item';
  END IF;
  IF NEW.status = 'Returned' AND NEW.returned_by IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'item.returned_by is required for a Returned item';
  END IF;
END$$

CREATE TRIGGER trg_item_staff_on_update BEFORE UPDATE ON item
FOR EACH ROW
BEGIN
  IF NEW.status = 'Returned' AND OLD.status <> 'Returned' AND NEW.returned_by IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'item.returned_by is required when an item is marked Returned';
  END IF;
END$$

CREATE TRIGGER trg_history_staff_on_insert BEFORE INSERT ON item_status_history
FOR EACH ROW
BEGIN
  IF NEW.changed_by IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'item_status_history.changed_by is required for a new history row';
  END IF;
END$$

DELIMITER ;
