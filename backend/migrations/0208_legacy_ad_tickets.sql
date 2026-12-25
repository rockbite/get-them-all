-- One wallet per verified Play purchase token, shared by each verified restoration.
CREATE TABLE legacy_ticket_wallets (
  receipt_id text PRIMARY KEY,
  remaining smallint NOT NULL DEFAULT 1000 CHECK (remaining BETWEEN 0 AND 1000),
  revision integer NOT NULL DEFAULT 0
);
CREATE TABLE legacy_ticket_players (
  player_id text PRIMARY KEY REFERENCES players(id),
  receipt_id text NOT NULL REFERENCES legacy_ticket_wallets(receipt_id)
);
CREATE TABLE legacy_ticket_operations (
  receipt_id text NOT NULL REFERENCES legacy_ticket_wallets(receipt_id),
  operation_id text NOT NULL,
  player_id text REFERENCES players(id),
  state text NOT NULL CHECK (state IN ('reserved','committed','refunded','exhausted')),
  PRIMARY KEY (receipt_id,operation_id)
);
