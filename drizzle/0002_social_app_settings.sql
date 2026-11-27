CREATE TABLE social_app_settings (
  viewer TEXT NOT NULL,
  service TEXT NOT NULL CHECK (service IN ('meta', 'staging', 'x', 'youtube')),
  revision TEXT NOT NULL,
  config_box TEXT NOT NULL,
  PRIMARY KEY (viewer, service)
);
