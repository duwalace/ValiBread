/**
 * ValiBread â€” Firmware de demonstraÃ§Ã£o automÃ¡tica (sem botÃµes)
 * Usa o mesmo backend e as mesmas rotas do firmware principal.
 *
 * MODO PADRÃƒO: DEMO_CONSULTA (seguro; apenas consulta o cadastro da tag).
 * Para trocar a operaÃ§Ã£o, altere OPERACAO_DEMO abaixo e grave novamente.
 *
 * DEMO_CADASTRO: cadastra com os dados fixos definidos nesta configuraÃ§Ã£o.
 * DEMO_SAIDA: registra saÃ­da automaticamente ao aproximar a tag.
 * DEMO_EXCLUSAO: EXCLUI o registro automaticamente ao aproximar a tag.
 *
 * ATENÃ‡ÃƒO: SAÃDA e EXCLUSÃƒO alteram dados reais no banco. NÃ£o selecione
 * esses modos durante a apresentaÃ§Ã£o sem ter certeza de que deseja isso.
 * O firmware principal valibread_leitor_mao.ino permanece independente.
 */

#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <SPI.h>
#include <MFRC522.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// CONFIGURAÃ‡ÃƒO DE REDE E API (copiada do firmware principal)
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
#include "valibread_demo_auto.local.h"

// Produtos e setores usados como presets no modo de cadastro.
const char* PRODUTOS[] = {
  "Pao Frances",
  "Pao de Forma",
  "Baguete",
  "Croissant",
  "Pao Integral"
};
const int NUM_PRODUTOS = sizeof(PRODUTOS) / sizeof(PRODUTOS[0]);

const char* SETORES[] = {
  "Producao",
  "Estoque A",
  "Estoque B",
  "Expedicao"
};
const int NUM_SETORES = sizeof(SETORES) / sizeof(SETORES[0]);

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// CONFIGURAÃ‡ÃƒO DA DEMONSTRAÃ‡ÃƒO
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
enum OperacaoDemo {
  DEMO_CONSULTA = 1,
  DEMO_CADASTRO = 2,
  DEMO_SAIDA = 3,
  DEMO_EXCLUSAO = 4,
  DEMO_SCAN_WEB = 5
};

// O modo padrão apenas envia o EPC ao site; o cadastro é confirmado no navegador.
const OperacaoDemo OPERACAO_DEMO = DEMO_SCAN_WEB;

// Dados fixos usados somente se OPERACAO_DEMO = DEMO_CADASTRO.
const int PRODUTO_DEMO_IDX = 0;  // Pao Frances
const int QUANTIDADE_DEMO = 10;
const int SETOR_DEMO_IDX = 0;    // Producao
const int LOTE_DEMO = 1;

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// HARDWARE â€” sem definiÃ§Ã£o nem leitura de botÃµes
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
#define SS_PIN 5
#define RST_PIN 27
#define LED_OK 2
#define LCD_SDA 21
#define LCD_SCL 22

#define TIMEOUT_HTTP 8000
#define INTERVALO_PAGINA_MS 1800
#define BLOQUEIO_RELEITURA_MS 2500
#define INTERVALO_HEARTBEAT_MS 15000

LiquidCrystal_I2C lcd(0x27, 16, 2);
MFRC522 mfrc522(SS_PIN, RST_PIN);

struct DadosLeitura {
  String produto;
  String quantidade;
  String setor;
  String lote;
  String situacao;
};

String ultimoEPC = "";
unsigned long ultimaLeitura = 0;
unsigned long ultimoHeartbeat = 0;

bool garantirWiFi();
void conectarWiFi();
String montarUrl(const String& endpoint);
String montarUrlScanWeb();
bool apiEnviarScanWeb(const String& epc, String& msgRetorno);
bool apiEnviarHeartbeat();
void adicionarHeaders(HTTPClient& http);

bool apiConsultar(const String& epc, DadosLeitura& dados, String& msgErro);
bool apiSaida(const String& epc, String& msgRetorno);
bool apiExcluir(const String& epc, String& msgRetorno);

void mostrarTela(const String& linha1, const String& linha2) {
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print(linha1.substring(0, 16));
  lcd.setCursor(0, 1);
  lcd.print(linha2.substring(0, 16));
}

void mostrarResultadoConsulta(const DadosLeitura& dados) {
  const String nomes[] = {"Produto:", "Quantidade:", "Setor:", "Lote:", "Situacao:"};
  const String valores[] = {
    dados.produto, dados.quantidade, dados.setor, dados.lote, dados.situacao
  };

  Serial.println("[API] Dados retornados:");
  for (int i = 0; i < 5; i++) {
    Serial.print("  ");
    Serial.print(nomes[i]);
    Serial.println(valores[i]);
    mostrarTela(nomes[i], valores[i]);
    delay(INTERVALO_PAGINA_MS);
  }
}

String obterEPC() {
  String epc = "";
  for (byte i = 0; i < mfrc522.uid.size; i++) {
    if (mfrc522.uid.uidByte[i] < 0x10) epc += "0";
    epc += String(mfrc522.uid.uidByte[i], HEX);
  }
  epc.toUpperCase();
  return epc;
}

void piscarLED(int vezes, int intervalo) {
  for (int i = 0; i < vezes; i++) {
    digitalWrite(LED_OK, HIGH);
    delay(intervalo);
    digitalWrite(LED_OK, LOW);
    delay(intervalo);
  }
}

void processarTag(const String& epc) {
  Serial.println("----------------------------------------");
  Serial.print("[RFID] UID/EPC: ");
  Serial.println(epc);
  mostrarTela("Tag detectada!", epc);

  if (OPERACAO_DEMO == DEMO_SCAN_WEB || OPERACAO_DEMO == DEMO_CADASTRO) {
    mostrarTela("Enviando ao site", "Aguarde...");
    String mensagem;
    bool ok = apiEnviarScanWeb(epc, mensagem);
    Serial.print("[API] Captura web: ");
    Serial.println(mensagem);
    mostrarTela(ok ? "Leitura enviada" : "Falha no envio", mensagem);
    piscarLED(ok ? 2 : 5, 100);
    delay(1800);
  } else if (OPERACAO_DEMO == DEMO_CONSULTA) {
    mostrarTela("Consultando API", "Aguarde...");
    DadosLeitura dados;
    String erro;
    if (apiConsultar(epc, dados, erro)) {
      piscarLED(2, 100);
      mostrarResultadoConsulta(dados);
    } else {
      Serial.print("[API] Falha na consulta: ");
      Serial.println(erro);
      mostrarTela("Consulta falhou", erro);
      piscarLED(5, 70);
      delay(2500);
    }
  } else if (OPERACAO_DEMO == DEMO_SAIDA) {
    mostrarTela("Registrando saida", "Aguarde...");
    String mensagem;
    bool ok = apiSaida(epc, mensagem);
    Serial.print("[API] Saida: ");
    Serial.println(mensagem);
    mostrarTela(ok ? "Saida registrada" : "Saida falhou", mensagem);
    piscarLED(ok ? 2 : 5, 100);
    delay(2500);
  } else if (OPERACAO_DEMO == DEMO_EXCLUSAO) {
    mostrarTela("Excluindo...", "Aguarde...");
    String mensagem;
    bool ok = apiExcluir(epc, mensagem);
    Serial.print("[API] Exclusao: ");
    Serial.println(mensagem);
    mostrarTela(ok ? "Registro excluido" : "Exclusao falhou", mensagem);
    piscarLED(ok ? 2 : 5, 100);
    delay(2500);
  }

  Serial.println("----------------------------------------");
  mostrarTela("Aproxime outra", "tag RFID");
}

void setup() {
  Serial.begin(115200);
  delay(300);

  Wire.begin(LCD_SDA, LCD_SCL);
  lcd.init();
  lcd.backlight();
  mostrarTela("ValiBread Demo", "Iniciando...");

  pinMode(LED_OK, OUTPUT);
  digitalWrite(LED_OK, LOW);

  SPI.begin();
  mfrc522.PCD_Init();
  delay(50);

  byte versao = mfrc522.PCD_ReadRegister(mfrc522.VersionReg);
  Serial.print("[RFID] RC522 versao: 0x");
  Serial.println(versao, HEX);

  if (versao == 0x00 || versao == 0xFF) {
    mostrarTela("Erro: RC522", "Nao detectado");
    Serial.println("[ERRO] Modulo RC522 nao respondeu.");
    while (true) delay(1000);
  }

  conectarWiFi();

  Serial.println("[DEMO] Firmware automatico iniciado; nenhum botao e necessario.");
  Serial.print("[DEMO] Operacao selecionada: ");
  Serial.println((int)OPERACAO_DEMO);
  mostrarTela("Aproxime uma", "tag RFID");
}

void loop() {
  if (millis() - ultimoHeartbeat >= INTERVALO_HEARTBEAT_MS) {
    apiEnviarHeartbeat();
    ultimoHeartbeat = millis();
  }

  if (!mfrc522.PICC_IsNewCardPresent()) {
    delay(40);
    return;
  }
  if (!mfrc522.PICC_ReadCardSerial()) {
    delay(40);
    return;
  }

  String epc = obterEPC();
  mfrc522.PICC_HaltA();
  mfrc522.PCD_StopCrypto1();

  if (epc.length() == 0) return;

  unsigned long agora = millis();
  if (epc == ultimoEPC && (agora - ultimaLeitura) < BLOQUEIO_RELEITURA_MS) {
    return;
  }
  ultimoEPC = epc;
  ultimaLeitura = agora;

  processarTag(epc);
  delay(300);
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// COMUNICAÃ‡ÃƒO COM A API â€” mesmas rotas e validaÃ§Ãµes do original
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
bool garantirWiFi() {
  if (WiFi.status() == WL_CONNECTED) return true;

  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("Reconectando...");
  Serial.println("[WiFi] Desconectado â€” tentando reconectar...");

  for (int tentativa = 1; tentativa <= 3; tentativa++) {
    lcd.setCursor(0, 1);
    lcd.print("Tentativa ");
    lcd.print(tentativa);
    lcd.print("/3  ");

    WiFi.disconnect();
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

    int espera = 0;
    while (WiFi.status() != WL_CONNECTED && espera < 10) {
      delay(500);
      espera++;
    }

    if (WiFi.status() == WL_CONNECTED) {
      Serial.println("[WiFi] Reconectado!");
      lcd.clear();
      lcd.setCursor(0, 0);
      lcd.print("WiFi OK!");
      delay(800);
      return true;
    }
  }

  Serial.println("[WiFi] Falha ao reconectar apos 3 tentativas.");
  return false;
}

/**
 * Monta a URL base de um endpoint do dispositivo.
 */
String montarUrl(const String& endpoint) {
  return "http://" + String(API_HOST) + ":" + String(API_PORT) + "/api/rfid/dispositivo/" + endpoint;
}

String montarUrlScanWeb() {
  return "http://" + String(API_HOST) + ":" + String(API_PORT) + "/api/rfid/scan";
}

bool apiEnviarScanWeb(const String& epc, String& msgRetorno) {
  if (!garantirWiFi()) {
    msgRetorno = "Sem Wi-Fi";
    return false;
  }

  JsonDocument doc;
  doc["epc"] = epc;
  doc["id_leitor"] = ID_LEITOR_RFID;
  String body;
  serializeJson(doc, body);

  HTTPClient http;
  http.begin(montarUrlScanWeb());
  adicionarHeaders(http);
  const int code = http.POST(body);

  if (code > 0) {
    const String resposta = http.getString();
    JsonDocument respDoc;
    deserializeJson(respDoc, resposta);
    if (code == 200) {
      msgRetorno = "Site recebeu a leitura";
      http.end();
      return true;
    }
    msgRetorno = String(respDoc["erro"] | "Erro ao enviar leitura");
  } else {
    msgRetorno = "Erro de rede";
  }

  http.end();
  return false;
}

bool apiEnviarHeartbeat() {
  if (!garantirWiFi()) return false;

  JsonDocument doc;
  doc["id_leitor"] = ID_LEITOR_RFID;
  String body;
  serializeJson(doc, body);

  HTTPClient http;
  http.begin("http://" + String(API_HOST) + ":" + String(API_PORT) + "/api/rfid/heartbeat");
  adicionarHeaders(http);
  const int code = http.POST(body);
  if (code == 200) {
    Serial.println("[HEARTBEAT] Leitor online — sinal confirmado pelo servidor.");
    http.end();
    return true;
  }

  Serial.print("[HEARTBEAT] Falha ao atualizar status. HTTP: ");
  Serial.println(code);
  http.end();
  return false;
}

/**
 * Adiciona os headers padrÃ£o da API ao HTTPClient.
 */
void adicionarHeaders(HTTPClient& http) {
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Api-Key", RFID_API_KEY);
  http.addHeader("X-Reader-Id", String(ID_LEITOR_RFID));
  http.setTimeout(TIMEOUT_HTTP);
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// POST /api/rfid/dispositivo/consultar
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
bool apiConsultar(const String& epc, DadosLeitura& dados, String& msgErro) {
  if (!garantirWiFi()) {
    msgErro = "Sem Wi-Fi";
    return false;
  }

  // C-6/M-5: 128 bytes Ã© suficiente para {"epc":"..."}; margem de seguranÃ§a acima dos ~40 mÃ­nimos
  JsonDocument doc;
  doc["epc"] = epc;
  String body;
  serializeJson(doc, body);

  Serial.print("[API] POST consultar: "); Serial.println(body);

  HTTPClient http;
  http.begin(montarUrl("consultar"));
  adicionarHeaders(http);
  int code = http.POST(body);

  if (code > 0) {
    String resp = http.getString();
    Serial.print("[API] "); Serial.print(code); Serial.print(" â†’ "); Serial.println(resp);
    // C-6: 512 bytes para evitar descarte silencioso de campos com nomes longos
    JsonDocument respDoc;
    deserializeJson(respDoc, resp);

    if (code == 200) {
      dados.produto    = String(respDoc["produto"]    | "N/D");
      dados.quantidade = String((int)(respDoc["quantidade"] | 0));
      dados.setor      = String(respDoc["setor"]      | "N/D");
      dados.lote       = String(respDoc["lote"]       | "N/D");
      dados.situacao   = String(respDoc["situacao"]   | "N/D");
      http.end();
      return true;
    } else {
      msgErro = String(respDoc["erro"] | "Nao encontrado");
      http.end();
      return false;
    }
  } else {
    msgErro = "Erro de rede";
    http.end();
    return false;
  }
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// POST /api/rfid/dispositivo/saida
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
bool apiSaida(const String& epc, String& msgRetorno) {
  if (!garantirWiFi()) {
    msgRetorno = "Sem Wi-Fi";
    return false;
  }

  // M-5: 128 bytes para requisiÃ§Ã£o com EPC (margem sobre os ~40 bytes mÃ­nimos)
  JsonDocument doc;
  doc["epc"] = epc;
  String body;
  serializeJson(doc, body);

  Serial.print("[API] POST saida: "); Serial.println(body);

  HTTPClient http;
  http.begin(montarUrl("saida"));
  adicionarHeaders(http);
  int code = http.POST(body);

  if (code > 0) {
    String resp = http.getString();
    Serial.print("[API] "); Serial.print(code); Serial.print(" â†’ "); Serial.println(resp);
    JsonDocument respDoc;
    deserializeJson(respDoc, resp);

    if (code == 200) {
      msgRetorno = respDoc["mensagem"] | "OK";
      http.end();
      return true;
    } else {
      msgRetorno = String(respDoc["erro"] | "Erro desconhecido");
      http.end();
      return false;
    }
  } else {
    msgRetorno = "Erro de rede";
    http.end();
    return false;
  }
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// DELETE /api/rfid/dispositivo/excluir
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
bool apiExcluir(const String& epc, String& msgRetorno) {
  if (!garantirWiFi()) {
    msgRetorno = "Sem Wi-Fi";
    return false;
  }

  // M-5: 128 bytes para requisiÃ§Ã£o com EPC (margem sobre os ~40 bytes mÃ­nimos)
  JsonDocument doc;
  doc["epc"] = epc;
  String body;
  serializeJson(doc, body);

  Serial.print("[API] DELETE excluir: "); Serial.println(body);

  HTTPClient http;
  http.begin(montarUrl("excluir"));
  adicionarHeaders(http);
  // DELETE com body
  http.addHeader("Content-Length", String(body.length()));
  int code = http.sendRequest("DELETE", body);

  if (code > 0) {
    String resp = http.getString();
    Serial.print("[API] "); Serial.print(code); Serial.print(" â†’ "); Serial.println(resp);
    JsonDocument respDoc;
    deserializeJson(respDoc, resp);

    if (code == 200) {
      msgRetorno = respDoc["mensagem"] | "OK";
      http.end();
      return true;
    } else {
      msgRetorno = String(respDoc["erro"] | "Erro desconhecido");
      http.end();
      return false;
    }
  } else {
    msgRetorno = "Erro de rede";
    http.end();
    return false;
  }
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
//  WI-FI
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•

void conectarWiFi() {
  Serial.print("Conectando ao Wi-Fi");

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("Conectando WiFi");

  int tentativas = 0;
  while (WiFi.status() != WL_CONNECTED && tentativas < 20) {
    delay(500);
    Serial.print(".");
    tentativas++;
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.println(" OK!");
    Serial.print("IP: "); Serial.println(WiFi.localIP());
    lcd.setCursor(0, 1);
    lcd.print("IP: ");
    lcd.print(WiFi.localIP());
    delay(1500);
  } else {
    Serial.println("\nFalha no Wi-Fi!");
    lcd.setCursor(0, 1);
    lcd.print("FALHA no WiFi!");
    delay(2000);
    // Continua sem Wi-Fi; erros serÃ£o tratados nas chamadas da API
  }
}
