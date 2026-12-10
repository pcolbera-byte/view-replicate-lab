-- 4. Sair sozinho depois de um tempo sem uso (por corretora; 0 = nunca)
ALTER TABLE public.empresas ADD COLUMN IF NOT EXISTS sessao_inatividade_min integer NOT NULL DEFAULT 240;
DO $$ BEGIN
  ALTER TABLE public.empresas ADD CONSTRAINT empresas_sessao_inatividade_check
    CHECK (sessao_inatividade_min BETWEEN 0 AND 1440);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
GRANT UPDATE (sessao_inatividade_min) ON public.empresas TO authenticated;

-- 5. Aparelhos (navegadores) que acessaram cada conta, para avisar de acesso novo.
-- Gravado só pelo servidor; cada usuário vê os próprios.
CREATE TABLE IF NOT EXISTS public.acessos_dispositivos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  dispositivo text NOT NULL,
  descricao text,
  ip text,
  primeiro_acesso timestamptz NOT NULL DEFAULT now(),
  ultimo_acesso timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, dispositivo)
);
CREATE INDEX IF NOT EXISTS acessos_dispositivos_user ON public.acessos_dispositivos (user_id, ultimo_acesso DESC);
ALTER TABLE public.acessos_dispositivos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.acessos_dispositivos FROM anon, authenticated;
GRANT SELECT ON public.acessos_dispositivos TO authenticated;
DROP POLICY IF EXISTS acessos_dispositivos_proprios ON public.acessos_dispositivos;
CREATE POLICY acessos_dispositivos_proprios ON public.acessos_dispositivos FOR SELECT TO authenticated
  USING (user_id = auth.uid());
