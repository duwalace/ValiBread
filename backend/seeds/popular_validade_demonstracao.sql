-- Popular o gráfico "Validade do estoque" com números diferentes nas duas abas.
--
-- Acrescenta ao estoque (status EM_ESTOQUE):
--   +17 pacotes a vencer:  4 em 1 dia, 2 em 3 dias, 5 em 5 dias, 6 em 6 dias
--   +8 pacotes vencidos:   3 com 2 dias de atraso, 3 com 5 dias, 2 com 10 dias
--
-- As datas são calculadas a partir de hoje (horário de Brasília).
-- Requer o catálogo de demonstração (produtos 101 a 107, com prazo de validade).
-- Não cria movimentações, então o gráfico "Movimentação do mês" não muda.
-- Rodar duas vezes no mesmo dia é bloqueado. Para desfazer, veja o fim do arquivo.
--
-- Rode no SQL Editor do Supabase.

BEGIN;

-- 1. Conferências antes de inserir.
DO $$
DECLARE
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_prefixo text := 'DEMO-VAL-' || to_char(v_hoje, 'YYYYMMDD');
BEGIN
  IF (SELECT count(*) FROM public.produto
      WHERE id_produto BETWEEN 101 AND 107 AND prazo_validade_dias IS NOT NULL) <> 7 THEN
    RAISE EXCEPTION 'Catálogo de demonstração (produtos 101 a 107) não encontrado neste banco.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.lote WHERE codigo_lote LIKE v_prefixo || '-%') THEN
    RAISE EXCEPTION 'Os pacotes de hoje (%) já foram inseridos.', v_prefixo;
  END IF;
END;
$$;

-- 2. Um lote por produto e os pacotes de cada lote.
WITH plano (id_produto, dias, pacotes) AS (
  VALUES
    -- A vencer (+17)
    (101,   1, 4),  -- Até 3 dias
    (102,   3, 2),  -- Até 3 dias
    (103,   5, 5),  -- 4 a 5 dias
    (107,   6, 6),  -- 6 a 7 dias
    -- Vencidos (+8)
    (104,  -2, 3),  -- 1 a 3 dias de atraso
    (105,  -5, 3),  -- 4 a 6 dias de atraso
    (106, -10, 2)   -- 7 dias ou mais de atraso
),
base AS (
  SELECT plano.*, produto.prazo_validade_dias AS prazo,
         (now() AT TIME ZONE 'America/Sao_Paulo')::date AS hoje
  FROM plano
  JOIN public.produto USING (id_produto)
),
lotes AS (
  INSERT INTO public.lote (codigo_lote, id_produto, data_fabricacao, data_validade, status)
  SELECT 'DEMO-VAL-' || to_char(hoje, 'YYYYMMDD') || '-P' || id_produto,
         id_produto,
         hoje + dias - prazo,  -- fabricação = validade - prazo do produto
         hoje + dias,
         'Ativo'
  FROM base
  RETURNING id_lote, codigo_lote, id_produto, data_fabricacao
)
INSERT INTO public.pacote (id_lote, lote_fabricacao, data_fabricacao, status, quantidade, setor)
SELECT lotes.id_lote,
       lotes.codigo_lote || '-' || lpad(n::text, 2, '0'),
       lotes.data_fabricacao,
       'EM_ESTOQUE',
       6 + (n % 4) * 2,
       'Demonstração'
FROM lotes
JOIN base USING (id_produto)
CROSS JOIN LATERAL generate_series(1, base.pacotes) AS n;

-- 3. Conferência: mesmos números que o painel vai mostrar.
SELECT
  count(*) FILTER (WHERE lote.data_validade BETWEEN hoje AND hoje + 7) AS a_vencer,
  count(*) FILTER (WHERE lote.data_validade < hoje) AS vencidos,
  count(*) FILTER (WHERE lote.data_validade < hoje
                     AND date_trunc('month', lote.data_validade) = date_trunc('month', hoje)) AS vencidos_no_mes
FROM public.pacote
JOIN public.lote USING (id_lote)
CROSS JOIN (SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date AS hoje) AS ref
WHERE pacote.status IN ('EM_ESTOQUE', 'SEPARADO');

COMMIT;

-- Para desfazer (apaga só o que este arquivo criou):
-- BEGIN;
-- DELETE FROM public.pacote WHERE lote_fabricacao LIKE 'DEMO-VAL-%';
-- DELETE FROM public.lote   WHERE codigo_lote     LIKE 'DEMO-VAL-%';
-- COMMIT;
