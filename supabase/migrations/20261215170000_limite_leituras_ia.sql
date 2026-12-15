-- Limite mensal de leituras de PDF com IA definido pelo dono da plataforma para uma corretora
-- (vazio = limite padrão). A corretora não altera: só o servidor, a pedido do dono.
ALTER TABLE public.empresas ADD COLUMN IF NOT EXISTS limite_leituras_ia integer;
DO $$ BEGIN
  ALTER TABLE public.empresas ADD CONSTRAINT empresas_limite_leituras_ia_chk
    CHECK (limite_leituras_ia IS NULL OR limite_leituras_ia BETWEEN 0 AND 10000);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
