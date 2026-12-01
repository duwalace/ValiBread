-- ValiBread: operações RFID atômicas.
-- Aplicar no SQL Editor do Supabase antes de publicar o backend atualizado.
-- Cada chamada PL/pgSQL roda em uma transação PostgreSQL; qualquer exceção
-- desfaz todos os INSERTs/UPDATEs/DELETEs executados naquela chamada.

ALTER TABLE public.pacote
  ADD COLUMN IF NOT EXISTS quantidade integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS setor character varying;

CREATE OR REPLACE FUNCTION public.rfid_dispositivo_cadastrar(
  p_epc text,
  p_produto text,
  p_quantidade integer,
  p_setor text,
  p_lote text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_epc text := upper(btrim(p_epc));
  v_produto text := btrim(p_produto);
  v_setor text := btrim(p_setor);
  v_codigo_lote text;
  v_id_produto integer;
  v_nome_produto text;
  v_id_lote integer;
  v_id_pacote integer;
BEGIN
  IF v_epc IS NULL OR v_epc = ''
     OR v_produto IS NULL OR v_produto = ''
     OR p_quantidade IS NULL OR p_quantidade < 1
     OR v_setor IS NULL OR v_setor = ''
     OR p_lote IS NULL OR btrim(p_lote) !~ '^\d{1,2}$' THEN
    RAISE EXCEPTION 'Dados inválidos para cadastro RFID.' USING ERRCODE = '22023';
  END IF;

  v_codigo_lote := lpad(btrim(p_lote), 2, '0');

  -- Serializa cadastros simultâneos para evitar duplicidade nas operações RFID.
  PERFORM pg_advisory_xact_lock(hashtextextended('rfid:epc:' || v_epc, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('rfid:produto:' || lower(v_produto), 0));

  IF EXISTS (
    SELECT 1 FROM public.rfid_etiqueta
    WHERE upper(btrim(epc)) = v_epc
  ) THEN
    RAISE EXCEPTION 'Esta fita já está cadastrada.' USING ERRCODE = '23505';
  END IF;

  SELECT id_produto, nome
    INTO v_id_produto, v_nome_produto
    FROM public.produto
   WHERE lower(btrim(nome)) = lower(v_produto)
   ORDER BY id_produto
   LIMIT 1
   FOR UPDATE;

  IF v_id_produto IS NULL THEN
    INSERT INTO public.produto (nome, estoque_minimo)
    VALUES (v_produto, 0)
    RETURNING id_produto, nome INTO v_id_produto, v_nome_produto;
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended('rfid:lote:' || v_id_produto::text || ':' || v_codigo_lote, 0)
  );

  SELECT id_lote
    INTO v_id_lote
    FROM public.lote
   WHERE id_produto = v_id_produto
     AND codigo_lote = v_codigo_lote
   ORDER BY id_lote
   LIMIT 1
   FOR UPDATE;

  IF v_id_lote IS NULL THEN
    INSERT INTO public.lote (codigo_lote, id_produto)
    VALUES (v_codigo_lote, v_id_produto)
    RETURNING id_lote INTO v_id_lote;
  END IF;

  INSERT INTO public.pacote (id_lote, status, quantidade, setor)
  VALUES (v_id_lote, 'EM_ESTOQUE', p_quantidade, v_setor)
  RETURNING id_pacote INTO v_id_pacote;

  INSERT INTO public.rfid_etiqueta (epc, id_pacote, status)
  VALUES (v_epc, v_id_pacote, 'ATIVO');

  INSERT INTO public.movimentacao_estoque (
    tipo_movimentacao, id_pacote, id_leitor, id_usuario
  ) VALUES ('Entrada', v_id_pacote, NULL, NULL);

  RETURN jsonb_build_object(
    'epc', v_epc,
    'produto', v_nome_produto,
    'quantidade', p_quantidade,
    'setor', v_setor,
    'lote', v_codigo_lote,
    'id_pacote', v_id_pacote
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rfid_dispositivo_saida(p_epc text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_epc text := upper(btrim(p_epc));
  v_id_pacote integer;
  v_status text;
BEGIN
  IF v_epc IS NULL OR v_epc = '' THEN
    RAISE EXCEPTION 'EPC é obrigatório.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('rfid:epc:' || v_epc, 0));

  SELECT e.id_pacote, p.status
    INTO v_id_pacote, v_status
    FROM public.rfid_etiqueta e
    JOIN public.pacote p ON p.id_pacote = e.id_pacote
   WHERE upper(btrim(e.epc)) = v_epc
   FOR UPDATE OF e, p;

  IF v_id_pacote IS NULL THEN
    RAISE EXCEPTION 'Produto não cadastrado.' USING ERRCODE = 'P0002';
  END IF;

  IF v_status <> 'EM_ESTOQUE' THEN
    RAISE EXCEPTION 'Saída não permitida. Status atual: %', v_status
      USING ERRCODE = '23505';
  END IF;

  UPDATE public.pacote SET status = 'EXPEDIDO'
   WHERE id_pacote = v_id_pacote;

  INSERT INTO public.movimentacao_estoque (
    tipo_movimentacao, id_pacote, id_leitor, id_usuario
  ) VALUES ('Saída', v_id_pacote, NULL, NULL);

  RETURN jsonb_build_object('epc', v_epc, 'id_pacote', v_id_pacote, 'status', 'EXPEDIDO');
END;
$$;

CREATE OR REPLACE FUNCTION public.rfid_dispositivo_excluir(p_epc text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_epc text := upper(btrim(p_epc));
  v_id_pacote integer;
BEGIN
  IF v_epc IS NULL OR v_epc = '' THEN
    RAISE EXCEPTION 'EPC é obrigatório.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('rfid:epc:' || v_epc, 0));

  SELECT id_pacote
    INTO v_id_pacote
    FROM public.rfid_etiqueta
   WHERE upper(btrim(epc)) = v_epc
   FOR UPDATE;

  IF v_id_pacote IS NULL THEN
    RAISE EXCEPTION 'Registro não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  DELETE FROM public.rfid_etiqueta WHERE upper(btrim(epc)) = v_epc;
  DELETE FROM public.movimentacao_estoque WHERE id_pacote = v_id_pacote;
  DELETE FROM public.pacote WHERE id_pacote = v_id_pacote;

  RETURN jsonb_build_object('epc', v_epc, 'id_pacote', v_id_pacote, 'excluido', true);
END;
$$;

-- As funções SECURITY DEFINER só podem ser invocadas pela chave service_role
-- usada exclusivamente pelo backend (nunca exposta ao navegador/ESP32).
REVOKE ALL ON FUNCTION public.rfid_dispositivo_cadastrar(text, text, integer, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rfid_dispositivo_saida(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rfid_dispositivo_excluir(text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.rfid_dispositivo_cadastrar(text, text, integer, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.rfid_dispositivo_saida(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.rfid_dispositivo_excluir(text) TO service_role;
