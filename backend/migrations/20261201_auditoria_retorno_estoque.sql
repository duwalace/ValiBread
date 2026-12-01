BEGIN;

ALTER TABLE public.auditoria_sistema
  ADD COLUMN IF NOT EXISTS detalhes jsonb;

-- Usa a mesma transição do fluxo anterior e registra a motivação na mesma transação.
CREATE OR REPLACE FUNCTION public.pacote_retornar_estoque_com_auditoria(
  p_id_pacote integer,
  p_id_usuario integer,
  p_justificativa text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_perfil text;
  v_justificativa text := btrim(p_justificativa);
  v_movimentacao jsonb;
BEGIN
  IF v_justificativa IS NULL OR char_length(v_justificativa) NOT BETWEEN 8 AND 500 THEN
    RAISE EXCEPTION 'Informe uma justificativa entre 8 e 500 caracteres.' USING ERRCODE = '22023';
  END IF;

  SELECT p.nome INTO v_perfil
  FROM public.usuario u
  JOIN public.perfil p USING (id_perfil)
  WHERE u.id_usuario = p_id_usuario AND u.ativo IS TRUE
  FOR SHARE OF u;

  IF v_perfil IS NULL OR v_perfil NOT IN ('Administrador', 'Gerente') THEN
    RAISE EXCEPTION 'A conta não pode retornar pacotes ao estoque.' USING ERRCODE = '42501';
  END IF;

  v_movimentacao := public.pacote_atualizar_status(p_id_pacote, 'EM_ESTOQUE', p_id_usuario);

  INSERT INTO public.auditoria_sistema (
    id_usuario, perfil_usuario, acao, modulo, entidade, id_registro,
    metodo_http, rota, status_http, detalhes
  ) VALUES (
    p_id_usuario, v_perfil, 'Retorno ao estoque', 'Estoque', 'pacote', p_id_pacote::text,
    'PATCH', '/api/pacote/' || p_id_pacote || '/status', 200,
    jsonb_build_object(
      'status_anterior', v_movimentacao ->> 'status_anterior',
      'status_atual', v_movimentacao ->> 'status_atual',
      'justificativa', v_justificativa
    )
  );

  RETURN v_movimentacao;
END;
$$;

REVOKE ALL ON FUNCTION public.pacote_retornar_estoque_com_auditoria(integer, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pacote_retornar_estoque_com_auditoria(integer, integer, text) TO service_role;

COMMIT;
