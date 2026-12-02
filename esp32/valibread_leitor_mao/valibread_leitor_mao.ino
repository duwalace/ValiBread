/**
 * ValiBread - leitor de mão para cadastro, consulta, saída e exclusão lógica RFID.
 * Versão final do leitor com botões físicos (CIMA, BAIXO, GATILHO).
 * Placa: ESP32 DevKit C V4.
 *
 * RC522 (SPI): CS GPIO 5, SCK 18, MOSI 23, MISO 19, RST 27; alimente com 3,3 V.
 * LCD 16x2 (LiquidCrystal_I2C): SDA GPIO 21, SCL 22, endereço 0x27.
 * Botões: CIMA 26, BAIXO 25, GATILHO 33. Ligue cada botão entre o GPIO e o GND.
 * Todos os componentes devem compartilhar o GND.
 *
 * Bibliotecas: LiquidCrystal_I2C, MFRC522 e ArduinoJson 7.
 * O cadastro aguarda confirmação no painel. Saída e exclusão são confirmadas no leitor.
 *
 * Cada leitor tem identificação e chave próprias (ID_LEITOR_RFID e RFID_API_KEY no .local.h),
 * geradas na página Leitores RFID. Cadastro, saída e exclusão só funcionam quando o leitor
 * está associado a um funcionário e a um setor. A exclusão também exige que o leitor tenha
 * autorização de exclusão e que o funcionário seja Administrador ou Gerente. O backend
 * revalida tudo; o LCD só mostra o motivo da recusa.
 */

#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <SPI.h>
#include <MFRC522.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <time.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>
#include <freertos/semphr.h>
#include <freertos/queue.h>

#include "valibread_leitor_mao.local.h"

#ifndef VALIBREAD_API_CA_PEM
#define VALIBREAD_API_CA_PEM ""
#endif

struct Produto {
  int id;
  const char* nome;
};

// IDs do catálogo de demonstração do ValiBread e nomes abreviados para o LCD.
constexpr Produto PRODUTOS[] = {
  {101, "Frances Cong."},
  {102, "Queijo Cong."},
  {103, "Amanteigado"},
  {104, "Pao de Leite"},
  {105, "Pao Hamburguer"},
  {106, "Bisnaguinha"},
  {107, "Pao Hot Dog"},
};
constexpr const char* SETOR_CADASTRO = "Estoque";
constexpr const char* MODOS[] = {"Cadastro", "Leitura", "Saida", "Exclusao"};
constexpr const char* CONFIRMACAO[] = {"Sim", "Nao"};
constexpr const char* CAMPOS_REGISTRO[] = {
  "Produto", "Quantidade", "Setor", "Lote", "Entrada", "Validade", "Situacao", "Tag RFID"
};
constexpr size_t TOTAL_CAMPOS = sizeof(CAMPOS_REGISTRO) / sizeof(CAMPOS_REGISTRO[0]);

constexpr size_t TOTAL_PRODUTOS = sizeof(PRODUTOS) / sizeof(PRODUTOS[0]);
const char* nomesProdutos[TOTAL_PRODUTOS];

constexpr uint8_t COLUNAS_LCD = 16;
constexpr uint8_t ENDERECO_LCD = 0x27;
constexpr uint8_t PINO_SDA = 21;
constexpr uint8_t PINO_SCL = 22;
constexpr uint8_t PINO_CS = 5;
constexpr uint8_t PINO_RST = 27;
constexpr uint8_t PINO_SCK = 18;
constexpr uint8_t PINO_MISO = 19;
constexpr uint8_t PINO_MOSI = 23;

constexpr unsigned long DEBOUNCE_MS = 35;
constexpr unsigned long INTERVALO_RFID_MS = 75;
constexpr unsigned long TIMEOUT_RFID_MS = 20000;
constexpr unsigned long TIMEOUT_WIFI_MS = 12000;
constexpr unsigned long MOSTRAR_ERRO_MS = 3500;
constexpr unsigned long MOSTRAR_RESULTADO_MS = 3000;
constexpr uint8_t TENTATIVAS_OPERACAO = 2;  // o backend reconhece a repetição e não duplica
constexpr uint16_t TIMEOUT_HTTP_MS = 8000;
// HTTPS no Render: a negociação TLS sozinha pode passar de 2 s no ESP32.
constexpr uint16_t TIMEOUT_HEARTBEAT_MS = 8000;
constexpr unsigned long INTERVALO_HEARTBEAT_MS = 15000;
constexpr uint8_t MAX_DIGITOS = 3;
constexpr int PENDENTE = -1;
constexpr int URL_HTTP_INVALIDA = -1000;
constexpr int CA_HTTPS_AUSENTE = -1001;
constexpr int CONEXAO_OCUPADA = -1002;
constexpr unsigned long ESPERA_TRAVA_HTTP_MS = 2UL * TIMEOUT_HEARTBEAT_MS + 2000;
constexpr size_t TAMANHO_MAXIMO_RESPOSTA = 4096;
constexpr size_t TAMANHO_MAXIMO_PAGINA_LOCAIS = 12 * 1024;
constexpr uint8_t LOCAIS_POR_PAGINA = 20;
constexpr unsigned long INTERVALO_TEXTO_LOTE_MS = 1500;
constexpr time_t DATA_MINIMA_TLS = 1577836800;
// Etiqueta aproximada com o leitor no menu: vai para a Leitura Avulsa do site.
constexpr unsigned long INTERVALO_VARREDURA_MENU_MS = 150;
constexpr unsigned long REPETICAO_MESMA_TAG_MS = 5000;
constexpr unsigned long MOSTRAR_AVISO_SITE_MS = 2500;
constexpr unsigned long LIMITE_AVISO_SITE_MS = 30000;
constexpr uint8_t TAMANHO_FILA_SITE = 3;
constexpr size_t TAMANHO_UID_TEXTO = 21;  // até 10 bytes em hexadecimal + '\0'

enum Modo { CADASTRO, LEITURA, SAIDA, EXCLUSAO };
enum Estado {
  MENU_MODOS,
  CAD_PRODUTO,
  CAD_QUANTIDADE,
  CAD_CARREGA_LOCAIS,
  CAD_LOTE,
  AGUARDA_LEITURA,
  CONFIRMA_CADASTRO,
  ENVIA,
  EXIBE_REGISTRO,
  CONFIRMA_OPERACAO,
  ENVIA_OPERACAO,
  FINALIZA,
};

enum EventoBotao { SEM_EVENTO, CIMA, BAIXO, GATILHO };

struct Botao {
  uint8_t pino;
  int leituraBruta = HIGH;
  int leituraEstavel = HIGH;
  unsigned long mudouEm = 0;

  explicit Botao(uint8_t gpio) : pino(gpio) {}

  void iniciar() {
    pinMode(pino, INPUT_PULLUP);
    leituraBruta = leituraEstavel = digitalRead(pino);
    mudouEm = millis();
  }

  // Gera um evento apenas ao pressionar, após estabilizar o contato.
  bool pressionado(unsigned long agora) {
    const int leitura = digitalRead(pino);
    if (leitura != leituraBruta) {
      leituraBruta = leitura;
      mudouEm = agora;
    }
    if (leituraBruta == leituraEstavel || agora - mudouEm < DEBOUNCE_MS) {
      return false;
    }
    leituraEstavel = leituraBruta;
    return leituraEstavel == LOW;
  }
};

struct Cadastro {
  int idProduto = 0;
  int quantidade = 0;
  int idLocal = 0;
};

struct LocalCadastro {
  int id = 0;
  String codigo;
};

struct RegistroRfid {
  int64_t idRfid = 0;
  int64_t idPacote = 0;
  int64_t idUso = 0;
  String campos[TOTAL_CAMPOS];
};

LiquidCrystal_I2C lcd(ENDERECO_LCD, COLUNAS_LCD, 2);
MFRC522 leitor(PINO_CS, PINO_RST);
Botao botaoCima(26);
Botao botaoBaixo(25);
Botao botaoGatilho(33);

Cadastro cadastro;
LocalCadastro locais[LOCAIS_POR_PAGINA];
unsigned int paginaLocais = 0;
int totalLocais = 0;
bool temMaisLocais = false;
unsigned long ultimoTrechoLoteEm = 0;
unsigned int inicioTrechoLote = 0;
RegistroRfid registro;
String codigoFita;
Modo modoAtual = CADASTRO;
Estado estado = MENU_MODOS;
EventoBotao evento = SEM_EVENTO;
unsigned long entradaEm = 0;
unsigned long ultimaLeituraEm = 0;
bool telaNova = true;
bool voltarAposErro = false;
int indiceLista = 0;
size_t campoAtual = 0;
unsigned int inicioCampo = 0;
uint8_t digitos[MAX_DIGITOS] = {};
uint8_t digitoAtual = 0;

// Uma conexão HTTPS por vez: duas sessões TLS simultâneas esgotam a memória do ESP32.
SemaphoreHandle_t travaHttp = nullptr;

// Leituras feitas no menu esperam aqui; a tarefa "rfid-site" envia uma por vez.
struct LeituraSite { char uid[TAMANHO_UID_TEXTO]; };
enum EnvioSite : uint8_t { ENVIO_NENHUM, ENVIO_ANDAMENTO, ENVIO_OK, ENVIO_FALHA };
QueueHandle_t filaSite = nullptr;
volatile uint8_t estadoEnvioSite = ENVIO_NENHUM;  // escrito pela tarefa, lido pelo loop (só o loop usa o LCD)
bool avisoSiteAtivo = false;
uint8_t avisoSiteMostrado = ENVIO_NENHUM;
unsigned long avisoSiteEm = 0;
unsigned long avisoSiteFinalEm = 0;
unsigned long ultimaVarreduraMenuEm = 0;
String ultimoUidMenu;
unsigned long ultimoUidMenuEm = 0;

void mudarEstado(Estado destino);
EventoBotao lerBotoes(unsigned long agora);
bool aguardaRelogioHttps();

// Preenche o restante da linha com espaços e limita a escrita a 16 colunas.
void escreverLinha(uint8_t linha, const char* texto) {
  lcd.setCursor(0, linha);
  uint8_t coluna = 0;
  for (; coluna < COLUNAS_LCD && texto[coluna] != '\0'; ++coluna) {
    lcd.write(static_cast<uint8_t>(texto[coluna]));
  }
  for (; coluna < COLUNAS_LCD; ++coluna) {
    lcd.write(' ');
  }
}

void exibirTela(const char* titulo, const char* texto) {
  lcd.noBlink();
  lcd.noCursor();
  escreverLinha(0, titulo);
  escreverLinha(1, texto);
}

EventoBotao lerBotoes(unsigned long agora) {
  const bool cima = botaoCima.pressionado(agora);
  const bool baixo = botaoBaixo.pressionado(agora);
  const bool gatilho = botaoGatilho.pressionado(agora);
  if (gatilho) return GATILHO;
  if (cima) return CIMA;
  if (baixo) return BAIXO;
  return SEM_EVENTO;
}

void mudarEstado(Estado destino) {
  estado = destino;
  entradaEm = millis();
  telaNova = true;
  // A confirmação abre sempre em "Nao", inclusive após consultar a mesma tag.
  indiceLista = (destino == CONFIRMA_CADASTRO || destino == CONFIRMA_OPERACAO) ? 1 : 0;
  digitoAtual = 0;
  for (uint8_t& digito : digitos) digito = 0;
  if (destino == MENU_MODOS) {
    cadastro = Cadastro{};
    paginaLocais = 0;
    registro = RegistroRfid{};
    codigoFita = "";
  }
  if (destino == CAD_CARREGA_LOCAIS || destino == MENU_MODOS) {
    for (LocalCadastro& local : locais) local = LocalCadastro{};
    totalLocais = 0;
    temMaisLocais = false;
  }
  if (destino == EXIBE_REGISTRO) {
    campoAtual = 0;
    inicioCampo = 0;
  }
}

// Chame a cada iteração. Retorna PENDENTE até o gatilho confirmar o índice.
int selecionarDeLista(const char* titulo, const char* const opcoes[], int total) {
  if (total <= 0) return PENDENTE;

  if (evento == CIMA) {
    indiceLista = indiceLista == 0 ? total - 1 : indiceLista - 1;
  } else if (evento == BAIXO) {
    indiceLista = indiceLista == total - 1 ? 0 : indiceLista + 1;
  }
  if (telaNova || evento == CIMA || evento == BAIXO) {
    exibirTela(titulo, opcoes[indiceLista]);
    telaNova = false;
  }
  return evento == GATILHO ? indiceLista : PENDENTE;
}

// Edita de 1 a 3 dígitos. Retorna PENDENTE até a confirmação do último.
int selecionarNumero(const char* titulo, uint8_t totalDigitos) {
  if (totalDigitos == 0 || totalDigitos > MAX_DIGITOS) return PENDENTE;

  if (evento == CIMA) {
    digitos[digitoAtual] = (digitos[digitoAtual] + 1) % 10;
  } else if (evento == BAIXO) {
    digitos[digitoAtual] = (digitos[digitoAtual] + 9) % 10;
  } else if (evento == GATILHO) {
    ++digitoAtual;
    if (digitoAtual == totalDigitos) {
      int valor = 0;
      for (uint8_t i = 0; i < totalDigitos; ++i) valor = valor * 10 + digitos[i];
      return valor;
    }
  }

  if (telaNova || evento != SEM_EVENTO) {
    char numero[MAX_DIGITOS + 1] = {};
    for (uint8_t i = 0; i < totalDigitos; ++i) numero[i] = '0' + digitos[i];
    exibirTela(titulo, numero);
    lcd.setCursor(digitoAtual, 1);
    lcd.blink();
    telaNova = false;
  }
  return PENDENTE;
}

// Procura uma etiqueta no campo. Usa WUPA, e não REQA (PICC_IsNewCardPresent), porque a etiqueta
// lida na operação anterior fica em HALT e só responde a WUPA enquanto não sair do campo.
// Assim a mesma etiqueta pode ser usada em operações seguidas sem afastar e aproximar.
bool detectarEtiqueta() {
  byte atqa[2];
  byte tamanho = sizeof(atqa);
  leitor.PCD_WriteRegister(MFRC522::TxModeReg, 0x00);
  leitor.PCD_WriteRegister(MFRC522::RxModeReg, 0x00);
  leitor.PCD_WriteRegister(MFRC522::ModWidthReg, 0x26);
  const MFRC522::StatusCode status = leitor.PICC_WakeupA(atqa, &tamanho);
  return status == MFRC522::STATUS_OK || status == MFRC522::STATUS_COLLISION;
}

// Lê o UID da etiqueta que respondeu e a coloca em HALT.
bool lerUidAtual(String& destino) {
  if (!leitor.PICC_ReadCardSerial()) return false;
  constexpr char HEXADECIMAL[] = "0123456789ABCDEF";
  char codigo[2 * sizeof(leitor.uid.uidByte) + 1] = {};
  const byte tamanho = leitor.uid.size;
  const bool uidValido = tamanho == 4 || tamanho == 7 || tamanho == 10;
  if (uidValido) {
    for (byte i = 0; i < tamanho; ++i) {
      const byte valor = leitor.uid.uidByte[i];
      codigo[2 * i] = HEXADECIMAL[valor >> 4];
      codigo[2 * i + 1] = HEXADECIMAL[valor & 0x0F];
    }
  }
  leitor.PICC_HaltA();
  leitor.PCD_StopCrypto1();
  if (!uidValido) return false;
  destino = codigo;
  return true;
}

bool lerCodigoFita() {
  if (!detectarEtiqueta() || !lerUidAtual(codigoFita)) return false;
  Serial.print("[RFID] UID capturado: ");
  Serial.println(codigoFita);
  return true;
}

// Mostra o resultado e volta sozinho ao menu. O gatilho volta na hora.
void finalizar(const char* mensagem, const char* detalhe, bool erro) {
  Serial.printf("[LCD] %s / %s\n", mensagem, detalhe);
  mudarEstado(FINALIZA);
  voltarAposErro = erro;
  exibirTela(mensagem, detalhe);
}

// Código de recusa enviado pela API (ex.: SEM_ASSOCIACAO). Vazio se não houver.
String lerCodigoRecusa(const String& resposta) {
  if (resposta.isEmpty()) return "";
  JsonDocument documento;
  if (deserializeJson(documento, resposta)) return "";
  const char* codigo = documento["codigo"].as<const char*>();
  const char* mensagem = documento["erro"].as<const char*>();
  if (mensagem) Serial.printf("[API] %s\n", mensagem);
  return codigo ? String(codigo) : String("");
}

// Traduz o código da API para duas linhas de 16 colunas. Retorna false se não conhecer.
bool exibirRecusa(const String& codigo) {
  struct Recusa { const char* codigo; const char* titulo; const char* detalhe; };
  static constexpr Recusa RECUSAS[] = {
    {"SEM_ASSOCIACAO", "Sem associacao", "Fale c/ gerente"},
    {"ASSOCIACAO_ALTERADA", "Associacao mudou", "Leia a fita"},
    {"FUNCIONARIO_INATIVO", "Func. inativo", "Fale c/ gerente"},
    {"SEM_PERMISSAO", "Sem permissao", "So gerente/admin"},
    {"EXCLUSAO_NAO_PERMITIDA", "Exclusao bloq.", "Leitor sem aut."},
    {"LEITOR_INATIVO", "Leitor inativo", "Fale c/ admin"},
    {"JA_EXCLUIDO", "Ja excluido", "Nada a fazer"},
    {"FORA_DO_ESTOQUE", "Fora do estoque", "Acao bloqueada"},
    {"REGISTRO_ALTERADO", "Registro mudou", "Leia a fita"},
    {"ETIQUETA_INATIVA", "Tag inativa", "Veja o painel"},
    {"TAG_SEM_VINCULO", "Fita sem vinculo", "Confira a tag"},
    {"TAG_JA_CADASTRADA", "Tag cadastrada", "Use modo Leitura"},
    {"TAG_EM_ESPERA", "Tag na fila", "Confirme painel"},
  };
  for (const Recusa& recusa : RECUSAS) {
    if (codigo == recusa.codigo) {
      finalizar(recusa.titulo, recusa.detalhe, true);
      return true;
    }
  }
  return false;
}

int requisitarApi(WiFiClient& conexao, const String& url, const JsonDocument* dados,
                  uint16_t timeoutMs, String* resposta) {
  HTTPClient http;
  if (!http.begin(conexao, url)) return URL_HTTP_INVALIDA;
  http.setConnectTimeout(timeoutMs);
  http.setTimeout(timeoutMs);
  http.setFollowRedirects(HTTPC_DISABLE_FOLLOW_REDIRECTS);
  http.addHeader("X-Reader-Id", String(ID_LEITOR_RFID));
  if (RFID_API_KEY[0] != '\0') http.addHeader("X-Api-Key", RFID_API_KEY);

  int codigo;
  if (dados) {
    http.addHeader("Content-Type", "application/json");
    String corpo;
    serializeJson(*dados, corpo);
    // O resultado pode se perder depois da gravação. Não repetir o POST.
    codigo = http.POST(corpo);
  } else {
    codigo = http.GET();
  }
  const size_t limite = dados ? TAMANHO_MAXIMO_RESPOSTA : TAMANHO_MAXIMO_PAGINA_LOCAIS;
  const bool corpoUtil = codigo == 200 || codigo == 202 || (codigo >= 400 && codigo < 500);
  if (resposta && corpoUtil && http.getSize() <= static_cast<int>(limite)) {
    *resposta = http.getString();
    if (resposta->length() > limite) *resposta = "";
  }
  http.end();
  return codigo;
}

int requisitarApiDireto(const String& url, const JsonDocument* dados, uint16_t timeoutMs, String* resposta) {
  if (url.startsWith("https://")) {
    if (VALIBREAD_API_CA_PEM[0] == '\0') return CA_HTTPS_AUSENTE;
    WiFiClientSecure conexao;
    conexao.setCACert(VALIBREAD_API_CA_PEM);
    conexao.setHandshakeTimeout((timeoutMs + 999UL) / 1000UL);
    return requisitarApi(conexao, url, dados, timeoutMs, resposta);
  }
  if (!url.startsWith("http://")) return URL_HTTP_INVALIDA;
  WiFiClient conexao;
  return requisitarApi(conexao, url, dados, timeoutMs, resposta);
}

// Operações do leitor esperam o heartbeat terminar (no máximo TIMEOUT_HEARTBEAT_MS).
int requisitarApi(const String& url, const JsonDocument* dados, uint16_t timeoutMs,
                  String* resposta = nullptr) {
  // Espera limitada: se o heartbeat demorar demais, a operação falha com aviso em vez de travar.
  if (travaHttp && xSemaphoreTake(travaHttp, pdMS_TO_TICKS(ESPERA_TRAVA_HTTP_MS)) != pdTRUE) {
    Serial.println("[HTTP] Conexao ocupada; operacao nao enviada.");
    return CONEXAO_OCUPADA;
  }
  const int codigo = requisitarApiDireto(url, dados, timeoutMs, resposta);
  if (travaHttp) xSemaphoreGive(travaHttp);
  return codigo;
}

void exibirErroEnvio(int codigo) {
  if (codigo == URL_HTTP_INVALIDA) {
    finalizar("Erro no envio", "URL HTTP inval.", true);
  } else if (codigo == CA_HTTPS_AUSENTE) {
    finalizar("Falha no HTTPS", "Configure a CA", true);
  } else if (codigo == CONEXAO_OCUPADA) {
    finalizar("Conexao ocupada", "Tente de novo", true);
  } else if (codigo > 0) {
    char detalhe[COLUNAS_LCD + 1];
    snprintf(detalhe, sizeof(detalhe), "HTTP %d", codigo);
    finalizar("Erro no envio", detalhe, true);
  } else {
    finalizar("Sem acesso a API", "Confira a rede", true);
  }
}

void enviarCadastro() {
  JsonDocument dados;
  dados["produto_id"] = cadastro.idProduto;
  dados["quantidade"] = cadastro.quantidade;
  dados["setor"] = SETOR_CADASTRO;
  dados["id_local"] = cadastro.idLocal;
  dados["codigo_fita"] = codigoFita;
  String resposta;
  const int codigo = requisitarApi(API_URL, &dados, TIMEOUT_HTTP_MS, &resposta);
  Serial.printf("[Cadastro] Resultado HTTP: %d\n", codigo);

  if (codigo == 202) {
    finalizar("Enviado ao site", "Confirme painel", false);
  } else if (codigo >= 200 && codigo < 300) {
    finalizar("Cadastro OK", "Voltando ao menu", false);
  } else if (exibirRecusa(lerCodigoRecusa(resposta))) {
    return;
  } else if (codigo == 409) {
    finalizar("Conflito de tag", "Veja o painel", true);
  } else if (codigo == 401 || codigo == 403) {
    finalizar("Acesso negado", "Confira leitor", true);
  } else {
    exibirErroEnvio(codigo);
  }
}

String montarUrlRfid(const char* rota) {
  constexpr char ROTA_CADASTRO[] = "/api/rfid/dispositivo/cadastrar";
  const String urlCadastro = API_URL;
  if (!urlCadastro.endsWith(ROTA_CADASTRO)) return "";
  const unsigned int prefixo = urlCadastro.length() - (sizeof(ROTA_CADASTRO) - 1);
  return urlCadastro.substring(0, prefixo) + rota;
}

String textoParaLcd(const char* texto) {
  if (!texto || !*texto) return "-";
  constexpr char LATIM1[] =
    "AAAAAA?CEEEEIIII?NOOOOO?OUUUUY??aaaaaa?ceeeeiiii?nooooo?ouuuuy?y";
  const uint8_t* byteTexto = reinterpret_cast<const uint8_t*>(texto);
  String resultado;
  resultado.reserve(strlen(texto));
  while (*byteTexto) {
    const uint8_t inicial = *byteTexto++;
    if (inicial < 0x80) {
      resultado += static_cast<char>(inicial >= 0x20 && inicial < 0x7F ? inicial : ' ');
      continue;
    }
    if (inicial == 0xC3 && (*byteTexto & 0xC0) == 0x80) {
      resultado += LATIM1[*byteTexto++ - 0x80];
      continue;
    }
    while ((*byteTexto & 0xC0) == 0x80) ++byteTexto;
    resultado += '?';
  }
  return resultado;
}

bool carregarPaginaLocais(const String& resposta) {
  JsonDocument documento;
  if (deserializeJson(documento, resposta)) return false;
  const JsonArrayConst itens = documento["locais"].as<JsonArrayConst>();
  const JsonVariantConst temMais = documento["tem_mais"];
  if (itens.isNull() || itens.size() > LOCAIS_POR_PAGINA || !temMais.is<bool>()) return false;
  if (temMais.as<bool>() && itens.size() != LOCAIS_POR_PAGINA) return false;

  for (const JsonVariantConst item : itens) {
    const JsonVariantConst id = item["id_local"];
    const char* codigo = item["codigo"].as<const char*>();
    if (!id.is<int>() || id.as<int>() <= 0 || !codigo || !*codigo) return false;
    locais[totalLocais].id = id.as<int>();
    locais[totalLocais].codigo = textoParaLcd(codigo);
    ++totalLocais;
  }
  temMaisLocais = temMais.as<bool>();
  return true;
}

int indicePrimeiroLocal() {
  return paginaLocais == 0 ? 1 : 2;
}

void buscarLocais() {
  String url = montarUrlRfid("/api/rfid/dispositivo/locais");
  if (!url.isEmpty()) url += String("?pagina=") + paginaLocais;
  String resposta;
  const int codigo = requisitarApi(url, nullptr, TIMEOUT_HTTP_MS, &resposta);
  Serial.printf("[Locais] Pagina %u, resultado HTTP: %d\n", paginaLocais, codigo);
  if (codigo != 200) {
    exibirErroEnvio(codigo);
  } else if (!carregarPaginaLocais(resposta)) {
    finalizar("Resposta inval.", "Lista de locais", true);
  } else if (totalLocais > 0) {
    mudarEstado(CAD_LOTE);
    indiceLista = indicePrimeiroLocal();
  } else if (paginaLocais > 0) {
    // A última página pode desaparecer se locais forem desativados durante a navegação.
    paginaLocais = 0;
    mudarEstado(CAD_CARREGA_LOCAIS);
  } else {
    finalizar("Sem local ativo", "Lotes no site", true);
  }
}

void navegarLocais(unsigned long agora) {
  const int primeiroLocal = indicePrimeiroLocal();
  const int fimLocais = primeiroLocal + totalLocais;
  const int totalOpcoes = fimLocais + (temMaisLocais ? 1 : 0);
  if (!telaNova && evento == CIMA) {
    indiceLista = indiceLista == 0 ? totalOpcoes - 1 : indiceLista - 1;
  } else if (!telaNova && evento == BAIXO) {
    indiceLista = (indiceLista + 1) % totalOpcoes;
  }

  const bool atualizaOpcao = telaNova || evento == CIMA || evento == BAIXO;
  if (atualizaOpcao) {
    telaNova = false;
    inicioTrechoLote = 0;
    ultimoTrechoLoteEm = agora;
  }
  const bool selecionou = evento == GATILHO && !atualizaOpcao;
  if (indiceLista < primeiroLocal || indiceLista == fimLocais) {
    if (selecionou && indiceLista == 0) {
      mudarEstado(MENU_MODOS);
    } else if (selecionou) {
      if (indiceLista == fimLocais) ++paginaLocais;
      else --paginaLocais;
      mudarEstado(CAD_CARREGA_LOCAIS);
    } else if (atualizaOpcao) {
      const char* descricao = indiceLista == 0 ? "Cancelar" :
        (indiceLista == fimLocais ? "Proxima pagina" : "Pagina anterior");
      exibirTela("Lote", descricao);
    }
    return;
  }

  const LocalCadastro& local = locais[indiceLista - primeiroLocal];
  if (selecionou) {
    cadastro.idLocal = local.id;
    mudarEstado(AGUARDA_LEITURA);
    return;
  }
  if (!atualizaOpcao) {
    if (local.codigo.length() <= COLUNAS_LCD || agora - ultimoTrechoLoteEm < INTERVALO_TEXTO_LOTE_MS) {
      return;
    }
    inicioTrechoLote += COLUNAS_LCD;
    if (inicioTrechoLote >= local.codigo.length()) inicioTrechoLote = 0;
    ultimoTrechoLoteEm = agora;
  }
  char titulo[COLUNAS_LCD + 1];
  snprintf(titulo, sizeof(titulo), "Lote #%d", local.id);
  exibirTela(titulo, local.codigo.c_str() + inicioTrechoLote);
}

bool dataValida(JsonVariantConst campo) {
  if (campo.isNull()) return true;
  const char* texto = campo.as<const char*>();
  if (!texto || strlen(texto) != 10) return false;
  for (uint8_t i = 0; i < 10; ++i) {
    if (i == 4 || i == 7) {
      if (texto[i] != '-') return false;
    } else if (texto[i] < '0' || texto[i] > '9') {
      return false;
    }
  }
  const int mes = 10 * (texto[5] - '0') + texto[6] - '0';
  const int dia = 10 * (texto[8] - '0') + texto[9] - '0';
  return mes >= 1 && mes <= 12 && dia >= 1 && dia <= 31;
}

bool validarIdentificacao(JsonObjectConst dados) {
  const char* epc = dados["epc"].as<const char*>();
  return epc && codigoFita == epc &&
         dados["id_rfid"].is<int64_t>() && dados["id_rfid"].as<int64_t>() > 0 &&
         dados["id_pacote"].is<int64_t>() && dados["id_pacote"].as<int64_t>() > 0;
}

bool carregarRegistro(const String& resposta) {
  JsonDocument documento;
  if (deserializeJson(documento, resposta)) return false;
  const JsonObjectConst dados = documento.as<JsonObjectConst>();
  if (!validarIdentificacao(dados)) return false;

  registro.idRfid = dados["id_rfid"].as<int64_t>();
  registro.idPacote = dados["id_pacote"].as<int64_t>();
  if (modoAtual == SAIDA || modoAtual == EXCLUSAO) {
    // A confirmação fica presa a esta etiqueta e a esta associação do leitor.
    const JsonVariantConst uso = dados["id_uso"];
    if (!uso.is<int64_t>() || uso.as<int64_t>() <= 0) return false;
    registro.idUso = uso.as<int64_t>();
  }
  if (modoAtual == EXCLUSAO) return true;

  constexpr const char* CAMPOS_TEXTO[] = {"produto", "setor", "lote"};
  for (const char* chave : CAMPOS_TEXTO) {
    const JsonVariantConst campo = dados[chave];
    if (campo.isUnbound() || (!campo.isNull() && !campo.is<const char*>())) return false;
  }
  const JsonVariantConst entrada = dados["data_entrada"];
  const JsonVariantConst validade = dados["data_validade"];
  if (entrada.isUnbound() || validade.isUnbound() || !dataValida(entrada) || !dataValida(validade)) {
    return false;
  }
  const JsonVariantConst quantidade = dados["quantidade"];
  if (!quantidade.is<int64_t>() || quantidade.as<int64_t>() < 0) return false;

  const String situacao = dados["situacao"].as<const char*>();
  if (situacao != "EM_ESTOQUE" && situacao != "SEPARADO" && situacao != "EXPEDIDO" && situacao != "EXCLUIDO") {
    return false;
  }

  registro.campos[0] = textoParaLcd(dados["produto"].as<const char*>());
  registro.campos[1] = String(quantidade.as<int64_t>());
  registro.campos[2] = textoParaLcd(dados["setor"].as<const char*>());
  registro.campos[3] = textoParaLcd(dados["lote"].as<const char*>());
  registro.campos[4] = textoParaLcd(entrada.as<const char*>());
  registro.campos[5] = textoParaLcd(validade.as<const char*>());
  registro.campos[6] = situacao == "EM_ESTOQUE" ? "Em estoque" :
                       situacao == "EXCLUIDO" ? "Excluido" : textoParaLcd(situacao.c_str());
  registro.campos[7] = codigoFita;
  return true;
}

void exibirErroRfid(int codigo, const String& resposta) {
  if (exibirRecusa(lerCodigoRecusa(resposta))) return;
  if (codigo == 403 || codigo == 401) {
    finalizar("Acesso negado", "Confira leitor", true);
  } else if (codigo == 404) {
    finalizar("Fita sem vinculo", "Confira a tag", true);
  } else if (codigo == 409) {
    finalizar("Acao bloqueada", "Consulte a fita", true);
  } else {
    exibirErroEnvio(codigo);
  }
}

void consultarRegistro() {
  JsonDocument dados;
  dados["epc"] = codigoFita;
  // A API valida a associação e as permissões antes de o LCD pedir confirmação.
  dados["operacao"] = modoAtual == EXCLUSAO ? "exclusao" : modoAtual == SAIDA ? "saida" : "leitura";
  String resposta;
  const int codigo = requisitarApi(montarUrlRfid("/api/rfid/dispositivo/consultar"),
                                  &dados, TIMEOUT_HTTP_MS, &resposta);
  Serial.printf("[Consulta RFID] Resultado HTTP: %d\n", codigo);
  if (codigo != 200) {
    exibirErroRfid(codigo, resposta);
  } else if (!carregarRegistro(resposta)) {
    finalizar("Resposta inval.", "Consulte a fita", true);
  } else {
    mudarEstado(modoAtual == EXCLUSAO ? CONFIRMA_OPERACAO : EXIBE_REGISTRO);
  }
}

void navegarRegistro() {
  if (telaNova) {
    exibirTela(CAMPOS_REGISTRO[0], registro.campos[0].c_str());
    telaNova = false;
    return;
  }
  if (evento == GATILHO) {
    mudarEstado(modoAtual == LEITURA ? MENU_MODOS : CONFIRMA_OPERACAO);
    return;
  }
  // Nomes maiores que a tela ocupam páginas consecutivas, sem cortar o texto.
  if (evento == BAIXO) {
    if (inicioCampo + COLUNAS_LCD < registro.campos[campoAtual].length()) {
      inicioCampo += COLUNAS_LCD;
    } else {
      campoAtual = (campoAtual + 1) % TOTAL_CAMPOS;
      inicioCampo = 0;
    }
  } else if (evento == CIMA) {
    if (inicioCampo > 0) {
      inicioCampo -= COLUNAS_LCD;
    } else {
      campoAtual = (campoAtual + TOTAL_CAMPOS - 1) % TOTAL_CAMPOS;
      const unsigned int comprimento = registro.campos[campoAtual].length();
      inicioCampo = comprimento ? (comprimento - 1) / COLUNAS_LCD * COLUNAS_LCD : 0;
    }
  }
  if (evento == CIMA || evento == BAIXO) {
    exibirTela(CAMPOS_REGISTRO[campoAtual], registro.campos[campoAtual].c_str() + inicioCampo);
  }
}

void confirmarOperacao() {
  if (!telaNova && evento == GATILHO) {
    mudarEstado(indiceLista == 0 ? ENVIA_OPERACAO : MENU_MODOS);
    return;
  }
  if (!telaNova && evento != CIMA && evento != BAIXO) return;
  if (!telaNova) indiceLista = 1 - indiceLista;
  telaNova = false;

  if (modoAtual == EXCLUSAO) {
    constexpr unsigned int TAMANHO_FINAL_UID = 8;
    const unsigned int comprimento = codigoFita.length();
    const unsigned int inicio = comprimento > TAMANHO_FINAL_UID ? comprimento - TAMANHO_FINAL_UID : 0;
    char linha[COLUNAS_LCD + 1];
    snprintf(linha, sizeof(linha), "%s Tag %s", CONFIRMACAO[indiceLista], codigoFita.c_str() + inicio);
    exibirTela("Excluir pacote?", linha);
  } else {
    exibirTela("Confirma saida?", CONFIRMACAO[indiceLista]);
  }
}

void enviarOperacao() {
  const bool saida = modoAtual == SAIDA;
  const char* rota = saida ? "/api/rfid/dispositivo/saida" : "/api/rfid/dispositivo/excluir";
  JsonDocument dados;
  dados["epc"] = codigoFita;
  dados["id_rfid"] = registro.idRfid;
  dados["id_pacote"] = registro.idPacote;
  dados["id_uso"] = registro.idUso;
  dados["confirmado"] = true;
  String resposta;
  int codigo = 0;
  // Se a resposta se perder na rede, repete o mesmo envio uma vez. O backend reconhece
  // a repetição (mesmo pacote, mesma associação) e devolve o resultado sem duplicar.
  for (uint8_t tentativa = 1; tentativa <= TENTATIVAS_OPERACAO; ++tentativa) {
    resposta = "";
    codigo = requisitarApi(montarUrlRfid(rota), &dados, TIMEOUT_HTTP_MS, &resposta);
    Serial.printf("[Operacao RFID] Tentativa %u, resultado HTTP: %d\n", tentativa, codigo);
    const bool falhaDeRede = codigo < 0 && codigo != URL_HTTP_INVALIDA && codigo != CA_HTTPS_AUSENTE &&
                             codigo != CONEXAO_OCUPADA;
    if (!falhaDeRede || WiFi.status() != WL_CONNECTED) break;
    if (tentativa < TENTATIVAS_OPERACAO) exibirTela("Reenviando...", "Aguarde");
  }

  if (codigo == 200) {
    JsonDocument documento;
    if (!deserializeJson(documento, resposta)) {
      const JsonObjectConst retorno = documento.as<JsonObjectConst>();
      if (retorno["sucesso"].is<bool>() && retorno["sucesso"].as<bool>() && validarIdentificacao(retorno) &&
          retorno["id_rfid"].as<int64_t>() == registro.idRfid &&
          retorno["id_pacote"].as<int64_t>() == registro.idPacote) {
        finalizar(saida ? "Saida registrada" : "Pacote excluido", "Voltando ao menu", false);
        return;
      }
    }
  } else if (codigo == URL_HTTP_INVALIDA || codigo == CA_HTTPS_AUSENTE || codigo == CONEXAO_OCUPADA ||
             (codigo >= 400 && codigo < 500)) {
    exibirErroRfid(codigo, resposta);
    return;
  }
  // Sem confirmação do servidor: a operação pode ou não ter sido gravada. Consulte a fita.
  finalizar("Envio incerto", "Consulte a fita", true);
}

bool aguardaRelogioHttps() {
  return VALIBREAD_API_CA_PEM[0] != '\0' && String(API_URL).startsWith("https://") &&
         time(nullptr) < DATA_MINIMA_TLS;
}

// Envia uma etiqueta lida no menu para a Leitura Avulsa. Retorna o código HTTP.
int enviarLeituraAoSite(const char* uid) {
  JsonDocument dados;
  dados["epc"] = uid;
  dados["rssi"] = nullptr;  // o RC522 não informa a intensidade do sinal
  const int codigo = requisitarApi(montarUrlRfid("/api/rfid/scan"), &dados, TIMEOUT_HTTP_MS);
  Serial.printf("[Site] Etiqueta %s enviada a Leitura Avulsa: HTTP %d\n", uid, codigo);
  return codigo;
}

// Envia a próxima etiqueta da fila. A tarefa espera para sempre; o simulador chama com espera 0.
bool processarProximaLeituraSite(TickType_t espera) {
  LeituraSite leitura;
  if (!filaSite || xQueueReceive(filaSite, &leitura, espera) != pdTRUE) return false;
  estadoEnvioSite = ENVIO_ANDAMENTO;
  estadoEnvioSite = enviarLeituraAoSite(leitura.uid) == 200 ? ENVIO_OK : ENVIO_FALHA;
  return true;
}

void tarefaLeituraSite(void*) {
  for (;;) processarProximaLeituraSite(portMAX_DELAY);
}

// No menu, só etiquetas recém-aproximadas respondem (REQA): a que acabou de passar por um modo
// fica em HALT e não é reenviada enquanto continuar perto da antena.
void varrerEtiquetaNoMenu(unsigned long agora) {
  if (!filaSite || agora - ultimaVarreduraMenuEm < INTERVALO_VARREDURA_MENU_MS) return;
  ultimaVarreduraMenuEm = agora;
  String uid;
  if (!leitor.PICC_IsNewCardPresent() || !lerUidAtual(uid)) return;
  if (uid == ultimoUidMenu && agora - ultimoUidMenuEm < REPETICAO_MESMA_TAG_MS) return;
  ultimoUidMenu = uid;
  ultimoUidMenuEm = agora;
  Serial.printf("[Menu] Etiqueta %s aproximada no menu.\n", uid.c_str());

  char titulo[COLUNAS_LCD + 1];
  // UID de 4 bytes cabe com "Tag "; os de 7 e 10 bytes aparecem sozinhos (cortados em 16 colunas).
  snprintf(titulo, sizeof(titulo), uid.length() <= COLUNAS_LCD - 4 ? "Tag %s" : "%s", uid.c_str());
  avisoSiteAtivo = true;
  avisoSiteEm = agora;
  avisoSiteFinalEm = 0;
  if (WiFi.status() != WL_CONNECTED || aguardaRelogioHttps()) {
    avisoSiteMostrado = ENVIO_FALHA;
    avisoSiteFinalEm = agora;
    exibirTela(titulo, "Sem Wi-Fi");
    return;
  }
  LeituraSite leitura{};
  strncpy(leitura.uid, uid.c_str(), sizeof(leitura.uid) - 1);
  estadoEnvioSite = ENVIO_ANDAMENTO;
  if (xQueueSend(filaSite, &leitura, 0) != pdTRUE) {
    avisoSiteMostrado = ENVIO_FALHA;
    avisoSiteFinalEm = agora;
    exibirTela(titulo, "Aguarde envio");
    return;
  }
  avisoSiteMostrado = ENVIO_ANDAMENTO;
  exibirTela(titulo, "Enviando...");
}

// Mostra o resultado do envio sem sair do menu e redesenha o menu depois.
void atualizarAvisoSite(unsigned long agora) {
  if (avisoSiteFinalEm == 0) {
    const uint8_t estadoAtual = estadoEnvioSite;
    if (estadoAtual == ENVIO_OK || estadoAtual == ENVIO_FALHA) {
      avisoSiteMostrado = estadoAtual;
      avisoSiteFinalEm = agora;
      escreverLinha(1, estadoAtual == ENVIO_OK ? "Enviado ao site" : "Falha no envio");
    } else if (agora - avisoSiteEm >= LIMITE_AVISO_SITE_MS) {
      avisoSiteFinalEm = agora;
      escreverLinha(1, "Falha no envio");
    }
    return;
  }
  if (agora - avisoSiteFinalEm >= MOSTRAR_AVISO_SITE_MS) {
    avisoSiteAtivo = false;
    telaNova = true;
  }
}

void tarefaHeartbeat(void*) {
  const String url = montarUrlRfid("/api/rfid/heartbeat");
  JsonDocument dados;
  dados["id_leitor"] = ID_LEITOR_RFID;
  int ultimoResultado = 0;

  // O HTTP pode esperar pela rede sem interromper o LCD ou o debounce.
  for (;;) {
    unsigned long esperaMs = 1000;
    // Se uma operação estiver usando a conexão, o heartbeat pula esta rodada.
    if (WiFi.status() == WL_CONNECTED && !aguardaRelogioHttps() &&
        xSemaphoreTake(travaHttp, 0) == pdTRUE) {
      const int resultado = requisitarApiDireto(url, &dados, TIMEOUT_HEARTBEAT_MS, nullptr);
      xSemaphoreGive(travaHttp);
      if (resultado != ultimoResultado) {
        Serial.printf("[Heartbeat] Leitor %d, resultado HTTP: %d\n", ID_LEITOR_RFID, resultado);
        ultimoResultado = resultado;
      }
      esperaMs = INTERVALO_HEARTBEAT_MS;
    } else {
      ultimoResultado = 0;
    }
    vTaskDelay(pdMS_TO_TICKS(esperaMs));
  }
}

void setup() {
  Serial.begin(115200);
  Serial.println("[ValiBread] Leitor iniciado.");
  travaHttp = xSemaphoreCreateMutex();
  filaSite = xQueueCreate(TAMANHO_FILA_SITE, sizeof(LeituraSite));
  Wire.begin(PINO_SDA, PINO_SCL);
  lcd.init();
  lcd.backlight();

  botaoCima.iniciar();
  botaoBaixo.iniciar();
  botaoGatilho.iniciar();
  SPI.begin(PINO_SCK, PINO_MISO, PINO_MOSI, PINO_CS);
  leitor.PCD_Init();

  for (size_t i = 0; i < TOTAL_PRODUTOS; ++i) nomesProdutos[i] = PRODUTOS[i].nome;

  WiFi.onEvent([](arduino_event_id_t eventoWifi, arduino_event_info_t info) {
    switch (eventoWifi) {
      case ARDUINO_EVENT_WIFI_STA_CONNECTED:
        Serial.println("[WiFi] Associado ao roteador; aguardando IP.");
        break;
      case ARDUINO_EVENT_WIFI_STA_GOT_IP:
        Serial.print("[WiFi] Conectado. IP do ESP32: ");
        Serial.println(WiFi.localIP());
        break;
      case ARDUINO_EVENT_WIFI_STA_DISCONNECTED: {
        const uint8_t motivo = info.wifi_sta_disconnected.reason;
        Serial.printf("[WiFi] Desconectado. Motivo %u (%s).\n", motivo,
                      WiFi.disconnectReasonName(static_cast<wifi_err_reason_t>(motivo ? motivo : 1)));
        break;
      }
      default:
        break;
    }
  });
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  if (WIFI_SSID[0] != '\0') {
    Serial.println("[WiFi] Iniciando conexao.");
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    if (aguardaRelogioHttps()) configTime(0, 0, "pool.ntp.org", "time.cloudflare.com");
    if (!montarUrlRfid("/api/rfid/heartbeat").isEmpty() && RFID_API_KEY[0] != '\0') {
      // O TLS (mbedtls) roda na pilha da tarefa: 8 KB é pouco para a negociação com o Render.
      if (xTaskCreate(tarefaHeartbeat, "rfid-heartbeat", 12288, nullptr, 1, nullptr) != pdPASS) {
        Serial.println("[Heartbeat] Nao foi possivel iniciar a tarefa.");
      }
      // Mesma pilha do heartbeat: o envio também negocia TLS.
      if (!filaSite || xTaskCreate(tarefaLeituraSite, "rfid-site", 12288, nullptr, 1, nullptr) != pdPASS) {
        Serial.println("[Site] Nao foi possivel iniciar o envio de etiquetas do menu.");
        filaSite = nullptr;
      }
    } else {
      Serial.println("[Heartbeat] Confira API_URL e RFID_API_KEY.");
    }
  } else {
    Serial.println("[WiFi] Configure WIFI_SSID antes de gravar.");
  }
  mudarEstado(MENU_MODOS);
}

void loop() {
  const unsigned long agora = millis();
  evento = lerBotoes(agora);

  switch (estado) {
    case MENU_MODOS: {
      if (avisoSiteAtivo) {
        // Um botão fecha o aviso na hora, sem trocar de modo.
        if (evento != SEM_EVENTO) {
          avisoSiteAtivo = false;
          telaNova = true;
          evento = SEM_EVENTO;
        } else {
          atualizarAvisoSite(agora);
          break;
        }
      }
      const int modo = selecionarDeLista("Modo", MODOS, sizeof(MODOS) / sizeof(MODOS[0]));
      if (modo == PENDENTE) {
        varrerEtiquetaNoMenu(agora);
        break;
      }
      modoAtual = static_cast<Modo>(modo);
      Serial.printf("[Modo] %s\n", MODOS[modoAtual]);
      mudarEstado(modoAtual == CADASTRO ? CAD_PRODUTO : AGUARDA_LEITURA);
      break;
    }
    case CAD_PRODUTO: {
      const int produto = selecionarDeLista("Produto", nomesProdutos, TOTAL_PRODUTOS);
      if (produto == PENDENTE) break;
      cadastro.idProduto = PRODUTOS[produto].id;
      mudarEstado(CAD_QUANTIDADE);
      break;
    }
    case CAD_QUANTIDADE: {
      const int quantidade = selecionarNumero("Quantidade", 3);
      if (quantidade == PENDENTE) break;
      cadastro.quantidade = quantidade;
      mudarEstado(CAD_CARREGA_LOCAIS);
      break;
    }
    case CAD_LOTE:
      navegarLocais(agora);
      break;
    case AGUARDA_LEITURA:
      if (telaNova) {
        byte versao = leitor.PCD_ReadRegister(MFRC522::VersionReg);
        if (versao == 0x00 || versao == 0xFF) {
          Serial.println("[RFID] RC522 sem resposta; reiniciando o modulo.");
          leitor.PCD_Init();
          versao = leitor.PCD_ReadRegister(MFRC522::VersionReg);
        }
        if (versao == 0x00 || versao == 0xFF) {
          Serial.printf("[RFID] RC522 sem resposta no SPI (versao 0x%02X).\n", versao);
          finalizar("RC522 sem sinal", "Confira o SPI", true);
          break;
        }
        exibirTela("Aproxime a fita", MODOS[modoAtual]);
        ultimaLeituraEm = agora - INTERVALO_RFID_MS;
        telaNova = false;
      }
      if (evento == GATILHO) {
        mudarEstado(MENU_MODOS);
      } else if (agora - entradaEm >= TIMEOUT_RFID_MS) {
        Serial.println("[RFID] Nenhum UID capturado no tempo de leitura.");
        finalizar("Tempo esgotado", "Fita nao lida", true);
      } else if (agora - ultimaLeituraEm >= INTERVALO_RFID_MS) {
        ultimaLeituraEm = agora;
        if (lerCodigoFita()) mudarEstado(modoAtual == CADASTRO ? CONFIRMA_CADASTRO : ENVIA);
      }
      break;
    case CONFIRMA_CADASTRO: {
      const int confirmacao = selecionarDeLista("Confirma fita?", CONFIRMACAO, 2);
      if (confirmacao == 0) mudarEstado(ENVIA);
      if (confirmacao == 1) mudarEstado(MENU_MODOS);
      break;
    }
    case CAD_CARREGA_LOCAIS:
    case ENVIA:
    case ENVIA_OPERACAO:
      if (estado == CAD_CARREGA_LOCAIS && evento == GATILHO) {
        mudarEstado(MENU_MODOS);
        break;
      }
      if (telaNova) {
        if (WIFI_SSID[0] == '\0') {
          finalizar("Falha no Wi-Fi", "Configure SSID", true);
          break;
        }
        if (API_URL[0] == '\0') {
          finalizar("Erro no envio", "Configure a URL", true);
          break;
        }
        if (WiFi.status() == WL_CONNECTED && aguardaRelogioHttps()) {
          exibirTela("Acertando hora", "Aguarde");
        } else {
          exibirTela("Conectando Wi-Fi", "Aguarde");
        }
        // Aguarda a conexão iniciada no setup ou a reconexão do próprio Wi-Fi.
        // Reiniciar a conexão aqui pode interromper a associação ou a obtenção do IP.
        telaNova = false;
      }
      if (WiFi.status() == WL_CONNECTED && !aguardaRelogioHttps()) {
        if (estado == CAD_CARREGA_LOCAIS) {
          exibirTela("Buscando lotes", "Aguarde");
          buscarLocais();
        } else if (estado == ENVIA_OPERACAO) {
          exibirTela("Enviando...", "Aguarde");
          enviarOperacao();
        } else if (modoAtual == CADASTRO) {
          exibirTela("Enviando...", "Aguarde");
          enviarCadastro();
        } else {
          exibirTela("Consultando...", "Aguarde");
          consultarRegistro();
        }
      } else if (agora - entradaEm >= TIMEOUT_WIFI_MS) {
        if (WiFi.status() == WL_CONNECTED) {
          finalizar("Falha no HTTPS", "Relogio sem hora", true);
        } else {
          Serial.printf("[WiFi] Tempo esgotado sem IP (status %d). Requisicao nao enviada.\n", WiFi.status());
          finalizar("Falha no Wi-Fi", "Sem conexao", true);
        }
      }
      break;
    case EXIBE_REGISTRO:
      navegarRegistro();
      break;
    case CONFIRMA_OPERACAO:
      confirmarOperacao();
      break;
    case FINALIZA:
      if (evento == GATILHO ||
          agora - entradaEm >= (voltarAposErro ? MOSTRAR_ERRO_MS : MOSTRAR_RESULTADO_MS)) {
        mudarEstado(MENU_MODOS);
      }
      break;
  }
}
