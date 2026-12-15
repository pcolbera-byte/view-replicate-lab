-- Número da proposta: a apólice é cadastrada já na transmissão (com a proposta) e o número da
-- apólice é preenchido quando a seguradora emitir.
ALTER TABLE public.apolices ADD COLUMN IF NOT EXISTS proposta text;
ALTER TABLE public.apolices ALTER COLUMN numero SET DEFAULT '';
CREATE INDEX IF NOT EXISTS apolices_aguardando_emissao ON public.apolices (empresa_id) WHERE numero = '';
