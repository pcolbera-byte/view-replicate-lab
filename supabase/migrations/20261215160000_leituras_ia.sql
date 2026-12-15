-- Leitura de PDF com IA: registra só que houve uma leitura (sem dados do cliente), para o
-- limite diário por corretora e para acompanhar o uso. Gravado pelo servidor (service role).
CREATE TABLE IF NOT EXISTS public.leituras_ia (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  user_id uuid,
  paginas integer NOT NULL DEFAULT 0,
  tipo_documento text NOT NULL DEFAULT '',
  modelo text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS leituras_ia_empresa_data ON public.leituras_ia (empresa_id, created_at DESC);
ALTER TABLE public.leituras_ia ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS leituras_ia_select ON public.leituras_ia;
CREATE POLICY leituras_ia_select ON public.leituras_ia FOR SELECT TO authenticated
  USING (empresa_id = app_private.my_empresa_id());
REVOKE INSERT, UPDATE, DELETE ON public.leituras_ia FROM anon, authenticated;
GRANT SELECT ON public.leituras_ia TO authenticated;
