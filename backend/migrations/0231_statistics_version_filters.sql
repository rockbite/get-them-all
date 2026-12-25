CREATE TABLE admin_statistics_preferences (
  username text PRIMARY KEY REFERENCES admin_users(username) ON DELETE CASCADE ON UPDATE CASCADE,
  excluded_versions text[] NOT NULL
);
