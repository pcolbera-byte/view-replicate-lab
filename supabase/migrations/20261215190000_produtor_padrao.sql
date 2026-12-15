-- Produtor que já vem escolhido nas apólices, clientes e leads novos (ex.: a própria corretora).
-- Vazio = automático (o produtor ligado ao usuário; na falta, o produtor "Corretora").
ALTER TABLE public.empresas ADD COLUMN IF NOT EXISTS produtor_padrao_id uuid
  REFERENCES public.produtores(id) ON DELETE SET NULL;
GRANT UPDATE (produtor_padrao_id) ON public.empresas TO authenticated;

-- Só aceita produtor da própria corretora.
CREATE OR REPLACE FUNCTION app_private.conferir_produtor_padrao() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.produtor_padrao_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.produtores p WHERE p.id = NEW.produtor_padrao_id AND p.empresa_id = NEW.id
  ) THEN
    RAISE EXCEPTION 'Produtor não pertence a esta corretora.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS conferir_produtor_padrao ON public.empresas;
CREATE TRIGGER conferir_produtor_padrao BEFORE INSERT OR UPDATE OF produtor_padrao_id
  ON public.empresas FOR EACH ROW EXECUTE FUNCTION app_private.conferir_produtor_padrao();
