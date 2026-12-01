BEGIN;

ALTER TABLE public.produto
  ADD COLUMN prazo_validade_dias integer CHECK (prazo_validade_dias BETWEEN 1 AND 3650),
  ADD COLUMN fonte_validade text;
ALTER TABLE public.pacote ADD COLUMN data_fabricacao date;

CREATE FUNCTION public.rfid_cadastrar_com_validade(
  p_usuario integer, p_local integer, p_fabricacao date, p_validade date,
  p_envio uuid DEFAULT NULL, p_epc text DEFAULT NULL,
  p_produto integer DEFAULT NULL, p_quantidade integer DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_produto integer := p_produto;
  v_prazo integer;
  v_validade date := p_validade;
  v_resultado jsonb;
BEGIN
  IF p_envio IS NOT NULL THEN
    SELECT id_produto INTO v_produto FROM public.cadastro_rfid_pendente WHERE id = p_envio;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Envio já finalizado ou descartado.' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  SELECT prazo_validade_dias INTO v_prazo
    FROM public.produto WHERE id_produto = v_produto FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Produto não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF v_prazo IS NOT NULL THEN
    IF p_fabricacao IS NULL OR NOT isfinite(p_fabricacao)
       OR p_fabricacao > (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
      RAISE EXCEPTION 'Informe a data real de fabricação para calcular a validade.' USING ERRCODE = '22023';
    END IF;
    v_validade := p_fabricacao + v_prazo;
  END IF;

  IF p_envio IS NULL THEN
    v_resultado := public.rfid_salvar_produto(
      p_acao => 'CADASTRO', p_usuario => p_usuario, p_epc => p_epc,
      p_produto => v_produto, p_local => p_local,
      p_quantidade => p_quantidade, p_validade => v_validade
    );
  ELSE
    v_resultado := public.rfid_confirmar_cadastro_leitor(p_envio, p_usuario, p_local, v_validade);
  END IF;

  IF v_prazo IS NOT NULL THEN
    UPDATE public.pacote SET data_fabricacao = p_fabricacao
      WHERE id_pacote = (v_resultado #>> '{pacote,id_pacote}')::integer;
    v_resultado := jsonb_set(v_resultado, '{pacote,data_fabricacao}', to_jsonb(p_fabricacao));
  END IF;
  RETURN jsonb_set(v_resultado, '{data_validade}', to_jsonb(v_validade));
END;
$$;

REVOKE ALL ON FUNCTION public.rfid_cadastrar_com_validade(integer, integer, date, date, uuid, text, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rfid_cadastrar_com_validade(integer, integer, date, date, uuid, text, integer, integer)
  TO service_role;

COMMIT;
