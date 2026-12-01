-- Execução única no banco de demonstração. Exclui o catálogo e seu histórico operacional.
-- Requer as migrations de cadastro RFID por local, fila do leitor e validade por produto.
BEGIN;

LOCK TABLE public.produto, public.lote, public.pacote, public.rfid_etiqueta,
  public.movimentacao_estoque, public.historico_cadastro_rfid, public.cadastro_rfid_pendente,
  public.alerta, public.sugestao_reposicao, public.leitura_rfid_raw IN SHARE ROW EXCLUSIVE MODE;

DO $$
BEGIN
  IF (SELECT array_agg(id_produto ORDER BY id_produto) FROM public.produto)
     IS DISTINCT FROM ARRAY[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17] THEN
    RAISE EXCEPTION 'O catálogo não corresponde ao ambiente de demonstração conferido.';
  END IF;
END;
$$;

DELETE FROM public.leitura_rfid_raw AS leitura
WHERE EXISTS (SELECT 1 FROM public.rfid_etiqueta WHERE epc = leitura.epc)
   OR EXISTS (SELECT 1 FROM public.cadastro_rfid_pendente WHERE epc = leitura.epc);
DELETE FROM public.cadastro_rfid_pendente;
DELETE FROM public.historico_cadastro_rfid;
DELETE FROM public.movimentacao_estoque;
DELETE FROM public.rfid_etiqueta;
DELETE FROM public.alerta;
DELETE FROM public.sugestao_reposicao;
DELETE FROM public.pacote;
DELETE FROM public.lote;
DELETE FROM public.produto;

INSERT INTO public.produto (id_produto, nome, descricao, estoque_minimo, prazo_validade_dias, fonte_validade)
OVERRIDING SYSTEM VALUE
VALUES
  (101, 'Pão Francês Congelado', 'Referência de demonstração: Paulispan, diurno 80 g, a −18 °C.', 0, 90, 'https://paulispan.com.br/pao-frances-diurno-80g/'),
  (102, 'Pão de Queijo Cru Congelado', 'Referência de demonstração: Paulispan, 90 g, a −12 °C.', 0, 120, 'https://paulispan.com.br/pao-de-queijo-90g/'),
  (103, 'Biscoito Amanteigado', 'Referência de demonstração: amanteigado tradicional da Aldeia da Serra.', 0, 90, 'https://www.aldeiadaserrabiscoitos.com.br/produtos/amanteigado-tradicional/'),
  (104, 'Pão de Leite Embalado', 'Referência de demonstração: Alex Pães, saco de polipropileno, local seco e arejado.', 0, 14, 'https://alexpaes.com.br/linha-de-assados/'),
  (105, 'Pão de Hambúrguer Embalado', 'Referência de demonstração: Alex Pães, saco de polipropileno, local seco e arejado.', 0, 14, 'https://alexpaes.com.br/linha-de-assados/'),
  (106, 'Bisnaguinha Embalada', 'Referência de demonstração: Alex Pães, saco de polipropileno, local seco e arejado.', 0, 14, 'https://alexpaes.com.br/linha-de-assados/'),
  (107, 'Pão de Hot Dog Embalado', 'Referência de demonstração: Alex Pães, saco de polipropileno, local seco e arejado.', 0, 14, 'https://alexpaes.com.br/linha-de-assados/');

ALTER TABLE public.produto ALTER COLUMN id_produto RESTART WITH 108;

COMMIT;
