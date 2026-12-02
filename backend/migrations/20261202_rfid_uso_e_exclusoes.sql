BEGIN;

DO $$
BEGIN
  IF to_regprocedure('public.rfid_dispositivo_confirmar_operacao(text,text,integer,integer,integer)') IS NULL THEN
    RAISE EXCEPTION 'A migração de leitores sem dono precisa ser aplicada primeiro.'
      USING HINT = 'Execute 20261202_rfid_sem_dono.sql e depois 20261202_rfid_uso_e_exclusoes.sql.';
  END IF;
END;
$$;

CREATE TABLE public.rfid_uso_leitor (
  id_uso integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_leitor integer NOT NULL REFERENCES public.leitor_rfid(id_leitor),
  id_usuario integer REFERENCES public.usuario(id_usuario) ON DELETE SET NULL,
  operador text NOT NULL,
  setor text NOT NULL CHECK (length(btrim(setor)) BETWEEN 1 AND 80),
  iniciado_em timestamptz NOT NULL DEFAULT clock_timestamp(),
  encerrado_em timestamptz,
  CHECK (encerrado_em IS NULL OR encerrado_em >= iniciado_em)
);
CREATE UNIQUE INDEX rfid_uso_leitor_ativo_idx
  ON public.rfid_uso_leitor (id_leitor) WHERE encerrado_em IS NULL;
ALTER TABLE public.rfid_uso_leitor ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rfid_uso_leitor FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.rfid_uso_leitor TO service_role;

ALTER TABLE public.historico_cadastro_rfid
  DROP CONSTRAINT historico_cadastro_rfid_acao_check,
  ADD CONSTRAINT historico_cadastro_rfid_acao_check
    CHECK (acao IN ('CADASTRO', 'ASSOCIACAO', 'TRANSFERENCIA', 'EXCLUSAO')),
  ADD COLUMN id_uso_leitor integer REFERENCES public.rfid_uso_leitor(id_uso),
  ADD COLUMN id_rfid integer,
  ADD COLUMN setor_leitor text,
  ADD CONSTRAINT historico_rfid_exclusao_identificada_check
    CHECK (acao <> 'EXCLUSAO' OR (id_uso_leitor IS NOT NULL AND id_rfid IS NOT NULL AND setor_leitor IS NOT NULL));

CREATE FUNCTION public.rfid_iniciar_uso_leitor(p_id_leitor integer, p_usuario integer, p_setor text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uso public.rfid_uso_leitor%ROWTYPE;
  v_operador text;
  v_setor text := btrim(p_setor);
BEGIN
  IF v_setor IS NULL OR length(v_setor) NOT BETWEEN 1 AND 80 THEN
    RAISE EXCEPTION 'Informe o setor onde o leitor será usado.' USING ERRCODE = '22023';
  END IF;

  PERFORM 1 FROM public.leitor_rfid l
    JOIN public.rfid_dispositivo_credencial c USING (id_leitor)
   WHERE l.id_leitor = p_id_leitor AND l.status = 'ATIVO' AND c.chave_sha256 IS NOT NULL
   FOR UPDATE OF l;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Leitor indisponível para retirada.' USING ERRCODE = 'P0002';
  END IF;

  SELECT u.nome INTO v_operador FROM public.usuario u JOIN public.perfil p USING (id_perfil)
   WHERE u.id_usuario = p_usuario AND u.ativo
     AND p.nome IN ('Administrador', 'Gerente', 'Operador')
   FOR SHARE OF u, p;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conta sem permissão para usar leitores.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_uso FROM public.rfid_uso_leitor
   WHERE id_leitor = p_id_leitor AND encerrado_em IS NULL;
  IF FOUND THEN
    IF v_uso.id_usuario = p_usuario AND v_uso.setor = v_setor THEN
      RETURN v_uso.id_uso;
    END IF;
    RAISE EXCEPTION 'O leitor já está em uso. Encerre a retirada atual primeiro.' USING ERRCODE = '55000';
  END IF;

  INSERT INTO public.rfid_uso_leitor (id_leitor, id_usuario, operador, setor)
  VALUES (p_id_leitor, p_usuario, v_operador, v_setor)
  RETURNING id_uso INTO v_uso.id_uso;
  RETURN v_uso.id_uso;
END;
$$;

CREATE FUNCTION public.rfid_encerrar_uso_leitor(p_id_leitor integer, p_id_uso integer, p_usuario integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uso public.rfid_uso_leitor%ROWTYPE;
  v_perfil text;
BEGIN
  PERFORM 1 FROM public.leitor_rfid WHERE id_leitor = p_id_leitor FOR UPDATE;
  SELECT * INTO v_uso FROM public.rfid_uso_leitor
   WHERE id_uso = p_id_uso AND id_leitor = p_id_leitor AND encerrado_em IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Esse uso já foi encerrado ou mudou.' USING ERRCODE = '55000';
  END IF;

  SELECT p.nome INTO v_perfil FROM public.usuario u JOIN public.perfil p USING (id_perfil)
   WHERE u.id_usuario = p_usuario AND u.ativo FOR SHARE OF u, p;
  IF v_perfil IS NULL OR (v_perfil NOT IN ('Administrador', 'Gerente')
     AND (v_perfil <> 'Operador' OR v_uso.id_usuario IS DISTINCT FROM p_usuario)) THEN
    RAISE EXCEPTION 'Conta sem permissão para devolver este leitor.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.rfid_uso_leitor SET encerrado_em = clock_timestamp() WHERE id_uso = p_id_uso;
END;
$$;

-- A operação anterior fica interna. Uma exclusão pública pela API passa pelo registro de uso.
ALTER FUNCTION public.rfid_dispositivo_confirmar_operacao(text, text, integer, integer, integer)
  RENAME TO rfid_dispositivo_operacao_interna;
REVOKE ALL ON FUNCTION public.rfid_dispositivo_operacao_interna(text, text, integer, integer, integer)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.rfid_dispositivo_confirmar_operacao(
  p_operacao text, p_epc text, p_id_rfid integer, p_id_pacote integer, p_id_leitor integer
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_operacao IS DISTINCT FROM 'saida' THEN
    RAISE EXCEPTION 'A exclusão exige um uso do leitor registrado.' USING ERRCODE = '42501';
  END IF;
  RETURN public.rfid_dispositivo_operacao_interna(p_operacao, p_epc, p_id_rfid, p_id_pacote, p_id_leitor);
END;
$$;

CREATE FUNCTION public.rfid_dispositivo_excluir_vinculo(
  p_epc text, p_id_rfid integer, p_id_pacote integer, p_id_leitor integer, p_id_uso integer
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uso public.rfid_uso_leitor%ROWTYPE;
  v_resultado jsonb;
BEGIN
  -- Mantém a retirada consistente se uma devolução ocorrer durante a confirmação.
  PERFORM 1 FROM public.leitor_rfid WHERE id_leitor = p_id_leitor FOR SHARE;
  SELECT uso.* INTO v_uso FROM public.rfid_uso_leitor uso
    JOIN public.usuario u ON u.id_usuario = uso.id_usuario
    JOIN public.perfil pf ON pf.id_perfil = u.id_perfil
   WHERE uso.id_uso = p_id_uso AND uso.id_leitor = p_id_leitor AND uso.encerrado_em IS NULL
     AND u.ativo AND pf.nome IN ('Administrador', 'Gerente', 'Operador')
   FOR SHARE OF uso, u, pf;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'O uso do leitor mudou. Registre a retirada e consulte a etiqueta outra vez.' USING ERRCODE = '55000';
  END IF;

  v_resultado := public.rfid_dispositivo_operacao_interna('excluir_vinculo', p_epc, p_id_rfid, p_id_pacote, p_id_leitor);

  INSERT INTO public.historico_cadastro_rfid (
    acao, id_pacote, epc, id_produto, produto, quantidade, data_validade, id_local,
    codigo_local, localizacao, id_usuario, operador, id_leitor, id_uso_leitor, id_rfid, setor_leitor, data_hora
  )
  SELECT 'EXCLUSAO', pacote.id_pacote, v_resultado ->> 'epc', produto.id_produto, produto.nome,
    pacote.quantidade, lote.data_validade, pacote.id_local, local.codigo, coalesce(local.localizacao, pacote.setor),
    v_uso.id_usuario, v_uso.operador, p_id_leitor, v_uso.id_uso, p_id_rfid, v_uso.setor, clock_timestamp()
  FROM public.pacote pacote
  JOIN public.lote lote ON lote.id_lote = pacote.id_lote
  JOIN public.produto produto ON produto.id_produto = lote.id_produto
  LEFT JOIN public.local_armazenamento local ON local.id_local = pacote.id_local
  WHERE pacote.id_pacote = p_id_pacote;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Não foi possível registrar o histórico da exclusão.';
  END IF;
  RETURN v_resultado;
END;
$$;

REVOKE ALL ON FUNCTION public.rfid_iniciar_uso_leitor(integer, integer, text),
  public.rfid_encerrar_uso_leitor(integer, integer, integer),
  public.rfid_dispositivo_confirmar_operacao(text, text, integer, integer, integer),
  public.rfid_dispositivo_excluir_vinculo(text, integer, integer, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rfid_iniciar_uso_leitor(integer, integer, text),
  public.rfid_encerrar_uso_leitor(integer, integer, integer),
  public.rfid_dispositivo_confirmar_operacao(text, text, integer, integer, integer),
  public.rfid_dispositivo_excluir_vinculo(text, integer, integer, integer, integer)
  TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
