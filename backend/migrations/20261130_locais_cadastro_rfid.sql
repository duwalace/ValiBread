BEGIN;

CREATE TABLE public.local_armazenamento (
  id_local integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo text NOT NULL CHECK (length(btrim(codigo)) BETWEEN 1 AND 80),
  localizacao text NOT NULL CHECK (length(btrim(localizacao)) BETWEEN 1 AND 250),
  ativo boolean NOT NULL DEFAULT true
);

CREATE UNIQUE INDEX local_armazenamento_codigo_unique
  ON public.local_armazenamento (upper(btrim(codigo)));

ALTER TABLE public.pacote
  ADD COLUMN id_local integer REFERENCES public.local_armazenamento(id_local);
CREATE INDEX pacote_id_local_idx ON public.pacote (id_local);

-- O lote legado continua sendo o agrupamento de produto/validade do FEFO.
ALTER TABLE public.lote ADD COLUMN agrupamento_rfid_web boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX lote_agrupamento_rfid_web_unique
  ON public.lote (id_produto, data_validade) WHERE agrupamento_rfid_web;

CREATE TABLE public.historico_cadastro_rfid (
  id_evento bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  acao text NOT NULL CHECK (acao IN ('CADASTRO', 'ASSOCIACAO', 'TRANSFERENCIA')),
  id_pacote integer NOT NULL,
  epc text,
  id_produto integer NOT NULL,
  produto text NOT NULL,
  quantidade integer NOT NULL,
  data_validade date,
  id_local integer REFERENCES public.local_armazenamento(id_local),
  codigo_local text,
  localizacao text,
  id_local_origem integer REFERENCES public.local_armazenamento(id_local),
  codigo_local_origem text,
  localizacao_origem text,
  id_usuario integer REFERENCES public.usuario(id_usuario) ON DELETE SET NULL,
  operador text NOT NULL,
  data_hora timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.local_armazenamento ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.historico_cadastro_rfid ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.local_armazenamento, public.historico_cadastro_rfid
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.local_armazenamento TO service_role;
GRANT SELECT ON public.historico_cadastro_rfid TO service_role;
GRANT USAGE ON SEQUENCE public.local_armazenamento_id_local_seq TO service_role;

CREATE FUNCTION public.rfid_salvar_produto(
  p_acao text, p_usuario integer, p_epc text DEFAULT NULL,
  p_pacote integer DEFAULT NULL, p_produto integer DEFAULT NULL,
  p_local integer DEFAULT NULL, p_quantidade integer DEFAULT NULL,
  p_validade date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_epc text := upper(regexp_replace(btrim(p_epc), '[[:space:]:-]', '', 'g'));
  v_pacote public.pacote%ROWTYPE;
  v_lote public.lote%ROWTYPE;
  v_local public.local_armazenamento%ROWTYPE;
  v_origem public.local_armazenamento%ROWTYPE;
  v_etiqueta public.rfid_etiqueta%ROWTYPE;
  v_operador text;
  v_perfil text;
  v_produto text;
BEGIN
  SELECT u.nome, p.nome INTO v_operador, v_perfil
  FROM public.usuario u JOIN public.perfil p USING (id_perfil)
  WHERE u.id_usuario = p_usuario AND u.ativo
  FOR SHARE OF u, p;

  IF v_operador IS NULL OR v_perfil NOT IN ('Administrador', 'Gerente', 'Operador')
     OR (p_acao IS DISTINCT FROM 'CADASTRO' AND v_perfil = 'Operador') THEN
    RAISE EXCEPTION 'Operação não autorizada.' USING ERRCODE = '42501';
  END IF;

  IF p_acao IN ('CADASTRO', 'ASSOCIACAO') AND
     (v_epc IS NULL OR v_epc !~ '^([0-9A-F]{2}){2,64}$') THEN
    RAISE EXCEPTION 'EPC inválido.' USING ERRCODE = '22023';
  END IF;
  IF p_acao IN ('CADASTRO', 'ASSOCIACAO') THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('rfid:epc:' || v_epc, 0));
    IF EXISTS (
      SELECT 1 FROM public.rfid_etiqueta
      WHERE upper(regexp_replace(btrim(epc), '[[:space:]:-]', '', 'g')) = v_epc
    ) THEN
      RAISE EXCEPTION 'Esta etiqueta já está cadastrada.' USING ERRCODE = '23505';
    END IF;
  END IF;

  IF p_acao IN ('CADASTRO', 'TRANSFERENCIA') THEN
    SELECT * INTO v_local FROM public.local_armazenamento
    WHERE id_local = p_local AND ativo FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selecione um local de armazenamento ativo.' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF p_acao = 'CADASTRO' THEN
    IF p_quantidade IS NULL OR p_quantidade < 1 OR p_validade IS NULL OR NOT isfinite(p_validade) THEN
      RAISE EXCEPTION 'Informe uma quantidade positiva e uma validade.' USING ERRCODE = '22023';
    END IF;
    SELECT nome INTO v_produto FROM public.produto WHERE id_produto = p_produto FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Produto não encontrado.' USING ERRCODE = 'P0002';
    END IF;
    INSERT INTO public.lote (codigo_lote, id_produto, data_validade, agrupamento_rfid_web)
    VALUES (format('RFID-%s-%s', p_produto, p_validade), p_produto, p_validade, true)
    ON CONFLICT (id_produto, data_validade) WHERE agrupamento_rfid_web
    DO UPDATE SET agrupamento_rfid_web = EXCLUDED.agrupamento_rfid_web
    RETURNING * INTO v_lote;

    INSERT INTO public.pacote (id_lote, quantidade, id_local, setor)
    VALUES (v_lote.id_lote, p_quantidade, p_local, v_local.localizacao)
    RETURNING * INTO v_pacote;

    INSERT INTO public.movimentacao_estoque (tipo_movimentacao, id_pacote, id_usuario)
    VALUES ('Entrada', v_pacote.id_pacote, p_usuario);
  ELSIF p_acao IN ('ASSOCIACAO', 'TRANSFERENCIA') THEN
    SELECT * INTO v_pacote FROM public.pacote WHERE id_pacote = p_pacote FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Pacote não encontrado.' USING ERRCODE = 'P0002';
    END IF;
    SELECT * INTO STRICT v_lote FROM public.lote WHERE id_lote = v_pacote.id_lote FOR SHARE;
    SELECT nome INTO STRICT v_produto FROM public.produto WHERE id_produto = v_lote.id_produto FOR SHARE;
    IF p_acao = 'ASSOCIACAO' THEN
      SELECT * INTO v_local FROM public.local_armazenamento WHERE id_local = v_pacote.id_local;
    ELSE
      IF v_pacote.id_local = p_local OR v_pacote.status = 'EXPEDIDO' THEN
        RAISE EXCEPTION 'Destino ou situação do pacote inválido.' USING ERRCODE = '22023';
      END IF;
      SELECT * INTO v_origem FROM public.local_armazenamento WHERE id_local = v_pacote.id_local;
      v_origem.localizacao := coalesce(v_origem.localizacao, v_pacote.setor);
      UPDATE public.pacote SET id_local = p_local, setor = v_local.localizacao
      WHERE id_pacote = p_pacote RETURNING * INTO v_pacote;
      SELECT * INTO v_etiqueta FROM public.rfid_etiqueta WHERE id_pacote = p_pacote;
      v_epc := v_etiqueta.epc;
      INSERT INTO public.movimentacao_estoque (tipo_movimentacao, id_pacote, id_usuario)
      VALUES ('Transferência', p_pacote, p_usuario);
    END IF;
  ELSE
    RAISE EXCEPTION 'Ação inválida.' USING ERRCODE = '22023';
  END IF;

  IF p_acao IN ('CADASTRO', 'ASSOCIACAO') THEN
    INSERT INTO public.rfid_etiqueta (epc, id_pacote, status)
    VALUES (v_epc, v_pacote.id_pacote, 'ATIVO') RETURNING * INTO v_etiqueta;
  END IF;

  INSERT INTO public.historico_cadastro_rfid (
    acao, id_pacote, epc, id_produto, produto, quantidade, data_validade, id_local,
    codigo_local, localizacao, id_local_origem, codigo_local_origem, localizacao_origem,
    id_usuario, operador
  ) VALUES (
    p_acao, v_pacote.id_pacote, v_epc, v_lote.id_produto, v_produto, v_pacote.quantidade,
    v_lote.data_validade, v_pacote.id_local, v_local.codigo,
    coalesce(v_local.localizacao, v_pacote.setor), v_origem.id_local, v_origem.codigo,
    v_origem.localizacao, p_usuario, v_operador
  );

  RETURN jsonb_build_object('pacote', to_jsonb(v_pacote), 'etiqueta', to_jsonb(v_etiqueta));
END;
$$;

REVOKE ALL ON FUNCTION public.rfid_salvar_produto(text, integer, text, integer, integer, integer, integer, date)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rfid_salvar_produto(text, integer, text, integer, integer, integer, integer, date)
  TO service_role;
-- A captura continua acessível ao hardware via /scan. Somente sessões de
-- usuários confirmam novos cadastros; a função antiga fica disponível ao DBA.
REVOKE EXECUTE ON FUNCTION public.rfid_dispositivo_cadastrar(text, text, integer, text, text)
  FROM service_role;

COMMIT;
