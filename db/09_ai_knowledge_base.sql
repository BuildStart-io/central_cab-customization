-- ============================================================================
-- Migration: AI Training Knowledge Base (Topic + Free-Text Content)
-- Dedicated schema: central_cab
-- Keeps existing central_cab.faqs (Q&A) intact while adding topic-based AI notes
-- ============================================================================

CREATE TABLE IF NOT EXISTS central_cab.ai_knowledge_topics (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    topic TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'general',
    content TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    priority INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_knowledge_topics_user_active
    ON central_cab.ai_knowledge_topics (user_id, is_active, priority DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_knowledge_topics_user_category
    ON central_cab.ai_knowledge_topics (user_id, category);

-- Reuse existing updated_at trigger function
DROP TRIGGER IF EXISTS update_ai_knowledge_topics_updated_at ON central_cab.ai_knowledge_topics;
CREATE TRIGGER update_ai_knowledge_topics_updated_at
    BEFORE UPDATE ON central_cab.ai_knowledge_topics
    FOR EACH ROW
    EXECUTE FUNCTION central_cab.update_updated_at_column();

-- Enable Row Level Security
ALTER TABLE central_cab.ai_knowledge_topics ENABLE ROW LEVEL SECURITY;

-- Owner policies
DROP POLICY IF EXISTS "Users can view own ai knowledge topics" ON central_cab.ai_knowledge_topics;
CREATE POLICY "Users can view own ai knowledge topics"
    ON central_cab.ai_knowledge_topics FOR SELECT
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can create own ai knowledge topics" ON central_cab.ai_knowledge_topics;
CREATE POLICY "Users can create own ai knowledge topics"
    ON central_cab.ai_knowledge_topics FOR INSERT
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own ai knowledge topics" ON central_cab.ai_knowledge_topics;
CREATE POLICY "Users can update own ai knowledge topics"
    ON central_cab.ai_knowledge_topics FOR UPDATE
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own ai knowledge topics" ON central_cab.ai_knowledge_topics;
CREATE POLICY "Users can delete own ai knowledge topics"
    ON central_cab.ai_knowledge_topics FOR DELETE
    USING (auth.uid() = user_id);

-- Staff policies (reuses existing 'faqs' permission for backward compatibility)
DROP POLICY IF EXISTS "Staff can view owner ai knowledge topics" ON central_cab.ai_knowledge_topics;
CREATE POLICY "Staff can view owner ai knowledge topics"
    ON central_cab.ai_knowledge_topics FOR SELECT
    USING (EXISTS (
        SELECT 1 FROM central_cab.staff_accounts sa
        WHERE sa.staff_user_id = auth.uid()
          AND sa.owner_id = ai_knowledge_topics.user_id
          AND sa.is_active = true
          AND ('faqs'::text = ANY (sa.permissions))
    ));

DROP POLICY IF EXISTS "Staff can create owner ai knowledge topics" ON central_cab.ai_knowledge_topics;
CREATE POLICY "Staff can create owner ai knowledge topics"
    ON central_cab.ai_knowledge_topics FOR INSERT
    WITH CHECK (EXISTS (
        SELECT 1 FROM central_cab.staff_accounts sa
        WHERE sa.staff_user_id = auth.uid()
          AND sa.owner_id = ai_knowledge_topics.user_id
          AND sa.is_active = true
          AND ('faqs'::text = ANY (sa.permissions))
    ));

DROP POLICY IF EXISTS "Staff can update owner ai knowledge topics" ON central_cab.ai_knowledge_topics;
CREATE POLICY "Staff can update owner ai knowledge topics"
    ON central_cab.ai_knowledge_topics FOR UPDATE
    USING (EXISTS (
        SELECT 1 FROM central_cab.staff_accounts sa
        WHERE sa.staff_user_id = auth.uid()
          AND sa.owner_id = ai_knowledge_topics.user_id
          AND sa.is_active = true
          AND ('faqs'::text = ANY (sa.permissions))
    ));

DROP POLICY IF EXISTS "Staff can delete owner ai knowledge topics" ON central_cab.ai_knowledge_topics;
CREATE POLICY "Staff can delete owner ai knowledge topics"
    ON central_cab.ai_knowledge_topics FOR DELETE
    USING (EXISTS (
        SELECT 1 FROM central_cab.staff_accounts sa
        WHERE sa.staff_user_id = auth.uid()
          AND sa.owner_id = ai_knowledge_topics.user_id
          AND sa.is_active = true
          AND ('faqs'::text = ANY (sa.permissions))
    ));

-- Super admin policies
DROP POLICY IF EXISTS "Super admins can view all ai knowledge topics" ON central_cab.ai_knowledge_topics;
CREATE POLICY "Super admins can view all ai knowledge topics"
    ON central_cab.ai_knowledge_topics FOR SELECT
    USING (central_cab.has_role(auth.uid(), 'super_admin'::central_cab.app_role));

DROP POLICY IF EXISTS "Super admins can update all ai knowledge topics" ON central_cab.ai_knowledge_topics;
CREATE POLICY "Super admins can update all ai knowledge topics"
    ON central_cab.ai_knowledge_topics FOR UPDATE
    USING (central_cab.has_role(auth.uid(), 'super_admin'::central_cab.app_role));

DROP POLICY IF EXISTS "Super admins can delete all ai knowledge topics" ON central_cab.ai_knowledge_topics;
CREATE POLICY "Super admins can delete all ai knowledge topics"
    ON central_cab.ai_knowledge_topics FOR DELETE
    USING (central_cab.has_role(auth.uid(), 'super_admin'::central_cab.app_role));

GRANT ALL ON central_cab.ai_knowledge_topics TO postgres, anon, authenticated, service_role;
