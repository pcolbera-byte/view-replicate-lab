-- Painel do dono: excluir a conta de uma corretora (todos os dados e usuários dela) ou um
-- cadastro que nunca montou corretora. Só o servidor chama (chave de serviço), depois de
-- conferir que quem pediu é o dono da plataforma; o pedido fica no histórico (dono_acessos).
CREATE OR REPLACE FUNCTION public.dono_excluir_corretora(_empresa uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE _usuarios uuid[]; _t text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.empresas WHERE id = _empresa) THEN
    RAISE EXCEPTION 'Corretora não encontrada.';
  END IF;
  SELECT coalesce(array_agg(id), '{}') INTO _usuarios FROM public.profiles WHERE empresa_id = _empresa;

  -- Dados da corretora; repete para respeitar a ordem das chaves estrangeiras.
  FOR i IN 1..8 LOOP
    FOR _t IN
      SELECT c.table_name FROM information_schema.columns c
        JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
       WHERE c.table_schema = 'public' AND c.column_name = 'empresa_id'
         AND t.table_type = 'BASE TABLE' AND c.table_name NOT IN ('profiles')
    LOOP
      BEGIN
        EXECUTE format('DELETE FROM public.%I WHERE empresa_id = $1', _t) USING _empresa;
      EXCEPTION WHEN foreign_key_violation THEN
        NULL;
      END;
    END LOOP;
  END LOOP;

  DELETE FROM public.user_roles WHERE user_id = ANY(_usuarios);
  DELETE FROM public.profiles WHERE id = ANY(_usuarios);
  DELETE FROM public.empresas WHERE id = _empresa;
  DELETE FROM auth.users WHERE id = ANY(_usuarios);
  RETURN coalesce(array_length(_usuarios, 1), 0);
END $$;
REVOKE ALL ON FUNCTION public.dono_excluir_corretora(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dono_excluir_corretora(uuid) TO service_role;

-- Cadastro sem corretora (ex.: e-mail nunca confirmado).
CREATE OR REPLACE FUNCTION public.dono_excluir_usuario(_uid uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = _uid AND empresa_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Este usuário pertence a uma corretora: exclua pela corretora.';
  END IF;
  DELETE FROM public.user_roles WHERE user_id = _uid;
  DELETE FROM public.profiles WHERE id = _uid;
  DELETE FROM auth.users WHERE id = _uid;
END $$;
REVOKE ALL ON FUNCTION public.dono_excluir_usuario(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dono_excluir_usuario(uuid) TO service_role;
