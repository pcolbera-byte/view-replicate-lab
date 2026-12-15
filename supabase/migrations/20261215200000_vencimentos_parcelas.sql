-- Parcelas: 1º vencimento 7 dias após o início da vigência (ou informado), comissão prevista
-- 4 dias após cada vencimento (ou o número de dias informado), e a opção de passar cada
-- vencimento manualmente. Baixa automática no vencimento ligada em todas as corretoras.
DROP FUNCTION IF EXISTS public.gerar_parcelas(uuid, integer);
CREATE OR REPLACE FUNCTION public.gerar_parcelas(
  _apolice_id uuid,
  _qtd integer DEFAULT NULL,
  _primeiro date DEFAULT NULL,
  _dias_comissao integer DEFAULT NULL,
  _vencimentos date[] DEFAULT NULL
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.apolices%ROWTYPE; n integer; nc integer; i integer; v numeric; c numeric; ci numeric; r record; tem_rateio boolean; prev date;
        venc date; base date; dc integer;
BEGIN
  SELECT * INTO a FROM public.apolices WHERE id = _apolice_id AND empresa_id = app_private.my_empresa_id();
  IF a.id IS NULL THEN RAISE EXCEPTION 'Apólice não encontrada.'; END IF;
  IF EXISTS (SELECT 1 FROM public.parcelas WHERE apolice_id = a.id) THEN RAISE EXCEPTION 'Esta apólice já possui parcelas.'; END IF;
  n := COALESCE(_qtd, array_length(_vencimentos, 1), a.parcelas_qtd, 1);
  IF n < 1 OR n > 24 THEN RAISE EXCEPTION 'Quantidade de parcelas inválida.'; END IF;
  IF _vencimentos IS NOT NULL AND array_length(_vencimentos, 1) < n THEN
    RAISE EXCEPTION 'Informe o vencimento de todas as parcelas.';
  END IF;
  -- Padrão: 1º vencimento 7 dias após o início da vigência; comissão 4 dias após cada vencimento.
  base := COALESCE(_primeiro, a.inicio + 7);
  dc := GREATEST(0, LEAST(COALESCE(_dias_comissao, 4), 120));
  nc := CASE WHEN a.comissao_forma = 'Antecipada' THEN 1 ELSE n END;
  c := public.comissao_total(a);
  tem_rateio := EXISTS (SELECT 1 FROM public.apolice_rateio WHERE apolice_id = a.id);
  FOR i IN 1..n LOOP
    v := CASE WHEN i = n THEN a.premio - trunc(a.premio / n, 2) * (n - 1) ELSE trunc(a.premio / n, 2) END;
    venc := COALESCE(_vencimentos[i], (base + make_interval(months => i - 1))::date);
    INSERT INTO public.parcelas(empresa_id, apolice_id, numero, vencimento, valor, is_demo)
    VALUES (a.empresa_id, a.id, i, venc, v, a.is_demo);
    IF c > 0 AND i <= nc THEN
      ci := CASE WHEN i = nc THEN c - trunc(c / nc, 2) * (nc - 1) ELSE trunc(c / nc, 2) END;
      prev := venc + dc;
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
REVOKE ALL ON FUNCTION public.gerar_parcelas(uuid, integer, date, integer, date[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gerar_parcelas(uuid, integer, date, integer, date[]) TO authenticated;

ALTER TABLE public.empresas ALTER COLUMN baixa_automatica SET DEFAULT 'todas';
UPDATE public.empresas SET baixa_automatica = 'todas' WHERE baixa_automatica = 'desligada';
