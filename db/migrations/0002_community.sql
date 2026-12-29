-- Community: anonymous profiles, posts, comments, votes and reports.
BEGIN;

-- Public identity of a member. Everything a member writes points here, never to "user".
CREATE TABLE profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Private link to the account; null once the account is deleted (shown as "Compte supprimé").
  user_id text UNIQUE REFERENCES "user" ("id") ON DELETE SET NULL,
  handle text NOT NULL CHECK (handle ~ '^[A-Za-z0-9-]{3,40}$'),
  -- Set by the only handle change allowed.
  handle_changed_at timestamptz,
  avatar_seed text NOT NULL,
  banned_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Two handles differing only by case would allow impersonation.
CREATE UNIQUE INDEX profiles_handle_key ON profiles (lower(handle));

CREATE TABLE posts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  author_id uuid NOT NULL REFERENCES profiles (id),
  title text NOT NULL CHECK (char_length(btrim(title)) >= 5 AND char_length(title) <= 200),
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 10000),
  -- Stock ticker (SNTS) or index code (BRVM30), with its last close when the post was written.
  subject_code text CHECK (subject_code ~ '^[A-Z0-9]{2,8}$'),
  subject_price numeric CHECK (subject_price > 0),
  subject_price_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  edited_at timestamptz,
  -- Removed by the author, or hidden by an operator: the row stays so that replies keep their thread.
  deleted_at timestamptz,
  hidden_at timestamptz,
  CHECK (subject_price IS NULL OR subject_code IS NOT NULL),
  CHECK ((subject_price IS NULL) = (subject_price_date IS NULL))
);
CREATE INDEX posts_recent_idx ON posts (created_at DESC, id DESC) WHERE deleted_at IS NULL AND hidden_at IS NULL;
CREATE INDEX posts_subject_idx ON posts (subject_code, created_at DESC, id DESC) WHERE deleted_at IS NULL AND hidden_at IS NULL;
CREATE INDEX posts_author_idx ON posts (author_id);

CREATE TABLE comments (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  post_id bigint NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
  parent_id bigint,
  author_id uuid NOT NULL REFERENCES profiles (id),
  body text NOT NULL CHECK (char_length(btrim(body)) >= 1 AND char_length(body) <= 5000),
  created_at timestamptz NOT NULL DEFAULT now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  hidden_at timestamptz,
  UNIQUE (post_id, id),
  -- A reply always belongs to the post of its parent.
  FOREIGN KEY (post_id, parent_id) REFERENCES comments (post_id, id) ON DELETE CASCADE
);
CREATE INDEX comments_parent_idx ON comments (post_id, parent_id);
CREATE INDEX comments_author_idx ON comments (author_id);

-- One vote per member on each post or comment. Scores are summed on read, never stored.
CREATE TABLE votes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  voter_id uuid NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
  post_id bigint REFERENCES posts (id) ON DELETE CASCADE,
  comment_id bigint REFERENCES comments (id) ON DELETE CASCADE,
  value smallint NOT NULL CHECK (value IN (-1, 1)),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(post_id, comment_id) = 1),
  UNIQUE (post_id, voter_id),
  UNIQUE (comment_id, voter_id)
);
CREATE INDEX votes_voter_idx ON votes (voter_id);

-- One report per member on each post or comment, handled by an operator in /admin.
CREATE TABLE reports (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reporter_id uuid NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
  post_id bigint REFERENCES posts (id) ON DELETE CASCADE,
  comment_id bigint REFERENCES comments (id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (reason IN ('spam', 'abuse', 'misinformation', 'personal_data', 'other')),
  details text CHECK (char_length(details) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  resolution text CHECK (resolution IN ('hidden', 'dismissed')),
  CHECK (num_nonnulls(post_id, comment_id) = 1),
  CHECK ((resolved_at IS NULL) = (resolution IS NULL)),
  UNIQUE (post_id, reporter_id),
  UNIQUE (comment_id, reporter_id)
);
CREATE INDEX reports_reporter_idx ON reports (reporter_id);
CREATE INDEX reports_open_idx ON reports (created_at) WHERE resolved_at IS NULL;

COMMIT;
