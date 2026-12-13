-- Independent legacy audio tables. No account, payment, rights or primary catalog tables.
CREATE TABLE `audio_editions` (
	`id` text PRIMARY KEY NOT NULL,
	`gutenberg_id` text NOT NULL,
	`book_id` text,
	`title` text NOT NULL,
	`authors_json` text NOT NULL,
	`language` text NOT NULL,
	`narration` text NOT NULL,
	`narrator` text DEFAULT '' NOT NULL,
	`source_url` text NOT NULL,
	`rights` text NOT NULL,
	`tracks_json` text NOT NULL,
	`alignment_json` text,
	`epub_sha256` text,
	`updated_at` text NOT NULL
);

CREATE TABLE `audio_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`payload_json` text NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` text NOT NULL,
	`lease_token` text,
	`lease_until` text,
	`last_error` text DEFAULT '' NOT NULL,
	`updated_at` text NOT NULL
);

CREATE TABLE `audio_timing` (
	`edition_id` text NOT NULL,
	`track_id` text NOT NULL,
	`audio_sha256` text NOT NULL,
	`epub_sha256` text NOT NULL,
	`map_sha256` text NOT NULL,
	`summary_json` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`edition_id`, `track_id`),
	FOREIGN KEY (`edition_id`) REFERENCES `audio_editions`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE TABLE audio_media_checks (
  edition_id TEXT NOT NULL,
  track_id TEXT NOT NULL,
  audio_sha256 TEXT NOT NULL,
  epub_sha256 TEXT NOT NULL DEFAULT '',
  timing_sha256 TEXT NOT NULL DEFAULT '',
  audio_present INTEGER NOT NULL CHECK(audio_present IN (0,1)),
  timing_present INTEGER NOT NULL CHECK(timing_present IN (0,1)),
  checked_at TEXT NOT NULL,
  PRIMARY KEY(edition_id,track_id)
);

CREATE TABLE audio_compute_budgets (
  period TEXT PRIMARY KEY,
  reserved_seconds INTEGER NOT NULL DEFAULT 0 CHECK(reserved_seconds >= 0),
  runs INTEGER NOT NULL DEFAULT 0 CHECK(runs >= 0),
  next_run_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE cove_legacy_audio_migration(singleton INTEGER PRIMARY KEY CHECK(singleton=1),state TEXT NOT NULL CHECK(state IN ('candidate','active')),source_id TEXT NOT NULL,verified_at INTEGER NOT NULL,manifest_json TEXT NOT NULL CHECK(json_valid(manifest_json)));

CREATE INDEX audio_media_checks_age ON audio_media_checks(checked_at);

CREATE INDEX `idx_audio_book` ON `audio_editions` (`book_id`);

CREATE INDEX `idx_audio_jobs_queue` ON `audio_jobs` (`status`,`next_attempt_at`);

CREATE INDEX `idx_audio_narration` ON `audio_editions` (`narration`,`title`);
