CREATE TABLE IF NOT EXISTS race_progress (
 day TEXT NOT NULL, venue TEXT NOT NULL, race INTEGER NOT NULL,
 morning_commit TEXT NOT NULL, candidate_deadline TEXT, state TEXT NOT NULL,
 artifacts TEXT NOT NULL, missing TEXT NOT NULL, source_blocked INTEGER NOT NULL,
 observed_at TEXT NOT NULL, PRIMARY KEY (day,venue,race)
);
