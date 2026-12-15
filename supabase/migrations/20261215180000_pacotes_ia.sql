-- Pacotes avulsos de leituras de PDF com IA (pagos no Mercado Pago, não vencem). Gravados só
-- pelo servidor, depois de reconsultar o pagamento. Cada leitura além do limite do mês é
-- marcada como "extra" e desconta do saldo de pacotes.
ALTER TABLE public.leituras_ia ADD COLUMN IF NOT EXISTS extra boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS public.pacotes_ia (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  mp_payment_id text NOT NULL UNIQUE,
  leituras integer NOT NULL CHECK (leituras > 0),
  valor numeric(10,2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pacotes_ia_empresa ON public.pacotes_ia (empresa_id);
ALTER TABLE public.pacotes_ia ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pacotes_ia_select ON public.pacotes_ia;
CREATE POLICY pacotes_ia_select ON public.pacotes_ia FOR SELECT TO authenticated
  USING (empresa_id = app_private.my_empresa_id());
REVOKE INSERT, UPDATE, DELETE ON public.pacotes_ia FROM anon, authenticated;
GRANT SELECT ON public.pacotes_ia TO authenticated;
