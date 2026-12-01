# 🍞 ValiBread — Sistema Inteligente de Gestão de Estoque RFID

![Status do Projeto](https://img.shields.io/badge/Status-Em%20Desenvolvimento-green)
![Licença](https://img.shields.io/badge/License-MIT-blue)

## 📖 Sobre o Projeto

O **ValiBread** é um sistema inteligente de gestão de estoque desenvolvido para a **TRES IRMÃOS INDÚSTRIA E COMÉRCIO DE PÃES LTDA**. O objetivo é solucionar desafios de organização, controle de validade e logística utilizando **RFID (Identificação por Radiofrequência)** combinado com um ecossistema de software moderno.

O sistema rastreia produtos de panificação desde a saída da linha de produção até a expedição, automatizando o inventário e fornecendo dados para tomada de decisão gerencial.

---

## 🚀 Funcionalidades Principais

- **Rastreabilidade Automatizada (RFID):** Registro de entrada/saída via portais de leitura RFID.
- **Controle de Validade (FEFO):** Monitoramento automático de datas, priorizando a expedição de produtos mais próximos ao vencimento.
- **Dashboard em Tempo Real:** Visualização centralizada de volume, localização e giro dos itens.
- **Assistente Virtual (Chatbot):** Consultas de estoque, indicadores e alertas em tempo real via WebSocket.
- **Alertas Automáticos:** Notificações e sugestões de reposição com base no fluxo de saídas.
- **Gestão Administrativa:** CRUD de Lotes, Pacotes, Usuários, Relatórios e Documentos exportáveis.

---

## 🛠️ Tecnologias Utilizadas

| Camada | Tecnologia |
|---|---|
| Backend | Node.js, Express 5, Supabase JS |
| Frontend Web | React 18, TypeScript, Vite, TailwindCSS, Shadcn UI |
| Banco de Dados | Supabase (PostgreSQL) + Supabase Storage |
| IoT / Hardware | Leitores RFID (ESP32 ou gateway compatível) |
| Autenticação | JWT (usuários) + API Key estática (hardware) |

---

## ⚙️ Como Executar o Projeto

### Pré-requisitos
- [Node.js](https://nodejs.org/) v18+
- [Git](https://git-scm.com/)
- Uma conta no [Supabase](https://supabase.com/)

### Instalação

```bash
# 1. Clone o repositório
git clone https://github.com/duwalace/ValiBread.git
cd ValiBread

# 2. Instale todas as dependências (web, backend e chatbot)
npm run install:all

# 3. Configure as variáveis de ambiente
cp backend/.env.example backend/.env
# Preencha SUPABASE_URL, SUPABASE_KEY e JWT_SECRET no arquivo local

# 4. Execute a stack completa (1 único terminal)
npm start
```

O comando `npm start` na raiz inicia **simultaneamente**:
- `[WEB]` Frontend React em `http://localhost:8080`
- `[BACKEND]` API Express em `http://localhost:3000`
- `[CHATBOT]` Servidor WebSocket em `http://localhost:3002`

O assistente usa a `JWT_SECRET` do backend e aceita contas ativas dos perfis Administrador e Gerente. Em HTTP, o navegador se conecta ao hostname da página na porta `3002`. Para trocar a porta, defina `CHATBOT_PORT` no backend e ajuste `VITE_CHATBOT_URL` no frontend. Em HTTPS, encaminhe `/socket.io/` ao serviço do chatbot com suporte a WebSocket ou configure `VITE_CHATBOT_URL` com a origem HTTPS do serviço.

As planilhas do chatbot e os relatórios Excel e PDF do dashboard usam o bucket privado `chatbot_exports` do Supabase Storage. Ao preparar um novo ambiente, crie o bucket como privado e aplique a [migração de acesso ao armazenamento](backend/migrations/20261201_chatbot_exports_privados.sql). O backend entrega um arquivo somente à conta ativa que o gerou e tem acesso a **Documentos Gerados**. Arquivos históricos de outro ambiente exigem recuperar o objeto original no bucket atual com o mesmo nome.

## Hospedagem da apresentação

### Supabase

- A apresentação usa o projeto real do Supabase, que já contém o catálogo. Confira a data do último backup. Os arquivos importantes do Storage precisam de uma cópia separada. [Backups do Supabase](https://supabase.com/docs/guides/platform/backups)
- Use o projeto separado de homologação para testar cadastros, movimentações, exclusões e leituras que criam registros. Configure contas, produtos e credenciais RFID próprios para os testes.
- Se for montar outro ambiente de testes, restaure somente a estrutura `public` e aplique as migrações que faltarem. Crie o bucket privado `chatbot_exports` e aplique `20261201_chatbot_exports_privados.sql`, pois a política de `storage` fica fora de um dump de `public`.

### Render

Use o [Blueprint](render.yaml) na raiz do repositório privado. Ele cria dois serviços Web, com uma instância por serviço, Node.js 24 e a mesma `JWT_SECRET` aleatória gerada pelo Render. Ambos respondem em `/health` usando o `PORT` fornecido pela plataforma.

Em cada serviço, informe `SUPABASE_URL` e `SUPABASE_KEY` **do projeto real** para a apresentação. Configure `WEB_ALLOWED_ORIGINS` com a origem HTTPS estável da Vercel nos dois serviços. Se o domínio mudar, atualize essa variável. O cadastro público fica fechado.

O Blueprint usa instâncias gratuitas, sujeitas à suspensão por inatividade. Antes da apresentação, abra `/health` de cada serviço e aguarde `200`. Valide a identificação do IP do cliente pelo proxy com `TRUST_PROXY_HOPS=1` e mantenha uma instância por serviço, pois os limites e a entrega WebSocket dependem da memória do processo. [WebSockets no Render](https://render.com/docs/websocket) · [Limites do Render Free](https://render.com/docs/free)

### Vercel

Defina `web` como **Root Directory**, Vite como framework e Node.js 24 como versão. O [arquivo de configuração](web/vercel.json) usa o lockfile, gera `dist` e trata URLs diretas como `/admin/cadastro-rfid`. Configure `VITE_API_URL` e `VITE_CHATBOT_URL` com as duas origens HTTPS do Render, sem barra final. As variáveis `VITE_*` são públicas. Guarde as chaves do Supabase e o segredo JWT no Render. [Vite na Vercel](https://vercel.com/docs/frameworks/frontend/vite)

No domínio da apresentação, confira login, acesso direto a `/admin/cadastro-rfid`, dashboard e chatbot. Faça os testes que geram documentos ou gravam cadastros, movimentações ou leituras em uma instância conectada à homologação. Para testar RFID, confirme a entrega à conta vinculada e verifique que uma segunda sessão sem vínculo fica sem a leitura.

## Perfis de acesso

| Responsabilidade | Operador | Gerente | Administrador |
| --- | --- | --- | --- |
| Consultar estoque, cadastrar etiquetas RFID e revisar os próprios cadastros | Sim | Sim | Sim |
| Administrar produtos, lotes e locais, transferir pacotes e alterar o status de pacotes e etiquetas | — | Sim | Sim |
| Consultar painel de gestão, históricos operacionais, relatórios e assistente | — | Sim | Sim |
| Excluir produtos, lotes, pacotes, etiquetas e alertas do sistema | — | — | Sim |
| Administrar contas e perfis e acessar a auditoria e a supervisão administrativa | — | — | Sim |

Descartar um envio pendente do leitor faz parte do recebimento. A exclusão de um registro já cadastrado exige Administrador e respeita as validações do registro. A API verifica o perfil atual no banco, inclusive em sessões abertas antes de uma alteração de perfil.

Para habilitar o retorno de pacotes ao estoque com justificativa, aplique a [migração de auditoria](backend/migrations/20261201_auditoria_retorno_estoque.sql) no Supabase antes de atualizar a aplicação. Ela depende das migrações de auditoria e de status transacional do pacote. O retorno registra a movimentação e o evento de auditoria na mesma transação.

O painel **Supervisão administrativa** reúne atividade dos gerentes, operações críticas e falhas de servidor registradas nas rotas auditadas nos últimos 7, 30 ou 90 dias. O estado dos leitores é calculado na hora da consulta a partir da última comunicação registrada.

## Segurança da API e das contas

- Configure `WEB_ALLOWED_ORIGINS` no backend e no chatbot com as origens web exatas, separadas por vírgula. Em produção, os dois serviços exigem origens HTTPS. No desenvolvimento, o padrão aceita `http://localhost:8080` e `http://127.0.0.1:8080`.
- Use uma `JWT_SECRET` aleatória de pelo menos 32 bytes nos serviços em produção. A API web, o Socket.IO do RFID e o chatbot exigem sessão válida. Cada conexão RFID entra na sala do usuário autenticado.
- O cadastro público fica fechado em produção por padrão. Nesse modo, o Administrador cria as contas em **Gestão de Usuários**. `PUBLIC_SIGNUP_ENABLED` altera essa regra no backend.
- Os limites por IP são de 20 tentativas de login em 15 minutos, 5 inscrições por hora e 300 requisições de hardware RFID por minuto. O contador fica em memória numa instância. Valide `TRUST_PROXY_HOPS` na hospedagem antes de abrir o tráfego.
- Aplique a [migração de segurança da Data API](backend/migrations/20261201_seguranca_data_api.sql) no Supabase. Ela bloqueia o acesso direto dos papéis `anon` e `authenticated` às tabelas e funções do ValiBread e mantém as permissões existentes da conta de serviço.

---

## 📡 Integração com Hardware RFID

### Como funciona

Cada ESP32 usa um ID de equipamento e uma chave aleatória própria. O Supabase guarda o hash da chave e o vínculo do leitor com uma conta ativa. A API verifica a credencial em todas as rotas dos dispositivos, inclusive o heartbeat.

- Na **Leitura avulsa**, o EPC chega por WebSocket à sessão da conta vinculada.
- No **Leitor de mão**, o envio fica na fila dessa conta até confirmação ou descarte. A fila atualiza por WebSocket e continua consultando a API periodicamente.
- Mudar o responsável redireciona as leituras futuras. Leituras e envios anteriores preservam o responsável gravado no recebimento.

### Endpoint de Leitura

```
POST /api/rfid/leitura
```

**Cabeçalhos obrigatórios**
```
X-Reader-Id: <ID deste equipamento>
X-Api-Key: <chave individual no cabeçalho local deste equipamento>
```

**Body JSON:**
```json
{
  "epc": "E2000017220101181390E9FB",
  "id_leitor": 1,
  "rssi": -65
}
```

**Resposta de sucesso (`200`):**
```json
{
  "mensagem": "Leitura processada com sucesso.",
  "leitura_raw": { "id_leitura": 42, "epc": "...", "data_hora": "..." },
  "etiqueta": { "id_rfid": 5, "id_pacote": 12, "status": "ATIVO" },
  "movimentacao": { "id_movimentacao": 88, "tipo_movimentacao": "Saída", "data_hora": "..." },
  "alertas": [],
  "avisos": []
}
```

**Resposta quando EPC não está cadastrado (`200` com aviso):**
```json
{
  "leitura_raw": { ... },
  "etiqueta": null,
  "movimentacao": null,
  "alertas": [],
  "avisos": ["EPC E200... não encontrado no cadastro de etiquetas."]
}
```

### Fluxo automático na leitura

1. A leitura bruta é gravada em `leitura_rfid_raw` (sempre).
2. O sistema busca o EPC em `rfid_etiqueta`.
3. Determina o **tipo de movimentação** pelo campo `tipo_operacao` do leitor (`Entrada`, `Saída` ou `Transferência`).
4. Atualiza o `status` do pacote (`EM_ESTOQUE`, `EXPEDIDO`).
5. Registra a movimentação em `movimentacao_estoque`.
6. Dispara verificações de alerta de validade e estoque mínimo.

### Configurar `tipo_operacao` de um leitor

Ao cadastrar ou atualizar um leitor via API, defina `tipo_operacao`:

```bash
# Criar leitor de entrada (doca de recebimento)
POST /api/rfid/leitor
Authorization: Bearer <token_jwt>
{
  "codigo_equipamento": "RFID-RECV-01",
  "localizacao": "Doca de Recebimento",
  "tipo_operacao": "Entrada"
}

# Criar leitor de saída (doca de expedição)
POST /api/rfid/leitor
{
  "codigo_equipamento": "RFID-EXPE-01",
  "localizacao": "Doca de Expedição",
  "tipo_operacao": "Saída"
}
```

Valores aceitos para `tipo_operacao`: `"Entrada"` | `"Saída"` | `"Transferência"`

### Provisionar os leitores

1. Aplique a [migração de leitores privados](backend/migrations/20261201_rfid_dispositivos_privados.sql) no Supabase após as migrações da fila e da validade RFID. Separe um cadastro de equipamento ativo para cada ESP32.
2. Identifique o ID da conta ativa responsável pelo cadastro. Dentro da pasta `backend`, emita uma chave para cada equipamento.

   ```powershell
   npm run rfid:credencial -- emitir ID_LEITOR ID_USUARIO avulso
   npm run rfid:credencial -- emitir ID_LEITOR ID_USUARIO mao
   ```

3. Grave cada firmware com o cabeçalho local correspondente. Ao testar, abra **Cadastro RFID** com a conta vinculada ao leitor. Cada execução de `emitir` substitui a chave daquele equipamento. Para bloquear a chave, execute `npm run rfid:credencial -- revogar ID_LEITOR`.

O provisionamento usa as credenciais do backend e grava a chave diretamente no arquivo ignorado pelo Git. Mantenha o utilitário em um ambiente administrativo. A versão nova da API exige os dois cabeçalhos em todas as rotas dos leitores.

Envios e leituras anteriores à migração permanecem no banco. Um rascunho legado sem responsável fica fora da fila. Após verificar sua origem, um administrador com acesso ao SQL Editor pode preencher `id_leitor` e `id_responsavel` no registro específico de `cadastro_rfid_pendente`. O EPC fica reservado até confirmar ou descartar esse envio.

### Configuração local dos leitores

| Leitor | Modelo | Arquivo local ignorado pelo Git |
| --- | --- | --- |
| De mão | [valibread_leitor_mao.local.h.example](esp32/valibread_leitor_mao.local.h.example) | `valibread_leitor_mao.local.h` |
| Avulso | [valibread_demo_auto.local.h.example](esp32/valibread_demo_auto/valibread_demo_auto.local.h.example) | `valibread_demo_auto.local.h` |

Copie o modelo para o nome local indicado e mantenha o cabeçalho junto ao arquivo `.ino` correspondente. Preencha o nome da rede, a senha e o endereço do backend na rede local. O comando de emissão preenche `ID_LEITOR_RFID` e `RFID_API_KEY`. Ao abrir o leitor de mão no Arduino IDE, coloque o `.ino` e o cabeçalho na pasta `valibread_leitor_mao`. Os endereços dos modelos são reservados para documentação.

Os arquivos `.env`, os cabeçalhos `.local.h` e as planilhas geradas pelo chatbot ficam fora do Git. Use valores separados para credenciais de teste e de produção. Se houver exposição, coordene a troca da senha Wi-Fi no roteador e a troca da chave RFID com a atualização dos leitores. Remover um valor do arquivo atual não o revoga.

### Script SQL — Migração `tipo_operacao`

Se já possui leitores cadastrados no banco, execute o arquivo `db/04_rfid_tipo_operacao.sql` no SQL Editor do Supabase para adicionar a coluna `tipo_operacao` à tabela `leitor_rfid`.

---

## 📁 Estrutura de Pastas

```
ValiBread/
├── backend/          # API Express (Node.js)
│   ├── src/
│   │   ├── controllers/
│   │   ├── middlewares/  # authMiddleware.js, rfidApiKeyMiddleware.js
│   │   ├── models/
│   │   ├── routes/
│   │   └── services/     # rfidService.js — lógica de negócio RFID
│   └── .env.example
├── chatbot/          # Servidor WebSocket (Socket.IO)
├── db/               # Scripts SQL de migração
├── web/              # Frontend React/TypeScript
└── package.json      # Scripts raiz (npm start, npm run install:all)
```

---

## 📈 Impacto e Benefícios Esperados

- Redução expressiva de erros operacionais e retrabalhos manuais.
- Diminuição de perdas por vencimento com rastreamento FEFO automatizado.
- Gestão estratégica baseada em dados reais e atualizados em tempo real.
- Conformidade com normas sanitárias de rastreabilidade de alimentos.
