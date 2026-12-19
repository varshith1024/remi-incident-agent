-- Where an incident came from: typed in by a person (MANUAL) or sent by monitoring (ALERT)
ALTER TABLE incidents ADD COLUMN source VARCHAR(20) NOT NULL DEFAULT 'MANUAL';