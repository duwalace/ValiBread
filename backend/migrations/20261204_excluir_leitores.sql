-- ValiBread: exclusão de leitores RFID pelo Administrador.
-- Leitor sem nenhum registro: é apagado. Leitor com histórico: é descartado
-- (status DESCARTADO, credencial revogada, associação encerrada) para não quebrar a rastreabilidade.
--
-- Pré-requisito: 20261203_leitores_exclusao_logica_auditoria.sql.

BEGIN;

DO $$
BEGIN
  IF to_regprocedure('public.rfid_validar_uso_dispositivo(integer,integer,boolean)') IS NULL THEN
    RAISE EXCEPTION 'Aplique antes a migração 20261203_leitores_exclusao_logica_auditoria.sql.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.leitor_rfid_excluir(
  p_id_leitor integer, p_usuario integer, p_contexto jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_leitor public.leitor_rfid%ROWTYPE;
  v_nome text;
  v_perfil text;
  v_tem_historico boolean;
  v_resultado text;
BEGIN
  SELECT u.nome, p.nome INTO v_nome, v_perfil FROM public.usuario u JOIN public.perfil p USING (id_perfil)
   WHERE u.id_usuario = p_usuario AND u.ativo FOR SHARE OF u;
  IF v_perfil IS DISTINCT FROM 'Administrador' THEN
    RAISE EXCEPTION 'Somente o administrador exclui leitores.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_leitor FROM public.leitor_rfid WHERE id_leitor = p_id_leitor FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Leitor não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF v_leitor.status = 'DESCARTADO' THEN
    RAISE EXCEPTION 'Este leitor já foi descartado.' USING ERRCODE = '55000';
  END IF;

  v_tem_historico :=
       EXISTS (SELECT 1 FROM public.movimentacao_estoque WHERE id_leitor = p_id_leitor)
    OR EXISTS (SELECT 1 FROM public.leitura_rfid_raw WHERE id_leitor = p_id_leitor)
    OR EXISTS (SELECT 1 FROM public.historico_cadastro_rfid WHERE id_leitor = p_id_leitor)
    OR EXISTS (SELECT 1 FROM public.rfid_uso_leitor WHERE id_leitor = p_id_leitor)
    OR EXISTS (SELECT 1 FROM public.cadastro_rfid_pendente WHERE id_leitor = p_id_leitor)
    OR EXISTS (SELECT 1 FROM public.auditoria_sistema WHERE id_leitor = p_id_leitor);

  IF NOT v_tem_historico THEN
    DELETE FROM public.rfid_dispositivo_credencial WHERE id_leitor = p_id_leitor;
    DELETE FROM public.leitor_rfid WHERE id_leitor = p_id_leitor;
    v_resultado := 'EXCLUIDO';
  ELSE
    UPDATE public.rfid_uso_leitor
       SET encerrado_em = clock_timestamp(), id_responsavel_encerramento = p_usuario, responsavel_encerramento = v_nome
     WHERE id_leitor = p_id_leitor AND encerrado_em IS NULL;
    UPDATE public.rfid_dispositivo_credencial
       SET chave_sha256 = NULL, permite_exclusao = false
     WHERE id_leitor = p_id_leitor;
    UPDATE public.leitor_rfid SET status = 'DESCARTADO' WHERE id_leitor = p_id_leitor;
    v_resultado := 'DESCARTADO';
  END IF;

  INSERT INTO public.auditoria_sistema (
    id_usuario, perfil_usuario, acao, modulo, entidade, id_registro, metodo_http, rota,
    status_http, ip_origem, user_agent, detalhes
  ) VALUES (
    p_usuario, v_perfil,
    CASE v_resultado WHEN 'EXCLUIDO' THEN 'Exclusão de leitor' ELSE 'Descarte de leitor' END,
    'RFID', 'leitor', p_id_leitor::text,
    coalesce(left(p_contexto ->> 'metodo', 10), 'DELETE'), coalesce(left(p_contexto ->> 'rota', 500), '-'), 200,
    left(p_contexto ->> 'ip', 100), left(p_contexto ->> 'user_agent', 500),
    jsonb_build_object(
      'codigo_equipamento', v_leitor.codigo_equipamento, 'localizacao', v_leitor.localizacao,
      'status_anterior', v_leitor.status, 'status_atual', v_resultado, 'resultado', 'CONCLUIDA'
    )
  );

  RETURN jsonb_build_object(
    'id_leitor', p_id_leitor, 'codigo_equipamento', v_leitor.codigo_equipamento, 'resultado', v_resultado
  );
END;
$$;

REVOKE ALL ON FUNCTION public.leitor_rfid_excluir(integer, integer, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.leitor_rfid_excluir(integer, integer, jsonb) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
