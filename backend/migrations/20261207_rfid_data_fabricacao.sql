-- Data de fabricação no cadastro RFID.
--
-- Antes: a fabricação só era gravada em pacote.data_fabricacao quando o produto tinha
-- prazo de validade, e nunca em lote.data_fabricacao. O painel, os filtros e o histórico
-- leem o lote, então a data aparecia vazia.
--
-- Agora: sempre que o cadastro informa a fabricação (com ou sem prazo no produto),
-- ela vai para o pacote e, se o lote ainda não tiver uma, também para o lote.
-- Depende de 20261130_rfid_validade_por_produto.sql e 20261206_rfid_etiqueta_reutilizavel.sql.

BEGIN;

CREATE OR REPLACE FUNCTION public.rfid_cadastrar_com_validade(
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
  v_pacote integer;
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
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

  IF v_prazo IS NOT NULL AND p_fabricacao IS NULL THEN
    RAISE EXCEPTION 'Informe a data real de fabricação para calcular a validade.' USING ERRCODE = '22023';
  END IF;

  IF p_fabricacao IS NOT NULL AND (NOT isfinite(p_fabricacao) OR p_fabricacao > v_hoje) THEN
    RAISE EXCEPTION 'A data de fabricação não pode ser no futuro.' USING ERRCODE = '22023';
  END IF;

  IF v_prazo IS NOT NULL THEN
    v_validade := p_fabricacao + v_prazo;
  ELSIF p_fabricacao IS NOT NULL AND v_validade IS NOT NULL AND p_fabricacao > v_validade THEN
    RAISE EXCEPTION 'A data de fabricação não pode ser depois da validade.' USING ERRCODE = '22023';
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

  IF p_fabricacao IS NOT NULL THEN
    v_pacote := (v_resultado #>> '{pacote,id_pacote}')::integer;

    UPDATE public.pacote SET data_fabricacao = p_fabricacao WHERE id_pacote = v_pacote;

    -- Lotes do cadastro RFID são agrupados por produto e validade.
    -- O lote recebe a fabricação do primeiro pacote; cada pacote guarda a sua.
    UPDATE public.lote l SET data_fabricacao = p_fabricacao
      FROM public.pacote p
     WHERE p.id_pacote = v_pacote AND l.id_lote = p.id_lote AND l.data_fabricacao IS NULL;

    v_resultado := jsonb_set(v_resultado, '{pacote,data_fabricacao}', to_jsonb(p_fabricacao));
  END IF;
  RETURN jsonb_set(v_resultado, '{data_validade}', to_jsonb(v_validade));
END;
$$;

REVOKE ALL ON FUNCTION public.rfid_cadastrar_com_validade(integer, integer, date, date, uuid, text, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rfid_cadastrar_com_validade(integer, integer, date, date, uuid, text, integer, integer)
  TO service_role;

-- Corrige os lotes já cadastrados: usa a fabricação mais antiga gravada nos pacotes.
UPDATE public.lote l SET data_fabricacao = f.fabricacao
  FROM (
    SELECT id_lote, min(data_fabricacao) AS fabricacao
      FROM public.pacote
     WHERE data_fabricacao IS NOT NULL
     GROUP BY id_lote
  ) f
 WHERE l.id_lote = f.id_lote AND l.data_fabricacao IS NULL;

COMMIT;
