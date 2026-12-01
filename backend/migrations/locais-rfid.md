# Implantação do cadastro RFID por local

O local físico é gerenciado em **Gerenciamento de lotes**. O pacote aponta para o
local atual. A tabela `lote` guarda o agrupamento de produto e validade que
alimenta FEFO, alertas e relatórios. O cadastro RFID cria ou reutiliza esse
agrupamento internamente.

## Antes da publicação

Em uma cópia do banco, confira as migrations anteriores, as políticas e os
privilégios efetivos e faça o inventário dos dados legados. As consultas a seguir
são somente leitura e podem ser executadas no SQL Editor.

```sql
SELECT tablename, rowsecurity FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN ('lote', 'pacote', 'rfid_etiqueta', 'movimentacao_estoque', 'usuario');

SELECT tablename, policyname, roles, cmd, qual, with_check FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('lote', 'pacote', 'rfid_etiqueta', 'movimentacao_estoque', 'usuario');

SELECT table_name, grantee, privilege_type FROM information_schema.table_privileges
WHERE table_schema = 'public'
  AND table_name IN ('lote', 'pacote', 'rfid_etiqueta', 'movimentacao_estoque', 'usuario');

SELECT nullif(btrim(p.setor), '') AS setor_informado, count(*) AS pacotes,
       count(*) FILTER (WHERE p.quantidade <= 0) AS sem_quantidade_positiva,
       count(*) FILTER (WHERE l.data_validade IS NULL) AS sem_validade
FROM public.pacote p JOIN public.lote l USING (id_lote)
GROUP BY 1 ORDER BY 1;
```

A migration é aditiva para os dados e preserva IDs, setores em texto livre e
movimentações. Cadastre os espaços confirmados e use **Transferir** no inventário
para atribuir a localização dos pacotes legados ativos. O responsável e o horário
da atribuição ficam no histórico. Os dados originais de autoria continuam nas
movimentações disponíveis para consulta.

## Ordem de publicação

1. Em homologação, aplique `20261130_locais_cadastro_rfid.sql` após as migrations
   anteriores e confira a execução das RPCs. Valide o bloqueio para `anon` e
   `authenticated` e o acesso da chave usada pelo servidor.
2. Publique backend e web juntos. A migration revoga a execução da RPC antiga
   de cadastro direto pelo dispositivo. Agende o corte para um período sem
   recebimentos. Em um recuo emergencial para a versão antiga, a RPC antiga
   precisaria recuperar o privilégio explícito de execução para `service_role`.
   Conserve as tabelas novas para preservar os registros já gravados.
3. Atualize o firmware de mão ou de demonstração. Configure `ID_LEITOR_RFID`
   com o ID real cadastrado em `leitor_rfid`. O modo Cadastro envia a captura
   para o site. Consulta e saída continuam usando os mesmos endpoints.
4. Teste no ambiente de homologação o cadastro pelo Operador, duas validades
   no mesmo local, EPC repetido, local inativo, consulta e saída na placa,
   transferência e consulta do histórico por Gerente e Administrador.

## Leitor de mão com menu de cadastro

Aplique `20261130_rfid_cadastros_leitor.sql` depois de
`20261130_locais_cadastro_rfid.sql`. Aplique também
`20261201_rfid_dispositivos_privados.sql` após a migração de validade RFID.
Configure a URL local `http://IP_DO_BACKEND:3000/api/rfid/dispositivo/cadastrar`
no cabeçalho do sketch e emita a credencial individual para o equipamento,
conforme o README. Os IDs na lista do ESP32 devem corresponder aos produtos do banco.

O leitor recebe HTTP 202 quando o envio entra na fila. Na aba **Leitor de mão**
do painel **Cadastro RFID**, selecione o envio, revise o local de armazenamento
e informe a validade antes de confirmar. O lote de dois dígitos é guardado como
lote de fabricação no pacote e no histórico. O agrupamento por validade
continua disponível para controle FEFO.
