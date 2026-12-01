-- ValiBread: atualiza o status do pacote e registra a movimentação na mesma transação.
-- Evita status alterado sem histórico e impede movimentações duplicadas por repetição do mesmo status.

CREATE OR REPLACE FUNCTION public.pacote_atualizar_status(
  p_id_pacote integer,
  p_novo_status text,
  p_id_usuario integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_status_atual text;
  v_tipo_movimentacao text;
BEGIN
  IF p_id_pacote IS NULL OR p_id_pacote < 1 THEN
    RAISE EXCEPTION 'Identificador de pacote inválido.' USING ERRCODE = '22023';
  END IF;

  IF p_novo_status NOT IN ('EM_ESTOQUE', 'SEPARADO', 'EXPEDIDO') THEN
    RAISE EXCEPTION 'Status de pacote inválido.' USING ERRCODE = '22023';
  END IF;

  SELECT status
    INTO v_status_atual
    FROM public.pacote
   WHERE id_pacote = p_id_pacote
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pacote não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF v_status_atual = p_novo_status THEN
    RAISE EXCEPTION 'O pacote já está com o status %.', p_novo_status
      USING ERRCODE = '22023';
  END IF;

  IF v_status_atual = 'EM_ESTOQUE' AND p_novo_status = 'SEPARADO' THEN
    v_tipo_movimentacao := 'Transferência';
  ELSIF v_status_atual IN ('EM_ESTOQUE', 'SEPARADO') AND p_novo_status = 'EXPEDIDO' THEN
    v_tipo_movimentacao := 'Saída';
  ELSIF v_status_atual IN ('SEPARADO', 'EXPEDIDO') AND p_novo_status = 'EM_ESTOQUE' THEN
    v_tipo_movimentacao := 'Entrada';
  ELSE
    RAISE EXCEPTION 'Transição de status não permitida: % -> %.', v_status_atual, p_novo_status
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.pacote
     SET status = p_novo_status
   WHERE id_pacote = p_id_pacote;

  INSERT INTO public.movimentacao_estoque (
    tipo_movimentacao,
    id_pacote,
    id_usuario
  ) VALUES (
    v_tipo_movimentacao,
    p_id_pacote,
    p_id_usuario
  );

  RETURN jsonb_build_object(
    'id_pacote', p_id_pacote,
    'status_anterior', v_status_atual,
    'status_atual', p_novo_status,
    'tipo_movimentacao', v_tipo_movimentacao
  );
END;
$$;

REVOKE ALL ON FUNCTION public.pacote_atualizar_status(integer, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pacote_atualizar_status(integer, text, integer) TO service_role;

-- Exclusão segura: pacotes com movimentações não podem perder seu histórico.
CREATE OR REPLACE FUNCTION public.pacote_excluir_sem_historico(
  p_id_pacote integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_id_pacote IS NULL OR p_id_pacote < 1 THEN
    RAISE EXCEPTION 'Identificador de pacote inválido.' USING ERRCODE = '22023';
  END IF;

  PERFORM 1
    FROM public.pacote
   WHERE id_pacote = p_id_pacote
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pacote não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.movimentacao_estoque
     WHERE id_pacote = p_id_pacote
  ) THEN
    RAISE EXCEPTION 'Este pacote possui histórico de movimentações e não pode ser excluído. Preserve o registro para manter a rastreabilidade.'
      USING ERRCODE = '55000';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.rfid_etiqueta
     WHERE id_pacote = p_id_pacote
       AND status = 'ATIVO'
  ) THEN
    RAISE EXCEPTION 'O pacote possui uma etiqueta RFID ativa. Inative ou marque a etiqueta como extraviada antes de excluir o pacote.'
      USING ERRCODE = '55000';
  END IF;

  DELETE FROM public.rfid_etiqueta WHERE id_pacote = p_id_pacote;
  DELETE FROM public.pacote WHERE id_pacote = p_id_pacote;

  RETURN jsonb_build_object('id_pacote', p_id_pacote, 'excluido', true);
END;
$$;

REVOKE ALL ON FUNCTION public.pacote_excluir_sem_historico(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pacote_excluir_sem_historico(integer) TO service_role;
