-- Transactional key journal. Never store quotes, notes, or progress in the queue.
CREATE TABLE cove_reader_revision(singleton INTEGER PRIMARY KEY CHECK(singleton=1),epoch TEXT NOT NULL,rev INTEGER NOT NULL);
INSERT INTO cove_reader_revision VALUES(1,lower(hex(randomblob(16))),0);
CREATE TABLE cove_reader_outbox(seq INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT NOT NULL,user_id TEXT NOT NULL,entity TEXT NOT NULL);
CREATE TRIGGER reader_revision_tick AFTER INSERT ON cove_reader_outbox BEGIN UPDATE cove_reader_revision SET rev=NEW.seq WHERE singleton=1; END;
CREATE TRIGGER reader_reading_states_INSERT AFTER INSERT ON reading_states BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('reading_states',NEW.user_id,NEW.product_id); END;
CREATE TRIGGER reader_reading_states_UPDATE AFTER UPDATE ON reading_states BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) SELECT 'reading_states',OLD.user_id,OLD.product_id WHERE OLD.user_id<>NEW.user_id OR OLD.product_id<>NEW.product_id;
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('reading_states',NEW.user_id,NEW.product_id); END;
CREATE TRIGGER reader_reading_states_DELETE AFTER DELETE ON reading_states BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('reading_states',OLD.user_id,OLD.product_id); END;
CREATE TRIGGER reader_reading_progress_events_INSERT AFTER INSERT ON reading_progress_events BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('reading_progress_events',NEW.user_id,NEW.id); END;
CREATE TRIGGER reader_reading_progress_events_UPDATE AFTER UPDATE ON reading_progress_events BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) SELECT 'reading_progress_events',OLD.user_id,OLD.id WHERE OLD.user_id<>NEW.user_id OR OLD.id<>NEW.id;
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('reading_progress_events',NEW.user_id,NEW.id); END;
CREATE TRIGGER reader_reading_progress_events_DELETE AFTER DELETE ON reading_progress_events BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('reading_progress_events',OLD.user_id,OLD.id); END;
CREATE TRIGGER reader_completion_events_INSERT AFTER INSERT ON completion_events BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('completion_events',NEW.user_id,NEW.id); END;
CREATE TRIGGER reader_completion_events_UPDATE AFTER UPDATE ON completion_events BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) SELECT 'completion_events',OLD.user_id,OLD.id WHERE OLD.user_id<>NEW.user_id OR OLD.id<>NEW.id;
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('completion_events',NEW.user_id,NEW.id); END;
CREATE TRIGGER reader_completion_events_DELETE AFTER DELETE ON completion_events BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('completion_events',OLD.user_id,OLD.id); END;
CREATE TRIGGER reader_text_bookmarks_INSERT AFTER INSERT ON text_bookmarks BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('text_bookmarks',NEW.user_id,NEW.id); END;
CREATE TRIGGER reader_text_bookmarks_UPDATE AFTER UPDATE ON text_bookmarks BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) SELECT 'text_bookmarks',OLD.user_id,OLD.id WHERE OLD.user_id<>NEW.user_id OR OLD.id<>NEW.id;
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('text_bookmarks',NEW.user_id,NEW.id); END;
CREATE TRIGGER reader_text_bookmarks_DELETE AFTER DELETE ON text_bookmarks BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('text_bookmarks',OLD.user_id,OLD.id); END;
CREATE TRIGGER reader_wishlist_items_INSERT AFTER INSERT ON wishlist_items BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('wishlist_items',NEW.user_id,NEW.product_id); END;
CREATE TRIGGER reader_wishlist_items_UPDATE AFTER UPDATE ON wishlist_items BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) SELECT 'wishlist_items',OLD.user_id,OLD.product_id WHERE OLD.user_id<>NEW.user_id OR OLD.product_id<>NEW.product_id;
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('wishlist_items',NEW.user_id,NEW.product_id); END;
CREATE TRIGGER reader_wishlist_items_DELETE AFTER DELETE ON wishlist_items BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('wishlist_items',OLD.user_id,OLD.product_id); END;
CREATE TRIGGER reader_wishlist_events_INSERT AFTER INSERT ON wishlist_events BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('wishlist_events',NEW.user_id,NEW.id); END;
CREATE TRIGGER reader_wishlist_events_UPDATE AFTER UPDATE ON wishlist_events BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) SELECT 'wishlist_events',OLD.user_id,OLD.id WHERE OLD.user_id<>NEW.user_id OR OLD.id<>NEW.id;
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('wishlist_events',NEW.user_id,NEW.id); END;
CREATE TRIGGER reader_wishlist_events_DELETE AFTER DELETE ON wishlist_events BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('wishlist_events',OLD.user_id,OLD.id); END;
CREATE TRIGGER reader_reading_journeys_INSERT AFTER INSERT ON reading_journeys BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('reading_journeys',NEW.user_id,NEW.id); END;
CREATE TRIGGER reader_reading_journeys_UPDATE AFTER UPDATE ON reading_journeys BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) SELECT 'reading_journeys',OLD.user_id,OLD.id WHERE OLD.user_id<>NEW.user_id OR OLD.id<>NEW.id;
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('reading_journeys',NEW.user_id,NEW.id); END;
CREATE TRIGGER reader_reading_journeys_DELETE AFTER DELETE ON reading_journeys BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('reading_journeys',OLD.user_id,OLD.id); END;
CREATE TRIGGER reader_annotations_INSERT AFTER INSERT ON annotations BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('annotations',NEW.user_id,NEW.id); END;
CREATE TRIGGER reader_annotations_UPDATE AFTER UPDATE ON annotations BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) SELECT 'annotations',OLD.user_id,OLD.id WHERE OLD.user_id<>NEW.user_id OR OLD.id<>NEW.id;
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('annotations',NEW.user_id,NEW.id); END;
CREATE TRIGGER reader_annotations_DELETE AFTER DELETE ON annotations BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('annotations',OLD.user_id,OLD.id); END;
CREATE TRIGGER reader_definitions_INSERT AFTER INSERT ON definitions BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('definitions',NEW.user_id,NEW.id); END;
CREATE TRIGGER reader_definitions_UPDATE AFTER UPDATE ON definitions BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) SELECT 'definitions',OLD.user_id,OLD.id WHERE OLD.user_id<>NEW.user_id OR OLD.id<>NEW.id;
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('definitions',NEW.user_id,NEW.id); END;
CREATE TRIGGER reader_definitions_DELETE AFTER DELETE ON definitions BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('definitions',OLD.user_id,OLD.id); END;
CREATE TRIGGER reader_book_metrics_INSERT AFTER INSERT ON book_metrics BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('book_metrics',NEW.user_id,NEW.book_id); END;
CREATE TRIGGER reader_book_metrics_UPDATE AFTER UPDATE ON book_metrics BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) SELECT 'book_metrics',OLD.user_id,OLD.book_id WHERE OLD.user_id<>NEW.user_id OR OLD.book_id<>NEW.book_id;
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('book_metrics',NEW.user_id,NEW.book_id); END;
CREATE TRIGGER reader_book_metrics_DELETE AFTER DELETE ON book_metrics BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('book_metrics',OLD.user_id,OLD.book_id); END;
CREATE TRIGGER reader_biosync_positions_INSERT AFTER INSERT ON biosync_positions BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('biosync_positions',NEW.user_id,NEW.book_id); END;
CREATE TRIGGER reader_biosync_positions_UPDATE AFTER UPDATE ON biosync_positions BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) SELECT 'biosync_positions',OLD.user_id,OLD.book_id WHERE OLD.user_id<>NEW.user_id OR OLD.book_id<>NEW.book_id;
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('biosync_positions',NEW.user_id,NEW.book_id); END;
CREATE TRIGGER reader_biosync_positions_DELETE AFTER DELETE ON biosync_positions BEGIN
INSERT INTO cove_reader_outbox(kind,user_id,entity) VALUES('biosync_positions',OLD.user_id,OLD.book_id); END;
INSERT INTO cove_reader_outbox(kind,user_id,entity) SELECT 'reading_states',user_id,product_id FROM reading_states ORDER BY user_id,product_id;
INSERT INTO cove_reader_outbox(kind,user_id,entity) SELECT 'reading_progress_events',user_id,id FROM reading_progress_events ORDER BY user_id,id;
INSERT INTO cove_reader_outbox(kind,user_id,entity) SELECT 'completion_events',user_id,id FROM completion_events ORDER BY user_id,id;
INSERT INTO cove_reader_outbox(kind,user_id,entity) SELECT 'text_bookmarks',user_id,id FROM text_bookmarks ORDER BY user_id,id;
INSERT INTO cove_reader_outbox(kind,user_id,entity) SELECT 'wishlist_items',user_id,product_id FROM wishlist_items ORDER BY user_id,product_id;
INSERT INTO cove_reader_outbox(kind,user_id,entity) SELECT 'wishlist_events',user_id,id FROM wishlist_events ORDER BY user_id,id;
INSERT INTO cove_reader_outbox(kind,user_id,entity) SELECT 'reading_journeys',user_id,id FROM reading_journeys ORDER BY user_id,id;
INSERT INTO cove_reader_outbox(kind,user_id,entity) SELECT 'annotations',user_id,id FROM annotations ORDER BY user_id,id;
INSERT INTO cove_reader_outbox(kind,user_id,entity) SELECT 'definitions',user_id,id FROM definitions ORDER BY user_id,id;
INSERT INTO cove_reader_outbox(kind,user_id,entity) SELECT 'book_metrics',user_id,book_id FROM book_metrics ORDER BY user_id,book_id;
INSERT INTO cove_reader_outbox(kind,user_id,entity) SELECT 'biosync_positions',user_id,book_id FROM biosync_positions ORDER BY user_id,book_id;
