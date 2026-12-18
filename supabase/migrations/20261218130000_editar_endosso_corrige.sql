-- Correção: sem tabela temporária (o Supabase recusa "DELETE sem WHERE").
-- Editar um endosso já registrado com os mesmos campos do cadastro. Tudo numa transação:
-- desfaz o endosso (veículo e franquia voltam, parcelas e comissão dele saem) e registra de
-- novo com os dados corrigidos. Parcelas já pagas e comissão já recebida continuam assim.
-- Cancelamento: só número, data e descrição (a apólice continua cancelada).
CREATE OR REPLACE FUNCTION public.editar_endosso(
  _endosso uuid, _tipo text, _numero text DEFAULT '', _data date DEFAULT current_date,
  _inicio date DEFAULT NULL, _premio numeric DEFAULT 0, _comissao numeric DEFAULT 0, _descricao text DEFAULT '',
  _forma text DEFAULT '', _parcelas integer DEFAULT NULL, _vencimento date DEFAULT NULL,
  _veiculo uuid DEFAULT NULL, _dados jsonb DEFAULT '{}'::jsonb
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE e public.endossos%ROWTYPE; _novo uuid; r record; _pagos jsonb;
BEGIN
  SELECT * INTO e FROM public.endossos WHERE id = _endosso AND empresa_id = app_private.my_empresa_id();
  IF e.id IS NULL THEN RAISE EXCEPTION 'Endosso não encontrado.'; END IF;

  IF e.tipo = 'Cancelamento' OR _tipo = 'Cancelamento' THEN
    IF _tipo IS DISTINCT FROM e.tipo THEN
      RAISE EXCEPTION 'Para mudar o tipo de um cancelamento, exclua o endosso e registre de novo.';
    END IF;
    UPDATE public.endossos SET numero = COALESCE(_numero, ''), data_emissao = COALESCE(_data, data_emissao),
           descricao = COALESCE(_descricao, '') WHERE id = e.id;
    RETURN e.id;
  END IF;

  -- Guarda o que já foi pago / recebido (pela ordem das parcelas do endosso).
  -- (Sem tabela temporária: o Supabase recusa DELETE sem WHERE.)
  SELECT COALESCE(jsonb_agg(jsonb_build_object('ordem', x.ordem, 'data', x.data_pagamento)), '[]'::jsonb)
    INTO _pagos
    FROM (SELECT row_number() OVER (ORDER BY numero) ordem, status, data_pagamento
            FROM public.parcelas WHERE endosso_id = e.id) x
   WHERE x.status = 'Pago';
  SELECT status, data_recebida, valor_recebido INTO r
    FROM public.comissoes WHERE endosso_id = e.id AND status = 'Recebida' LIMIT 1;

  DELETE FROM public.endossos WHERE id = e.id;  -- o gatilho devolve veículo e franquia
  _novo := public.registrar_endosso(e.apolice_id, _tipo, _numero, _data, _inicio, _premio, _comissao, _descricao,
                                    _forma, _parcelas, _vencimento, _veiculo, _dados);

  UPDATE public.endossos SET criado_por = e.criado_por, created_at = e.created_at WHERE id = _novo;
  UPDATE public.parcelas p SET status = 'Pago', data_pagamento = (x->>'data')::date
    FROM (SELECT id, row_number() OVER (ORDER BY numero) ordem FROM public.parcelas WHERE endosso_id = _novo) n,
         jsonb_array_elements(_pagos) x
   WHERE p.id = n.id AND (x->>'ordem')::bigint = n.ordem;
  IF r.status IS NOT NULL THEN
    UPDATE public.comissoes SET status = 'Recebida', data_recebida = r.data_recebida,
           valor_recebido = COALESCE(r.valor_recebido, valor) WHERE endosso_id = _novo;
  END IF;
  RETURN _novo;
END $$;
REVOKE ALL ON FUNCTION public.editar_endosso(uuid, text, text, date, date, numeric, numeric, text, text, integer, date, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.editar_endosso(uuid, text, text, date, date, numeric, numeric, text, text, integer, date, uuid, jsonb) TO authenticated;
