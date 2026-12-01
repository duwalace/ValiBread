/**
 * ValiBread - cadastro de pacotes pelo leitor de mão (ESP32 DevKit C V4).
 *
 * RC522 (SPI): CS GPIO 5, SCK 18, MOSI 23, MISO 19, RST 27; alimente com 3,3 V.
 * LCD 16x2 (LiquidCrystal_I2C): SDA GPIO 21, SCL 22, endereço 0x27.
 * Botões: CIMA 26, BAIXO 25, GATILHO 33. Ligue cada botão entre o GPIO e o GND.
 * Todos os componentes devem compartilhar o GND.
 *
 * Bibliotecas: LiquidCrystal_I2C, MFRC522 e ArduinoJson 7.
 * O ValiBread responde 202 ao receber o envio para confirmação no painel.
 */

#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <SPI.h>
#include <MFRC522.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>

#include "valibread_leitor_mao.local.h"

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
constexpr const char* SETORES[] = {"Producao", "Estoque", "Expedicao"};
constexpr const char* MODOS[] = {"Cadastro", "Leitura", "Saida", "Exclusao"};
constexpr const char* CONFIRMACAO[] = {"Sim", "Nao"};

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
constexpr uint16_t TIMEOUT_HTTP_MS = 8000;
constexpr uint16_t TIMEOUT_HEARTBEAT_MS = 2000;
constexpr unsigned long INTERVALO_HEARTBEAT_MS = 15000;
constexpr uint8_t MAX_DIGITOS = 3;
constexpr int PENDENTE = -1;
constexpr int URL_HTTP_INVALIDA = -1000;

enum Estado {
  MENU_MODOS,
  CAD_PRODUTO,
  CAD_QUANTIDADE,
  CAD_SETOR,
  CAD_LOTE,
  AGUARDA_LEITURA,
  CONFIRMA_LEITURA,
  ENVIA,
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
  const char* setor = "";
  int lote = 0;
  String codigoFita;
};

LiquidCrystal_I2C lcd(ENDERECO_LCD, COLUNAS_LCD, 2);
MFRC522 leitor(PINO_CS, PINO_RST);
Botao botaoCima(26);
Botao botaoBaixo(25);
Botao botaoGatilho(33);

Cadastro cadastro;
Estado estado = MENU_MODOS;
EventoBotao evento = SEM_EVENTO;
unsigned long entradaEm = 0;
unsigned long ultimaLeituraEm = 0;
bool telaNova = true;
bool voltarAposErro = false;
bool leituraAvulsa = false;
int indiceLista = 0;
uint8_t digitos[MAX_DIGITOS] = {};
uint8_t digitoAtual = 0;

void mudarEstado(Estado destino);
EventoBotao lerBotoes(unsigned long agora);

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
  indiceLista = destino == CONFIRMA_LEITURA ? 1 : 0;  // Começa em "Nao".
  digitoAtual = 0;
  for (uint8_t& digito : digitos) digito = 0;
  if (destino == MENU_MODOS) {
    cadastro = Cadastro{};
    leituraAvulsa = false;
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

bool lerCodigoFita() {
  if (!leitor.PICC_IsNewCardPresent() || !leitor.PICC_ReadCardSerial()) return false;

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

  cadastro.codigoFita = codigo;
  Serial.print("[RFID] UID capturado: ");
  Serial.println(cadastro.codigoFita);
  return true;
}

void finalizar(const char* mensagem, const char* detalhe, bool erro) {
  mudarEstado(FINALIZA);
  voltarAposErro = erro;
  exibirTela(mensagem, detalhe);
}

int enviarJson(const String& url, const JsonDocument& dados, uint16_t timeoutMs) {
  if (url.isEmpty()) return URL_HTTP_INVALIDA;
  String corpo;
  serializeJson(dados, corpo);

  WiFiClient conexao;
  HTTPClient http;
  if (!http.begin(conexao, url)) return URL_HTTP_INVALIDA;
  http.setConnectTimeout(timeoutMs);
  http.setTimeout(timeoutMs);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Reader-Id", String(ID_LEITOR_RFID));
  if (RFID_API_KEY[0] != '\0') http.addHeader("X-Api-Key", RFID_API_KEY);

  // Um único POST por confirmação. Uma falha de rede pode ocorrer após a gravação.
  const int codigo = http.POST(corpo);
  http.end();
  return codigo;
}

void exibirErroEnvio(int codigo) {
  if (codigo == URL_HTTP_INVALIDA) {
    finalizar("Erro no envio", "URL HTTP inval.", true);
  } else if (codigo > 0) {
    char detalhe[COLUNAS_LCD + 1];
    snprintf(detalhe, sizeof(detalhe), "HTTP %d", codigo);
    finalizar("Erro no envio", detalhe, true);
  } else {
    finalizar("Erro no envio", "Confira servidor", true);
  }
}

void enviarCadastro() {
  // O lote vai como texto para preservar zeros à esquerda (por exemplo, "07").
  char lote[3];
  snprintf(lote, sizeof(lote), "%02u", static_cast<unsigned>(cadastro.lote));
  JsonDocument dados;
  dados["produto_id"] = cadastro.idProduto;
  dados["quantidade"] = cadastro.quantidade;
  dados["setor"] = cadastro.setor;
  dados["lote"] = lote;
  dados["codigo_fita"] = cadastro.codigoFita;
  const int codigo = enviarJson(API_URL, dados, TIMEOUT_HTTP_MS);
  Serial.printf("[Cadastro] Resultado HTTP: %d\n", codigo);

  if (codigo == 202) {
    finalizar("Enviado ao site", "Confirme painel", false);
  } else if (codigo >= 200 && codigo < 300) {
    finalizar("Cadastro OK", "Gatilho: menu", false);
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

void enviarLeituraAvulsa() {
  // Usa o mesmo servidor do cadastro. A rota de scan não movimenta estoque.
  JsonDocument dados;
  dados["epc"] = cadastro.codigoFita;
  dados["id_leitor"] = ID_LEITOR_RFID;
  const int codigo = enviarJson(montarUrlRfid("/api/rfid/scan"), dados, TIMEOUT_HTTP_MS);
  Serial.printf("[Leitura] Resultado HTTP: %d\n", codigo);
  if (codigo == 200) {
    finalizar("Leitura enviada", "Veja o painel", false);
  } else {
    exibirErroEnvio(codigo);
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
    if (WiFi.status() == WL_CONNECTED) {
      const int resultado = enviarJson(url, dados, TIMEOUT_HEARTBEAT_MS);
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

void modoLeitura() {
  leituraAvulsa = true;
  mudarEstado(AGUARDA_LEITURA);
}
void modoSaida() {}
void modoExclusao() {}

void setup() {
  Serial.begin(115200);
  Serial.println("[ValiBread] Leitor iniciado.");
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
    if (!montarUrlRfid("/api/rfid/heartbeat").isEmpty() && RFID_API_KEY[0] != '\0') {
      if (xTaskCreate(tarefaHeartbeat, "rfid-heartbeat", 8192, nullptr, 1, nullptr) != pdPASS) {
        Serial.println("[Heartbeat] Nao foi possivel iniciar a tarefa.");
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
      const int modo = selecionarDeLista("Modo", MODOS, sizeof(MODOS) / sizeof(MODOS[0]));
      switch (modo) {
        case 0: mudarEstado(CAD_PRODUTO); break;
        case 1: modoLeitura(); break;
        case 2: modoSaida(); break;
        case 3: modoExclusao(); break;
      }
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
      mudarEstado(CAD_SETOR);
      break;
    }
    case CAD_SETOR: {
      const int setor = selecionarDeLista("Setor", SETORES, sizeof(SETORES) / sizeof(SETORES[0]));
      if (setor == PENDENTE) break;
      cadastro.setor = SETORES[setor];
      mudarEstado(CAD_LOTE);
      break;
    }
    case CAD_LOTE: {
      const int lote = selecionarNumero("Lote", 2);
      if (lote == PENDENTE) break;
      cadastro.lote = lote;
      mudarEstado(AGUARDA_LEITURA);
      break;
    }
    case AGUARDA_LEITURA:
      if (telaNova) {
        const byte versao = leitor.PCD_ReadRegister(MFRC522::VersionReg);
        if (versao == 0x00 || versao == 0xFF) {
          Serial.printf("[RFID] RC522 sem resposta no SPI (versao 0x%02X).\n", versao);
          finalizar("RC522 sem sinal", "Confira o SPI", true);
          break;
        }
        exibirTela("Aproxime a fita", leituraAvulsa ? "Leitura avulsa" : "");
        ultimaLeituraEm = agora - INTERVALO_RFID_MS;
        telaNova = false;
      }
      if (agora - entradaEm >= TIMEOUT_RFID_MS) {
        Serial.println("[RFID] Nenhum UID capturado no tempo de leitura.");
        finalizar("Tempo esgotado", "Fita nao lida", true);
      } else if (agora - ultimaLeituraEm >= INTERVALO_RFID_MS) {
        ultimaLeituraEm = agora;
        if (lerCodigoFita()) mudarEstado(leituraAvulsa ? ENVIA : CONFIRMA_LEITURA);
      }
      break;
    case CONFIRMA_LEITURA: {
      const int confirmacao = selecionarDeLista("Confirma fita?", CONFIRMACAO, 2);
      if (confirmacao == 0) mudarEstado(ENVIA);
      if (confirmacao == 1) mudarEstado(MENU_MODOS);
      break;
    }
    case ENVIA:
      if (telaNova) {
        if (WIFI_SSID[0] == '\0') {
          finalizar("Falha no Wi-Fi", "Configure SSID", true);
          break;
        }
        if (API_URL[0] == '\0') {
          finalizar("Erro no envio", "Configure a URL", true);
          break;
        }
        exibirTela("Conectando Wi-Fi", "Aguarde");
        // Aguarda a conexão iniciada no setup ou a reconexão do próprio Wi-Fi.
        // Reiniciar a conexão aqui pode interromper a associação ou a obtenção do IP.
        telaNova = false;
      }
      if (WiFi.status() == WL_CONNECTED) {
        exibirTela("Enviando...", "Aguarde");
        if (leituraAvulsa) enviarLeituraAvulsa();
        else enviarCadastro();
      } else if (agora - entradaEm >= TIMEOUT_WIFI_MS) {
        Serial.printf("[WiFi] Tempo esgotado sem IP (status %d). POST nao enviado.\n", WiFi.status());
        finalizar("Falha no Wi-Fi", "Sem conexao", true);
      }
      break;
    case FINALIZA:
      if (evento == GATILHO || (voltarAposErro && agora - entradaEm >= MOSTRAR_ERRO_MS)) {
        mudarEstado(MENU_MODOS);
      }
      break;
  }
}
