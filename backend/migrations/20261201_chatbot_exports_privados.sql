BEGIN;

-- O bucket é criado como privado pela API do Supabase Storage.
-- Esta política preserva a proteção diante de outras políticas permissivas.
DROP POLICY IF EXISTS valibread_chatbot_exports_apenas_servicos ON storage.objects;
CREATE POLICY valibread_chatbot_exports_apenas_servicos ON storage.objects
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (bucket_id <> 'chatbot_exports')
  WITH CHECK (bucket_id <> 'chatbot_exports');

COMMIT;
