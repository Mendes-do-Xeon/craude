# CRAUDE — by Mendes

![CRAUDE — by Mendes](./assets/craude-banner.jpg)

> **Copiloto pessoal multimodal em tempo real** para Windows — enxerga sua tela ao vivo, conversa por voz natural, comenta jogadas sozinho, pesquisa no Google na hora e flutua como Mini Orbe sobre seus jogos.
>
> **Criado e assinado por Mendes** • 100% **TypeScript / Node.js / React / Electron** (zero Python).

![Painel CRAUDE 3 Colunas](./assets/craude-dashboard.png)

---

## Principais Recursos

- **Visão de Tela Nativa (`O QUE ELE ESTÁ VENDO`)**: captura direta de monitores e janelas do Windows (sem travamentos de WebRTC), com preview ao vivo, contador de frames, uptime, contagem de falas e detecção da janela em foco.
- **`ANALISA AGORA (F8)`**: atalho global do Windows que funciona inclusive dentro de jogos — tira um snapshot nítido da tela e analisa em voz alta na hora.
- **`MODO JOGO` & `FALA SOZINHO`**:
  - **Modo Jogo**: respostas ultra-curtas estilo callout de partida.
  - **Fala Sozinho**: detector de mudanças na tela que faz a **CRAUDE** comentar jogadas espontaneamente (xadrez, poker, jogos, código). Também ativável por voz (*"fala sozinho"* / *"para de falar sozinho"*).
- **5 Personalidades em 1 Clique** (todas com voz feminina expressiva configurável):
  - **Craude** (equilibrada, rápida e afiada)
  - **Parceiro** (clima leve de call no Discord)
  - **Coisa Ruim** (sarcástica, ácida e rápida no gatilho)
  - **Amorosa** (carinhosa, provocante e cheia de charme)
  - **Arquiteto** (engenharia sênior cirúrgica para código e debugging)
- **Cérebro Gemini Live (`v1beta`) + Busca no Google**: áudio bidirecional nativo (`16 kHz` entrada / `24 kHz` saída), interrupção instantânea (**`CALA A BOCA`**), compressão automática de contexto para sessões longas de vídeo e fallback bidirecional entre **`gemini-live-1`** e **`gemini-4-live`**.
- **Fallback Local Offline (GPU + Ollama)**: suporte a modelos locais no Ollama (ex.: `qwen3:8b` para texto e `qwen2.5vl:7b` para visão) + voz neural PT-BR via **Edge-TTS** sem custo de API.
- **Áudio com Ganho até 150%** + seletor de microfone e saída de som + modo **Mini Orbe Flutuante (`Alt + J`)** + **Watchdog `Vigia`** de auto-restart.

---

## Tutorial Passo a Passo: Como Conseguir sua Chave API do Gemini (`GEMINI_API_KEY`)

Sua chave de API fica **somente na sua máquina** (salva localmente em `data/config.json`, ignorada pelo Git). Siga estes 4 passos rápidos:

### Passo 1 — Acesse o Google AI Studio
1. Abra **[https://aistudio.google.com/apikey](https://aistudio.google.com/apikey)** no navegador.
2. Faça login com sua conta Google.

### Passo 2 — Crie a Chave de API
1. Clique no botão **"Create API key"** (*Criar chave de API*).
2. Selecione um projeto existente do Google Cloud ou clique em **"Create API key in new project"**.
3. Copie a chave gerada (ela começa com `AIza...` ou `AQ....`).

### Passo 3 — Escolha entre Faixa Gratuita (`Free tier`) ou Paga (`Paid tier`)
- **Para usar de graça (`Free tier`)**: não precisa cadastrar cartão — na aba **APIs** do **CRAUDE**, selecione o modelo **`gemini-4-live (Free tier)`**. Quando atingir o limite diário gratuito, a API apenas pausa sem gerar cobrança.
- **Para usar o `gemini-live-1` (`Paid tier`)**: ative o faturamento *Pay-as-you-go* no projeto do AI Studio / Google Cloud (ou use os créditos gratuitos de avaliação do Google Cloud) e selecione **`gemini-live-1`** na aba **APIs**.

### Passo 4 — Cole a Chave Direto no CRAUDE
1. Com o **CRAUDE** aberto, clique na aba **`APIs`** (coluna da direita).
2. Cole sua chave no campo **Google Gemini API Key** e clique em **Salvar Chave**.
3. Clique no botão laranja **`Ligar`** no topo direito (ou aperte **`F8`**) — pronto!

> **Alternativa 100% Offline (Sem Chave API):** Instale o [Ollama](https://ollama.com), baixe `ollama pull qwen3:8b` (e opcionalmente `ollama pull qwen2.5vl:7b` para visão offline) e clique em **Ligar** — o **CRAUDE** detecta sua GPU local automaticamente.

---

## Como Instalar e Rodar

### Pré-requisitos
- **Windows 10 / 11**
- **[Node.js 20+](https://nodejs.org/)**

### Instalação
```powershell
git clone https://github.com/Mendes-do-Xeon/craude.git
cd craude
npm install
npm run build
```

### Formas de Iniciar
```powershell
# 1. Abrir o aplicativo Desktop Electron (sobe o servidor 3945 automaticamente + F8 global + Mini Orbe)
npm run start:electron

# 2. Modo desenvolvimento com Hot Reload (Servidor + Vite + Electron)
npm run dev

# 3. Rodar apenas no navegador (abra http://localhost:3945 no Chrome)
npm start

# 4. Rodar com Watchdog "Vigia" (reinicia o servidor em 2s se cair)
npm run vigia
```

---

## Atalhos Rápidos
| Atalho | Ação |
| :--- | :--- |
| **`F8`** | **ANALISA AGORA** — captura a tela atual (mesmo dentro de jogos) e comenta em voz alta |
| **`Alt + J`** | Alterna entre o **Painel 3 Colunas** e o **Mini Orbe Flutuante** |

---

## Créditos & Assinatura

Projeto idealizado e assinado por **Mendes**.
