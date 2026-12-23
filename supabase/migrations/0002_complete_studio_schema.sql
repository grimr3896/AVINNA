-- ============================================================================
-- AVINNA: Complete Creative Studios & Libraries Schema (0002_complete_studio_schema.sql)
-- Preserves all 0001 tables cleanly while adding Character DNA, Outfits,
-- Locations, Poses, Video Studio, Advertising Studio, AI Clipper, Short Film
-- Studio, and per-user AI configuration tables with strict RLS policies.
-- ============================================================================

-- 1. Extend existing core tables cleanly
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT '';

ALTER TABLE public.characters
  ADD COLUMN IF NOT EXISTS collection TEXT NOT NULL DEFAULT 'Core Cast',
  ADD COLUMN IF NOT EXISTS tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS dna JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS history JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.character_references
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'portrait'
    CHECK (category IN ('portrait', 'full_body', 'expression', 'outfit', 'detail', 'other')),
  ADD COLUMN IF NOT EXISTS is_portrait BOOLEAN NOT NULL DEFAULT FALSE;

-- 2. Outfit Library
CREATE TABLE IF NOT EXISTS public.outfits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  character_id UUID REFERENCES public.characters(id) ON DELETE SET NULL,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 140),
  category TEXT NOT NULL DEFAULT 'everyday',
  description TEXT NOT NULL DEFAULT '',
  style_tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  colors_fabrics TEXT NOT NULL DEFAULT '',
  reference_image_path TEXT,
  reference_image_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_outfits_user_created ON public.outfits(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_outfits_project ON public.outfits(project_id);

DROP TRIGGER IF EXISTS trg_outfits_updated_at ON public.outfits;
CREATE TRIGGER trg_outfits_updated_at
  BEFORE UPDATE ON public.outfits
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.outfits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "outfits_owner_all" ON public.outfits;
CREATE POLICY "outfits_owner_all"
  ON public.outfits FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 3. Location Library
CREATE TABLE IF NOT EXISTS public.locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 140),
  category TEXT NOT NULL DEFAULT 'interior',
  description TEXT NOT NULL DEFAULT '',
  lighting TEXT NOT NULL DEFAULT '',
  atmosphere TEXT NOT NULL DEFAULT '',
  time_of_day TEXT NOT NULL DEFAULT '',
  reference_image_path TEXT,
  reference_image_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_locations_user_created ON public.locations(user_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_locations_updated_at ON public.locations;
CREATE TRIGGER trg_locations_updated_at
  BEFORE UPDATE ON public.locations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.locations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "locations_owner_all" ON public.locations;
CREATE POLICY "locations_owner_all"
  ON public.locations FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 4. Pose Library
CREATE TABLE IF NOT EXISTS public.poses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  character_id UUID REFERENCES public.characters(id) ON DELETE SET NULL,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 140),
  category TEXT NOT NULL DEFAULT 'portrait',
  description TEXT NOT NULL DEFAULT '',
  camera_angle TEXT NOT NULL DEFAULT '',
  framing TEXT NOT NULL DEFAULT '',
  reference_image_path TEXT,
  reference_image_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_poses_user_created ON public.poses(user_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_poses_updated_at ON public.poses;
CREATE TRIGGER trg_poses_updated_at
  BEFORE UPDATE ON public.poses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.poses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "poses_owner_all" ON public.poses;
CREATE POLICY "poses_owner_all"
  ON public.poses FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 5. Video Projects & Video Jobs
CREATE TABLE IF NOT EXISTS public.video_projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  description TEXT NOT NULL DEFAULT '',
  aspect_ratio TEXT NOT NULL DEFAULT '16:9',
  default_duration_seconds INTEGER NOT NULL DEFAULT 6,
  scenes JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_video_projects_user_created ON public.video_projects(user_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_video_projects_updated_at ON public.video_projects;
CREATE TRIGGER trg_video_projects_updated_at
  BEFORE UPDATE ON public.video_projects
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.video_projects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "video_projects_owner_all" ON public.video_projects;
CREATE POLICY "video_projects_owner_all"
  ON public.video_projects FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.video_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  video_project_id UUID REFERENCES public.video_projects(id) ON DELETE SET NULL,
  mode TEXT NOT NULL DEFAULT 'text_to_video' CHECK (mode IN ('text_to_video', 'image_to_video')),
  prompt TEXT NOT NULL CHECK (char_length(prompt) BETWEEN 1 AND 4000),
  negative_prompt TEXT,
  scene_description TEXT NOT NULL DEFAULT '',
  shot_description TEXT NOT NULL DEFAULT '',
  camera_movement TEXT NOT NULL DEFAULT 'static',
  duration_seconds INTEGER NOT NULL DEFAULT 5,
  aspect_ratio TEXT NOT NULL DEFAULT '16:9',
  character_id UUID REFERENCES public.characters(id) ON DELETE SET NULL,
  character_lock_snapshot JSONB,
  reference_image_path TEXT,
  reference_image_url TEXT,
  provider_id TEXT,
  model_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
  error_code TEXT,
  error_message TEXT,
  output_storage_path TEXT,
  output_public_url TEXT,
  duration_ms INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_video_jobs_user_created ON public.video_jobs(user_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_video_jobs_updated_at ON public.video_jobs;
CREATE TRIGGER trg_video_jobs_updated_at
  BEFORE UPDATE ON public.video_jobs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.video_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "video_jobs_owner_all" ON public.video_jobs;
CREATE POLICY "video_jobs_owner_all"
  ON public.video_jobs FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 6. Advertising Studio (Products & Campaigns)
CREATE TABLE IF NOT EXISTS public.ad_products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 160),
  category TEXT NOT NULL DEFAULT 'general',
  description TEXT NOT NULL DEFAULT '',
  brand_notes TEXT NOT NULL DEFAULT '',
  target_audience TEXT NOT NULL DEFAULT '',
  reference_images JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ad_products_user_created ON public.ad_products(user_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_ad_products_updated_at ON public.ad_products;
CREATE TRIGGER trg_ad_products_updated_at
  BEFORE UPDATE ON public.ad_products
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.ad_products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ad_products_owner_all" ON public.ad_products;
CREATE POLICY "ad_products_owner_all"
  ON public.ad_products FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.ad_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  product_id UUID REFERENCES public.ad_products(id) ON DELETE SET NULL,
  character_id UUID REFERENCES public.characters(id) ON DELETE SET NULL,
  outfit_id UUID REFERENCES public.outfits(id) ON DELETE SET NULL,
  location_id UUID REFERENCES public.locations(id) ON DELETE SET NULL,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 160),
  objective TEXT NOT NULL DEFAULT '',
  format TEXT NOT NULL DEFAULT 'multi' CHECK (format IN ('image', 'video', 'multi')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_production', 'ready', 'archived')),
  brief TEXT NOT NULL DEFAULT '',
  script TEXT NOT NULL DEFAULT '',
  call_to_action TEXT NOT NULL DEFAULT '',
  scenes JSONB NOT NULL DEFAULT '[]'::jsonb,
  asset_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  history JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ad_campaigns_user_created ON public.ad_campaigns(user_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_ad_campaigns_updated_at ON public.ad_campaigns;
CREATE TRIGGER trg_ad_campaigns_updated_at
  BEFORE UPDATE ON public.ad_campaigns
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.ad_campaigns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ad_campaigns_owner_all" ON public.ad_campaigns;
CREATE POLICY "ad_campaigns_owner_all"
  ON public.ad_campaigns FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 7. AI Clipper Jobs
CREATE TABLE IF NOT EXISTS public.clipper_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  source_storage_path TEXT NOT NULL,
  source_public_url TEXT NOT NULL,
  source_filename TEXT NOT NULL,
  source_mime_type TEXT NOT NULL,
  source_file_size_bytes BIGINT NOT NULL DEFAULT 0,
  source_duration_sec DOUBLE PRECISION NOT NULL DEFAULT 0,
  source_width INTEGER NOT NULL DEFAULT 0,
  source_height INTEGER NOT NULL DEFAULT 0,
  source_fps DOUBLE PRECISION NOT NULL DEFAULT 30,
  clips JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_clipper_jobs_user_created ON public.clipper_jobs(user_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_clipper_jobs_updated_at ON public.clipper_jobs;
CREATE TRIGGER trg_clipper_jobs_updated_at
  BEFORE UPDATE ON public.clipper_jobs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.clipper_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "clipper_jobs_owner_all" ON public.clipper_jobs;
CREATE POLICY "clipper_jobs_owner_all"
  ON public.clipper_jobs FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 8. Short Film Projects
CREATE TABLE IF NOT EXISTS public.film_projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 180),
  logline TEXT NOT NULL DEFAULT '',
  genre TEXT NOT NULL DEFAULT 'drama',
  aspect_ratio TEXT NOT NULL DEFAULT '2.39:1',
  script_text TEXT NOT NULL DEFAULT '',
  character_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  location_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  outfit_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  scenes JSONB NOT NULL DEFAULT '[]'::jsonb,
  assembly_status TEXT NOT NULL DEFAULT 'not_started'
    CHECK (assembly_status IN ('not_started', 'ready_for_render', 'requires_video_provider')),
  history JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_film_projects_user_created ON public.film_projects(user_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_film_projects_updated_at ON public.film_projects;
CREATE TRIGGER trg_film_projects_updated_at
  BEFORE UPDATE ON public.film_projects
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.film_projects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "film_projects_owner_all" ON public.film_projects;
CREATE POLICY "film_projects_owner_all"
  ON public.film_projects FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 9. Workspace-Specific AI Provider & Model Configurations (no API keys stored here)
CREATE TABLE IF NOT EXISTS public.user_ai_provider_configs (
  id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('text', 'image', 'video', 'audio')),
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  is_free_tier BOOLEAN NOT NULL DEFAULT TRUE,
  priority INTEGER NOT NULL DEFAULT 10,
  base_url TEXT NOT NULL DEFAULT '',
  quota_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, id)
);

DROP TRIGGER IF EXISTS trg_user_ai_provider_configs_updated_at ON public.user_ai_provider_configs;
CREATE TRIGGER trg_user_ai_provider_configs_updated_at
  BEFORE UPDATE ON public.user_ai_provider_configs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.user_ai_provider_configs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_ai_provider_configs_owner_all" ON public.user_ai_provider_configs;
CREATE POLICY "user_ai_provider_configs_owner_all"
  ON public.user_ai_provider_configs FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.user_ai_model_configs (
  id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL,
  model_identifier TEXT NOT NULL,
  display_name TEXT NOT NULL,
  modality TEXT NOT NULL CHECK (modality IN ('text', 'image', 'video', 'audio')),
  supports_image_reference BOOLEAN NOT NULL DEFAULT FALSE,
  supports_negative_prompt BOOLEAN NOT NULL DEFAULT FALSE,
  supported_aspect_ratios JSONB NOT NULL DEFAULT '["1:1"]'::jsonb,
  supported_resolutions JSONB NOT NULL DEFAULT '["1024x1024"]'::jsonb,
  is_free_tier BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, id)
);

DROP TRIGGER IF EXISTS trg_user_ai_model_configs_updated_at ON public.user_ai_model_configs;
CREATE TRIGGER trg_user_ai_model_configs_updated_at
  BEFORE UPDATE ON public.user_ai_model_configs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.user_ai_model_configs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_ai_model_configs_owner_all" ON public.user_ai_model_configs;
CREATE POLICY "user_ai_model_configs_owner_all"
  ON public.user_ai_model_configs FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
