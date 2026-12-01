-- ValiBread: exclusão segura de etiqueta RFID.
-- Preserva o pacote e todas as movimentações para manter a trilha de auditoria.
-- A etiqueta precisa estar INATIVA ou EXTRAVIADA antes da remoção.

CREATE OR REPLACE FUNCTION public.rfid_etiqueta_excluir_segura(p_epc text)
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

  SELECT id_pacote, status
    INTO v_id_pacote, v_status
    FROM public.rfid_etiqueta
   WHERE upper(btrim(epc)) = v_epc
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Etiqueta não encontrada.' USING ERRCODE = 'P0002';
  END IF;

  IF v_status = 'ATIVO' THEN
    RAISE EXCEPTION 'Inative ou marque a etiqueta como extraviada antes de removê-la.'
      USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.rfid_etiqueta
   WHERE upper(btrim(epc)) = v_epc;

  RETURN jsonb_build_object(
    'epc', v_epc,
    'id_pacote', v_id_pacote,
    'excluido', true,
    'pacote_preservado', true,
    'historico_preservado', true
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rfid_etiqueta_excluir_segura(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rfid_etiqueta_excluir_segura(text) TO service_role;
