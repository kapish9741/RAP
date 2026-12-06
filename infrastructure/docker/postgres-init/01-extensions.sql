-- Runs once, when the postgres-data volume is first created.
-- The app database and a separate database for integration tests, both with PostGIS.
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE DATABASE roadside_test OWNER roadside;
\connect roadside_test
CREATE EXTENSION IF NOT EXISTS postgis;
