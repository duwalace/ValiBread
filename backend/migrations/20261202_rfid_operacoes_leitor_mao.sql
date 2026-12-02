BEGIN;

CREATE OR REPLACE FUNCTION public.rfid_dispositivo_confirmar_operacao(
  p_operacao text,
  p_epc text,
  p_id_rfid integer,
  p_id_pacote integer,
  p_id_leitor integer,
  p_id_responsavel integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_epc text := upper(btrim(p_epc));
  v_perfil text;
  v_status_pacote text;
  v_status_etiqueta text;
  v_resultado jsonb;
BEGIN
  IF p_operacao IS NULL OR p_operacao NOT IN ('saida', 'excluir_vinculo')
     OR v_epc IS NULL OR v_epc !~ '^([0-9A-F]{2}){4,32}$'
     OR coalesce(p_id_rfid, 0) < 1 OR coalesce(p_id_pacote, 0) < 1 THEN
    RAISE EXCEPTION 'Identificação da operação RFID inválida.' USING ERRCODE = '22023';
  END IF;

  -- Revalida o vínculo e o perfil dentro da transação, inclusive após mudança de responsável.
  SELECT p.nome INTO v_perfil
    FROM public.rfid_dispositivo_credencial c
    JOIN public.leitor_rfid l ON l.id_leitor = c.id_leitor
    JOIN public.usuario u ON u.id_usuario = c.id_responsavel
    JOIN public.perfil p ON p.id_perfil = u.id_perfil
   WHERE c.id_leitor = p_id_leitor
     AND c.id_responsavel = p_id_responsavel
     AND c.chave_sha256 IS NOT NULL
     AND l.status = 'ATIVO'
     AND u.ativo IS TRUE
   FOR SHARE OF c, l, u, p;

  IF v_perfil IS NULL OR v_perfil NOT IN ('Administrador', 'Gerente', 'Operador')
     OR (p_operacao = 'excluir_vinculo' AND v_perfil <> 'Administrador') THEN
    RAISE EXCEPTION 'O responsável pelo leitor não tem permissão para esta operação.'
      USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('rfid:epc:' || v_epc, 0));

  SELECT status INTO v_status_pacote
    FROM public.pacote
   WHERE id_pacote = p_id_pacote
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'O registro selecionado mudou. Consulte a etiqueta novamente.'
      USING ERRCODE = '55000';
  END IF;

  SELECT status INTO v_status_etiqueta
    FROM public.rfid_etiqueta
   WHERE id_rfid = p_id_rfid AND id_pacote = p_id_pacote AND epc = v_epc
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'O registro selecionado mudou. Consulte a etiqueta novamente.'
      USING ERRCODE = '55000';
  END IF;

  v_resultado := jsonb_build_object(
    'sucesso', true, 'epc', v_epc, 'id_rfid', p_id_rfid, 'id_pacote', p_id_pacote
  );

  IF p_operacao = 'excluir_vinculo' THEN
    DELETE FROM public.rfid_etiqueta
     WHERE id_rfid = p_id_rfid AND id_pacote = p_id_pacote AND epc = v_epc;
    RETURN v_resultado;
  END IF;

  IF v_status_etiqueta IS DISTINCT FROM 'ATIVO' THEN
    RAISE EXCEPTION 'A etiqueta está inativa ou extraviada.' USING ERRCODE = '55000';
  END IF;
  IF v_status_pacote NOT IN ('EM_ESTOQUE', 'SEPARADO') THEN
    RAISE EXCEPTION 'O pacote já saiu do estoque.' USING ERRCODE = '55000';
  END IF;

  UPDATE public.pacote SET status = 'EXPEDIDO' WHERE id_pacote = p_id_pacote;
  INSERT INTO public.movimentacao_estoque (
    tipo_movimentacao, id_pacote, id_leitor, id_usuario
  ) VALUES ('Saída', p_id_pacote, p_id_leitor, p_id_responsavel);

  RETURN v_resultado || jsonb_build_object('situacao', 'EXPEDIDO');
END;
$$;

REVOKE ALL ON FUNCTION public.rfid_dispositivo_confirmar_operacao(text, text, integer, integer, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rfid_dispositivo_confirmar_operacao(text, text, integer, integer, integer, integer)
  TO service_role;

CREATE OR REPLACE FUNCTION public.alertas_visiveis_estoque()
RETURNS SETOF public.alerta
LANGUAGE sql
STABLE
AS $$
  SELECT a.*
    FROM public.alerta a
   WHERE a.tipo_alerta NOT IN ('VALIDADE', 'VENCIMENTO_PROXIMO')
      OR EXISTS (
        SELECT 1 FROM public.pacote p
         WHERE p.id_lote = a.id_lote AND p.status IN ('EM_ESTOQUE', 'SEPARADO')
      );
$$;

REVOKE ALL ON FUNCTION public.alertas_visiveis_estoque() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.alertas_visiveis_estoque() TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
