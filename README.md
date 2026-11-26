# Resencord

Um "Discord" só da sua turma: canais de texto, salas de voz e compartilhamento de tela, rodando no seu próprio servidor.

- **Contas:** cada pessoa cria a sua com usuário e senha. Só entra quem tem o código de convite.
- **Perfil:** foto, nome de exibição e cor. Dá pra trocar a senha e sair da conta.
- **Chat:** histórico salvo e imagens (botão `+`, Ctrl+V ou arrastar). Dá pra apagar as próprias mensagens. Tem `**negrito**`, `*itálico*`, `` `código` `` e links.
- **Voz:** mudo, ensurdecer, volume de cada pessoa e destaque em quem está falando.
- **Tela:** até 1080p/60fps, com áudio, e tela cheia.
- **Atualização automática:** você manda a versão nova pro GitHub e em até 3 minutos ela está no ar pra todo mundo. O navegador de cada pessoa recarrega sozinho. Quem estiver em call recebe o aviso e é atualizado quando sair, sem cair da call.
- **Instala como app:** no Chrome/Edge, use o ícone "Instalar" na barra de endereço. No Android, "Adicionar à tela inicial". No iPhone, Compartilhar → "Adicionar à Tela de Início".

O projeto não usa nenhuma biblioteca externa: só precisa do Node.js 18 ou mais novo.

---

## Colocar no ar na Oracle Cloud

Você vai precisar de 4 coisas: o código num repositório do GitHub, um endereço (domínio) grátis, as portas liberadas na Oracle e um comando rodado na VM.

### 1. Código no GitHub
Crie um repositório (por exemplo `resencord`) e envie esta pasta pra ele. A VM vai baixar o código de lá e conferir atualizações a cada 3 minutos.
Se o repositório for **privado**, a VM vai precisar de um token de acesso. O jeito mais simples é deixar **público**: o código não tem nenhuma senha, porque elas ficam só na VM.

### 2. Endereço grátis (DuckDNS)
Os navegadores só liberam microfone e tela em sites `https://`, e o certificado https precisa de um nome.
1. Entre em https://www.duckdns.org (dá pra entrar com a conta do GitHub).
2. Crie um subdomínio (ex: `minhaturma`, que vira `minhaturma.duckdns.org`).
3. No campo "current ip", coloque o **IP público da VM** (aparece na página da instância na Oracle) e clique em "update ip".

> Sem domínio também funciona: o instalador usa o próprio IP com um certificado da Let's Encrypt (recurso novo deles). Mas com domínio é mais garantido.

### 3. Liberar as portas na Oracle
No painel da Oracle: **Instância → Sub-rede (Subnet) → Security List → Add Ingress Rules**, com origem `0.0.0.0/0`:

| Protocolo | Porta | Pra quê |
|---|---|---|
| TCP | 80 | certificado https |
| TCP | 443 | o site |
| TCP | 3478 | TURN (call pra quem está em 4G/rede restrita) |
| UDP | 3478 | TURN |
| UDP | 49160-49200 | TURN (áudio/vídeo repassado) |

O firewall de dentro da VM o instalador já ajusta sozinho.

### 4. Rodar o instalador na VM
Conecte na VM por SSH (ou pelo "Cloud Shell" da Oracle) e rode, trocando `SEU_USUARIO` e o domínio:

```bash
curl -fsSL https://raw.githubusercontent.com/SEU_USUARIO/resencord/main/deploy/instalar.sh \
  | sudo bash -s -- --repo https://github.com/SEU_USUARIO/resencord --dominio minhaturma.duckdns.org
```

O instalador faz tudo:
- instala o Node.js
- instala o app como serviço, que reinicia sozinho se cair ou se a VM reiniciar
- instala o Caddy, que cuida do https automático
- instala o servidor TURN
- instala o atualizador automático
- libera o firewall da VM

Funciona em Ubuntu e Oracle Linux, tanto em máquina AMD quanto ARM (Ampere).

No final ele mostra o **link de convite**, tipo `https://minhaturma.duckdns.org/?convite=a1b2c3d4e5`. Quem abrir esse link já cai na tela de criar conta com o código preenchido.

### Atualizar o app
É só enviar a mudança pro GitHub (no ramo `main`). A VM confere a cada 3 minutos.
- Pra atualizar na hora: `sudo resencord-atualizar --agora`
- Pra ver o histórico das atualizações: `journalctl -u resencord-atualizar`

### Comandos úteis na VM

```bash
sudo systemctl status resencord           # está rodando?
sudo journalctl -u resencord -f           # log do app ao vivo
sudo journalctl -u caddy -n 50            # log do https (se o site não abrir)
sudo resencord-admin --listar-contas
sudo resencord-admin --resetar-senha USUARIO NOVA_SENHA
sudo resencord-admin --apagar-conta USUARIO
sudo nano /etc/resencord.env              # nome, canais, código de convite
sudo systemctl restart resencord          # depois de mudar o .env
```

Os dados (contas, mensagens e imagens) ficam em `/var/lib/resencord`. Pra fazer backup, copie essa pasta.

---

## Rodar no seu PC (pra testar)

1. Instale o Node.js (https://nodejs.org, versão LTS).
2. **Windows:** dois cliques em `iniciar.bat`. **Mac/Linux:** `node server.js`.
3. Abra http://localhost:3000.

Pra liberar pros amigos sem servidor, use o túnel grátis da Cloudflare: `cloudflared tunnel --url http://localhost:3000`. O link muda toda vez.

## Configurações (variáveis de ambiente)

| Variável | Pra que serve | Padrão |
|---|---|---|
| `CODIGO_CONVITE` | Código pedido pra criar conta. Vazio = qualquer um com o link cria conta | (vazio) |
| `NOME_SERVIDOR` | Nome que aparece no app | `Resencord` |
| `CANAIS_TEXTO` | Canais de texto, separados por vírgula | `geral,jogos,memes` |
| `CANAIS_VOZ` | Salas de voz, separadas por vírgula | `Sala 1,Sala 2` |
| `TURN_URL`, `TURN_USUARIO`, `TURN_SENHA` | Servidor TURN (o instalador configura) | — |
| `PORT`, `HOST` | Porta e endereço | `3000`, todos |
| `DATA_DIR` | Onde ficam contas, mensagens e imagens | `./data` |

## Limites (é feito pra turma pequena)

- Na call, cada pessoa manda o áudio (e a tela) direto pra cada uma das outras. Funciona bem com **até umas 6 a 8 pessoas por sala**. Quem compartilha em 1080p precisa de uns 4 Mbps de upload **por pessoa assistindo**. Se travar, use 720p.
- Áudio da tela: no Chrome/Edge, marque "Compartilhar áudio" na hora de escolher a tela.
- Celular: chat e call funcionam, mas os navegadores de celular não deixam compartilhar a tela.
- O histórico guarda as últimas 1000 mensagens por canal.
