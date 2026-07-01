-- Initial Neon schema for stackd.
-- Intended to be run once against an empty Neon database.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE,
  username TEXT UNIQUE NOT NULL,
  display_name TEXT,
  bio TEXT,
  avatar_url TEXT,
  theme TEXT NOT NULL DEFAULT 'default',
  created_at TIMESTAMPTZ DEFAULT now(),
  show_social_icons BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT username_not_reserved CHECK (
    username <> ALL (ARRAY[
      'login',
      'logout',
      'dashboard',
      'api',
      'auth',
      'admin',
      'settings',
      'profile',
      '404',
      '_not-found'
    ]::text[])
  )
);

CREATE TABLE links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  url TEXT,
  order_index INTEGER NOT NULL DEFAULT 0,
  enabled BOOLEAN NOT NULL DEFAULT true,
  click_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now(),
  subtitle TEXT,
  kind TEXT NOT NULL DEFAULT 'link',
  CONSTRAINT links_kind_check CHECK (kind IN ('link', 'section'))
);

CREATE INDEX idx_links_profile_id ON links(profile_id);
