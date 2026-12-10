-- 1. Comissão antecipada ou parcelada
-- 2. Baixa automática das parcelas no vencimento
-- 3. Verificação em duas etapas (2FA) exigida também pelo banco

-- ---------------------------------------------------------------- 1. comissão antecipada
ALTER TABLE public.apolices ADD COLUMN IF NOT EXISTS comissao_forma text NOT NULL DEFAULT 'Parcelada';
DO $$ BEGIN
  ALTER TABLE public.apolices ADD CONSTRAINT apolices_comissao_forma_check
    CHECK (comissao_forma IN ('Parcelada', 'Antecipada'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
-- Seguradoras que pagam a comissão antecipada (padrão para as apólices novas delas).
ALTER TABLE public.seguradoras ADD COLUMN IF NOT EXISTS comissao_antecipada boolean NOT NULL DEFAULT false;

-- Parcelada: uma comissão por parcela, 30 dias depois de cada uma.
-- Antecipada: a comissão inteira numa só, 30 dias depois do início.
CREATE OR REPLACE FUNCTION public.gerar_parcelas(_apolice_id uuid, _qtd integer DEFAULT NULL) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.apolices%ROWTYPE; n integer; nc integer; i integer; v numeric; c numeric; ci numeric; r record; tem_rateio boolean; prev date;
BEGIN
  SELECT * INTO a FROM public.apolices WHERE id = _apolice_id AND empresa_id = app_private.my_empresa_id();
  IF a.id IS NULL THEN RAISE EXCEPTION 'Apólice não encontrada.'; END IF;
  IF EXISTS (SELECT 1 FROM public.parcelas WHERE apolice_id = a.id) THEN RAISE EXCEPTION 'Esta apólice já possui parcelas.'; END IF;
  n := COALESCE(_qtd, a.parcelas_qtd, 1);
  IF n < 1 OR n > 24 THEN RAISE EXCEPTION 'Quantidade de parcelas inválida.'; END IF;
  nc := CASE WHEN a.comissao_forma = 'Antecipada' THEN 1 ELSE n END;
  c := public.comissao_total(a);
  tem_rateio := EXISTS (SELECT 1 FROM public.apolice_rateio WHERE apolice_id = a.id);
  FOR i IN 1..n LOOP
    v := CASE WHEN i = n THEN a.premio - trunc(a.premio / n, 2) * (n - 1) ELSE trunc(a.premio / n, 2) END;
    INSERT INTO public.parcelas(empresa_id, apolice_id, numero, vencimento, valor, is_demo)
    VALUES (a.empresa_id, a.id, i, (a.inicio + make_interval(months => i - 1))::date, v, a.is_demo);
    IF c > 0 AND i <= nc THEN
      ci := CASE WHEN i = nc THEN c - trunc(c / nc, 2) * (nc - 1) ELSE trunc(c / nc, 2) END;
      prev := (a.inicio + make_interval(months => i - 1) + interval '30 days')::date;
      IF tem_rateio THEN
        FOR r IN SELECT ar.produtor_id, ar.percentual, p.usuario_id FROM public.apolice_rateio ar JOIN public.produtores p ON p.id = ar.produtor_id WHERE ar.apolice_id = a.id LOOP
          INSERT INTO public.comissoes(empresa_id, apolice_id, parcela, percentual, valor, data_prevista, responsavel_id, produtor_id, observacoes, is_demo)
          VALUES (a.empresa_id, a.id, i, a.comissao_percentual, round(ci * r.percentual / 100, 2), prev,
                  COALESCE(r.usuario_id, a.responsavel_id, auth.uid()), r.produtor_id,
                  'Rateio ' || trim(to_char(r.percentual, 'FM990.##')) || '%' || CASE WHEN nc = 1 AND n > 1 THEN ' · antecipada' ELSE '' END, a.is_demo);
        END LOOP;
      ELSE
        INSERT INTO public.comissoes(empresa_id, apolice_id, parcela, percentual, valor, data_prevista, responsavel_id, produtor_id, observacoes, is_demo)
        VALUES (a.empresa_id, a.id, i, a.comissao_percentual, ci, prev, COALESCE(a.responsavel_id, auth.uid()), a.produtor_id,
                CASE WHEN nc = 1 AND n > 1 THEN 'Comissão antecipada' ELSE NULL END, a.is_demo);
      END IF;
    END IF;
  END LOOP;
  UPDATE public.apolices SET parcelas_qtd = n WHERE id = a.id;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.gerar_parcelas(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gerar_parcelas(uuid, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.recalcular_comissoes(_apolice uuid DEFAULT NULL) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.apolices%ROWTYPE; n integer; c numeric; ci numeric; k record; novo numeric; pct numeric; total integer := 0; tem_rateio boolean;
BEGIN
  IF NOT app_private.is_admin() THEN RAISE EXCEPTION 'Apenas o administrador pode recalcular comissões.'; END IF;
  FOR a IN SELECT * FROM public.apolices
            WHERE empresa_id = app_private.my_empresa_id() AND (_apolice IS NULL OR id = _apolice)
              AND EXISTS (SELECT 1 FROM public.comissoes c WHERE c.apolice_id = apolices.id AND c.status = 'Prevista' AND c.endosso_id IS NULL AND c.parcela IS NOT NULL)
  LOOP
    c := public.comissao_total(a);
    n := GREATEST(COALESCE(a.parcelas_qtd, 0), COALESCE((SELECT max(parcela) FROM public.comissoes WHERE apolice_id = a.id AND endosso_id IS NULL), 1));
    -- Antecipada: uma comissão só (se as comissões já foram geradas assim).
    IF a.comissao_forma = 'Antecipada'
       AND NOT EXISTS (SELECT 1 FROM public.comissoes WHERE apolice_id = a.id AND endosso_id IS NULL AND parcela > 1) THEN
      n := 1;
    END IF;
    tem_rateio := EXISTS (SELECT 1 FROM public.apolice_rateio WHERE apolice_id = a.id);
    FOR k IN SELECT * FROM public.comissoes
              WHERE apolice_id = a.id AND status = 'Prevista' AND endosso_id IS NULL AND parcela IS NOT NULL
                AND conciliacao_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.repasse_itens ri WHERE ri.comissao_id = comissoes.id)
                AND COALESCE(observacoes, '') NOT LIKE 'Importada do Mais Corret%'
    LOOP
      ci := CASE WHEN k.parcela = n THEN c - trunc(c / n, 2) * (n - 1) ELSE trunc(c / n, 2) END;
      IF tem_rateio THEN
        SELECT percentual INTO pct FROM public.apolice_rateio WHERE apolice_id = a.id AND produtor_id = k.produtor_id;
        IF pct IS NULL THEN CONTINUE; END IF;
        novo := round(ci * pct / 100, 2);
      ELSE
        novo := ci;
      END IF;
      IF novo IS DISTINCT FROM k.valor THEN
        UPDATE public.comissoes SET valor = novo, percentual = a.comissao_percentual WHERE id = k.id;
        total := total + 1;
      END IF;
    END LOOP;
  END LOOP;
  RETURN total;
END $$;
REVOKE ALL ON FUNCTION public.recalcular_comissoes(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recalcular_comissoes(uuid) TO authenticated;

-- ---------------------------------------------------------------- 2. baixa automática
-- desligada | cartao_debito (só cartão de crédito e débito em conta) | todas
ALTER TABLE public.empresas ADD COLUMN IF NOT EXISTS baixa_automatica text NOT NULL DEFAULT 'desligada';
DO $$ BEGIN
  ALTER TABLE public.empresas ADD CONSTRAINT empresas_baixa_automatica_check
    CHECK (baixa_automatica IN ('desligada', 'cartao_debito', 'todas'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Marca como pagas as parcelas que já venceram (com a data do vencimento). O app chama ao abrir.
CREATE OR REPLACE FUNCTION public.baixar_parcelas_vencidas() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE e uuid := app_private.my_empresa_id(); modo text; n integer;
BEGIN
  IF e IS NULL THEN RETURN 0; END IF;
  SELECT baixa_automatica INTO modo FROM public.empresas WHERE id = e;
  IF modo IS NULL OR modo = 'desligada' THEN RETURN 0; END IF;
  UPDATE public.parcelas p
     SET status = 'Pago',
         data_pagamento = p.vencimento,
         observacoes = trim(both ' ' FROM COALESCE(p.observacoes, '') || ' Baixa automática no vencimento.')
    FROM public.apolices a
   WHERE p.apolice_id = a.id
     AND p.empresa_id = e
     AND p.status IN ('Pendente', 'Atrasado')
     AND p.vencimento <= current_date
     AND a.status <> 'Cancelada'
     AND (modo = 'todas'
          OR lower(COALESCE((SELECT en.forma_pagamento FROM public.endossos en WHERE en.id = p.endosso_id),
                            a.forma_pagamento, '')) ~ '(cart|d[eé]bito)');
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.baixar_parcelas_vencidas() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.baixar_parcelas_vencidas() TO authenticated;

-- ---------------------------------------------------------------- 3. duas etapas (2FA)
ALTER TABLE public.empresas ADD COLUMN IF NOT EXISTS exigir_2fa boolean NOT NULL DEFAULT false;
GRANT UPDATE (baixa_automatica, exigir_2fa) ON public.empresas TO authenticated;

-- Quem ativou a verificação em duas etapas (ou é de uma corretora que exige) só enxerga os
-- dados depois de digitar o código (sessão "aal2"). Como todas as regras de acesso passam por
-- my_empresa_id(), a senha sozinha não basta — nem chamando o banco direto.
CREATE OR REPLACE FUNCTION app_private.my_empresa_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.empresa_id
    FROM public.profiles p
   WHERE p.id = auth.uid() AND p.ativo
     AND (
       COALESCE(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
       OR (
         NOT EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = auth.uid() AND f.status = 'verified')
         AND NOT EXISTS (SELECT 1 FROM public.empresas e WHERE e.id = p.empresa_id AND e.exigir_2fa)
       )
     )
$$;
REVOKE ALL ON FUNCTION app_private.my_empresa_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.my_empresa_id() TO authenticated;

-- Situação da verificação em duas etapas do usuário (para o app saber o que pedir).
CREATE OR REPLACE FUNCTION public.situacao_2fa() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'ativa', EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = auth.uid() AND f.status = 'verified'),
    'exigida', COALESCE((SELECT e.exigir_2fa FROM public.profiles p JOIN public.empresas e ON e.id = p.empresa_id WHERE p.id = auth.uid()), false),
    'aal', COALESCE(auth.jwt() ->> 'aal', 'aal1')
  )
$$;
REVOKE ALL ON FUNCTION public.situacao_2fa() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.situacao_2fa() TO authenticated;

-- Só quem já entrou com o código pode passar a exigir 2FA (evita trancar a própria conta).
CREATE OR REPLACE FUNCTION app_private.conferir_exigir_2fa() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.exigir_2fa AND NOT COALESCE(OLD.exigir_2fa, false) AND auth.uid() IS NOT NULL
     AND COALESCE(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' THEN
    RAISE EXCEPTION 'Ative a verificação em duas etapas na sua conta antes de exigi-la da equipe.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS conferir_exigir_2fa ON public.empresas;
CREATE TRIGGER conferir_exigir_2fa BEFORE UPDATE OF exigir_2fa ON public.empresas
  FOR EACH ROW EXECUTE FUNCTION app_private.conferir_exigir_2fa();

-- Quem da equipe já ativou a verificação em duas etapas (só para o administrador).
CREATE OR REPLACE FUNCTION public.equipe_2fa() RETURNS TABLE (user_id uuid, ativa boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.id, EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = p.id AND f.status = 'verified')
    FROM public.profiles p
   WHERE p.empresa_id = app_private.my_empresa_id() AND app_private.is_admin()
$$;
REVOKE ALL ON FUNCTION public.equipe_2fa() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.equipe_2fa() TO authenticated;
