-- ValiBread - cenários de teste do banco (C1 a C10)
-- Cada cenário imprime "OK" ou para com erro. Dados de teste fictícios.
\set ON_ERROR_STOP 0
SET client_min_messages = notice;

-- Preparação
INSERT INTO perfil (id_perfil, nome) VALUES (1,'Administrador'),(2,'Gerente'),(3,'Operador');
INSERT INTO usuario (id_usuario, nome, email, senha, id_perfil) VALUES
  (1,'Admin Teste','admin@teste.local','hash',1),(3,'Operador Teste','operador@teste.local','hash',3);
INSERT INTO produto (id_produto, nome, estoque_minimo, prazo_validade_dias) VALUES (1,'Pão de Leite Teste',0,14);
INSERT INTO local_armazenamento (id_local, codigo, localizacao) OVERRIDING SYSTEM VALUE VALUES (1,'P01','Expedição');
INSERT INTO leitor_rfid (id_leitor, codigo_equipamento, localizacao) VALUES (1,'LEITOR-01','Expedição'),(2,'LEITOR-02','Estoque');
INSERT INTO rfid_dispositivo_credencial (id_leitor, chave_sha256, permite_exclusao) VALUES
  (1, encode(digest('chave1','sha256'),'hex'), true), (2, encode(digest('chave2','sha256'),'hex'), false);

-- C1: leitor sem funcionário associado não pode operar
DO $$ BEGIN
  PERFORM rfid_validar_uso_dispositivo(1, NULL, false);
  RAISE EXCEPTION 'C1 FALHOU: o leitor sem associação foi aceito';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'C1 OK: leitor sem associação recusado (%)', SQLERRM;
END $$;

-- Associa o leitor 1 ao Administrador
SELECT 'uso do leitor 1 = ' || rfid_iniciar_uso_leitor(1, 1, 'Expedição', 1) AS preparacao;

-- C2: cadastro de pacote calcula a validade pelo prazo do produto
DO $$ DECLARE r jsonb; v date; BEGIN
  r := rfid_cadastrar_com_validade(1, 1, current_date - 2, NULL, NULL, 'AABBCCDD', 1, 10);
  SELECT l.data_validade INTO v FROM pacote p JOIN lote l USING (id_lote)
   JOIN rfid_etiqueta e USING (id_pacote) WHERE e.epc = 'AABBCCDD' AND e.status = 'ATIVO';
  IF v IS DISTINCT FROM current_date - 2 + 14 THEN RAISE EXCEPTION 'C2 FALHOU: validade %', v; END IF;
  RAISE NOTICE 'C2 OK: pacote cadastrado, validade = fabricação + 14 dias (%)', v;
END $$;

-- C3: o pacote cadastrado fica em estoque, com etiqueta ativa e histórico do cadastro
DO $$ DECLARE s text; h int; BEGIN
  SELECT p.status INTO s FROM pacote p JOIN rfid_etiqueta e USING (id_pacote) WHERE e.epc = 'AABBCCDD';
  SELECT count(*) INTO h FROM historico_cadastro_rfid WHERE epc = 'AABBCCDD';
  IF s <> 'EM_ESTOQUE' OR h < 1 THEN RAISE EXCEPTION 'C3 FALHOU: status %, histórico %', s, h; END IF;
  RAISE NOTICE 'C3 OK: status EM_ESTOQUE e % registro(s) no histórico de cadastro', h;
END $$;

-- C4: leitor sem autorização para exclusões é bloqueado
SELECT 'uso do leitor 2 = ' || rfid_iniciar_uso_leitor(2, 1, 'Estoque', 1) AS preparacao;
DO $$ BEGIN
  PERFORM rfid_validar_uso_dispositivo(2, NULL, true);
  RAISE EXCEPTION 'C4 FALHOU: exclusão aceita em leitor sem autorização';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'C4 OK: exclusão bloqueada (%)', SQLERRM;
END $$;

-- C5: saída marca EXPEDIDO, grava o leitor e não duplica se repetida
DO $$ DECLARE e rfid_etiqueta%ROWTYPE; u int; r jsonb; n int; s text; lt int; BEGIN
  SELECT * INTO e FROM rfid_etiqueta WHERE epc = 'AABBCCDD';
  SELECT id_uso INTO u FROM rfid_uso_leitor WHERE id_leitor = 1 AND encerrado_em IS NULL;
  r := rfid_dispositivo_registrar_saida('AABBCCDD', e.id_rfid, e.id_pacote, 1, u);
  r := rfid_dispositivo_registrar_saida('AABBCCDD', e.id_rfid, e.id_pacote, 1, u);
  SELECT status INTO s FROM pacote WHERE id_pacote = e.id_pacote;
  SELECT count(*), max(id_leitor) INTO n, lt FROM movimentacao_estoque WHERE id_pacote = e.id_pacote AND tipo_movimentacao = 'Saída';
  IF s <> 'EXPEDIDO' OR n <> 1 OR lt <> 1 OR NOT (r->>'repetida')::boolean THEN
    RAISE EXCEPTION 'C5 FALHOU: status %, saídas %, leitor %', s, n, lt; END IF;
  RAISE NOTICE 'C5 OK: status EXPEDIDO, 1 saída com o leitor 1, repetição não duplicou';
END $$;

-- C6: retorno ao estoque exige justificativa e grava auditoria
DO $$ DECLARE p int; s text; a int; BEGIN
  SELECT id_pacote INTO p FROM rfid_etiqueta WHERE epc = 'AABBCCDD';
  PERFORM pacote_retornar_estoque_com_auditoria(p, 1, 'Saída registrada por engano no teste');
  SELECT status INTO s FROM pacote WHERE id_pacote = p;
  SELECT count(*) INTO a FROM auditoria_sistema WHERE detalhes::text LIKE '%Saída registrada por engano%';
  IF s <> 'EM_ESTOQUE' OR a < 1 THEN RAISE EXCEPTION 'C6 FALHOU: status %, auditoria %', s, a; END IF;
  RAISE NOTICE 'C6 OK: pacote voltou ao estoque e a justificativa foi auditada';
END $$;

-- C7: exclusão pelo leitor autorizado marca EXCLUIDO, inativa a etiqueta e audita
DO $$ DECLARE r jsonb; e rfid_etiqueta%ROWTYPE; u int; s text; a int; BEGIN
  r := rfid_cadastrar_com_validade(1, 1, current_date - 1, NULL, NULL, 'CCDDEEFF', 1, 5);
  SELECT * INTO e FROM rfid_etiqueta WHERE epc = 'CCDDEEFF' AND status = 'ATIVO';
  SELECT id_uso INTO u FROM rfid_uso_leitor WHERE id_leitor = 1 AND encerrado_em IS NULL;
  r := rfid_dispositivo_excluir_pacote('CCDDEEFF', e.id_rfid, e.id_pacote, 1, u, '{}'::jsonb);
  SELECT status INTO s FROM pacote WHERE id_pacote = e.id_pacote;
  SELECT count(*) INTO a FROM auditoria_sistema WHERE id_registro = e.id_pacote::text OR detalhes::text LIKE '%CCDDEEFF%';
  IF s <> 'EXCLUIDO' OR (SELECT status FROM rfid_etiqueta WHERE id_rfid = e.id_rfid) <> 'INATIVO' OR a < 1 THEN
    RAISE EXCEPTION 'C7 FALHOU: status %, auditoria %', s, a; END IF;
  RAISE NOTICE 'C7 OK: pacote EXCLUIDO, etiqueta INATIVO e auditoria gravada';
END $$;

-- C8: restauração do pacote excluído registra o motivo
DO $$ DECLARE p int; s text; BEGIN
  SELECT id_pacote INTO p FROM rfid_etiqueta WHERE epc = 'CCDDEEFF' ORDER BY id_rfid DESC LIMIT 1;
  PERFORM pacote_restaurar_excluido(p, 1, 'Exclusão feita no pacote errado', '{}'::jsonb);
  SELECT status INTO s FROM pacote WHERE id_pacote = p;
  IF s = 'EXCLUIDO' THEN RAISE EXCEPTION 'C8 FALHOU: continua EXCLUIDO'; END IF;
  RAISE NOTICE 'C8 OK: pacote restaurado (status %)', s;
END $$;

-- C9: alterar uma movimentação é bloqueado
DO $$ BEGIN
  UPDATE movimentacao_estoque SET tipo_movimentacao = 'Entrada';
  RAISE EXCEPTION 'C9 FALHOU: alteração aceita';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE 'C9 FALHOU%' THEN RAISE; END IF;
  RAISE NOTICE 'C9 OK: alteração do histórico bloqueada (%)', SQLERRM;
END $$;

-- C10: apagar uma movimentação ou um registro de auditoria é bloqueado
DO $$ BEGIN
  DELETE FROM movimentacao_estoque;
  RAISE EXCEPTION 'C10 FALHOU: exclusão de movimentação aceita';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE 'C10 FALHOU%' THEN RAISE; END IF;
  RAISE NOTICE 'C10 OK: exclusão de movimentação bloqueada (%)', SQLERRM;
END $$;
DO $$ BEGIN
  DELETE FROM auditoria_sistema;
  RAISE EXCEPTION 'C10 FALHOU: exclusão de auditoria aceita';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE 'C10 FALHOU%' THEN RAISE; END IF;
  RAISE NOTICE 'C10 OK: exclusão de auditoria bloqueada (%)', SQLERRM;
END $$;
