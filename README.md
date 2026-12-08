# Resencord

Um "Discord" só da sua turma: canais de texto, salas de voz e compartilhamento de tela, rodando no seu próprio servidor.

- **Contas:** cada pessoa cria a sua com usuário e senha. Só entra quem tem o código de convite.
- **Perfil (igual ao do Discord):** foto, nome, cor, **banner** (imagem ou cor, GIF animado também vale), **pronomes**, **Sobre mim** (com negrito, itálico e links) e **tema de cores** do cartão. Clique em qualquer pessoa (lista de membros, nome ou foto numa mensagem, gente na call) pra abrir o cartão dela, com "Membro desde", o que está jogando, em qual call está e um campo pra mandar mensagem direta na hora. O botão direito continua abrindo o menu de volume, silenciar e banir. Dá pra trocar a senha e sair da conta.
- **GIFs:** botão **GIF** ao lado do emoji. Mostra os GIFs em alta, categorias (Rindo, Triste, Comemorando…) e busca na internet. A estrela guarda nos **Favoritos**, que ficam salvos na conta (valem em qualquer aparelho). Shift+clique manda sem fechar. Precisa de uma chave grátis (veja "Ligar os GIFs" mais abaixo).
- **Voltar e avançar entre conversas:** os **botões laterais do mouse (M4/M5)** voltam e avançam entre os canais e DMs que você abriu, igual ao navegador. Também funciona com **Alt+←/Alt+→** e com as teclas de voltar/avançar do teclado. Se o botão lateral estiver sendo usado no aperte-para-falar, ele não troca de conversa.
- **Chat:** histórico salvo. Clicar numa imagem abre um visor dentro do app, com zoom pela roda do mouse e dá pra arrastar. Passe o mouse numa mensagem (ou clique com o botão direito) pra **responder**, **reagir com emoji**, **editar** (ou seta pra cima com a caixa vazia), **fixar** e apagar. Tem `**negrito**`, `*itálico*`, `~~riscado~~`, `||spoiler||`, `` `código` ``, blocos ```` ``` ```` e links.
- **Menções e não lidas:** `@nome` (o app sugere enquanto você digita) e `@todos`. Quem é mencionado ou respondido recebe som e notificação mesmo com o canal silenciado, e vê um contador vermelho no canal. Canais com mensagem nova ficam em negrito, e isso fica salvo no servidor (vale em qualquer aparelho). Botão direito num canal: **Silenciar canal** ou **Marcar como lido**.
- **Busca:** campo "Buscar" no topo procura em todas as mensagens, inclusive as antigas. Filtros: `de:usuario`, `em:canal`, `tem:imagem`, `tem:arquivo`, `tem:link`, `tem:video`, `tem:audio`, `tem:enquete`. Clicar num resultado pula pra mensagem.
- **Fixadas:** o alfinete no topo mostra as mensagens fixadas do canal (IP de servidor, senha do Wi-Fi, combinados).
- **Histórico longo:** o app abre com as 150 últimas mensagens e carrega as anteriores ao rolar pra cima. O servidor guarda as últimas 3000 por canal.
- **Arquivos:** qualquer tipo, até 50 MB (botão `+`, Ctrl+V ou arrastar). Vídeos e áudios tocam no chat; o resto aparece com botão de baixar. Arquivos nunca abrem como página do site (proteção contra arquivo malicioso).
- **Mensagem de voz:** segure o microfone ao lado da caixa de texto, fale e solte. Arrastar o mouse pra longe cancela.
- **Prévia de links:** links do YouTube viram miniatura com player; sites mostram título, descrição e imagem. O servidor nunca acessa endereços internos da VM pra gerar prévia.
- **Mensagens diretas:** botão direito numa pessoa → "Mandar mensagem direta". Só vocês dois veem.
- **Enquetes:** botão `+` → "Criar enquete", ou `/enquete Pergunta? | opção 1 | opção 2`. Escolha única ou várias.
- **Eventos e lembretes:** botão `+` → "Marcar evento", ou direto no chat: `/lembrar 21h ranked`, `/lembrar amanhã 20h filme`, `/lembrar sexta 19h churrasco`, `/lembrar em 30 min pizza`. Quem vai clica em "Eu vou", e na hora o bot avisa todo mundo do canal com som e notificação.
- **Status:** online, ausente, não perturbe e invisível, mais uma frase personalizada. Clique no seu nome, no canto de baixo. O app marca ausente sozinho depois de 10 minutos parado (menos durante call). No "não perturbe" ficam sem som e sem notificação as mensagens novas.
- **Volume por pessoa:** botão direito em alguém mostra o volume dessa pessoa (0 a 200%) e a opção **Silenciar (só pra você)**.
- **Supressão de ruído com IA (igual ao Discord):** o microfone passa pelo [RNNoise](https://github.com/xiph/rnnoise) (rede neural da Xiph.Org, licença BSD), que separa a voz do resto e tira teclado, mouse, ventilador, cachorro, conversa no fundo e chiado **também enquanto você fala**. Com "Silêncio entre as falas" ligado, tudo que não é voz vira silêncio total. Atrasa a voz em ~20 ms. O `.wasm` é compilado do código oficial pelo GitHub Actions (`.github/workflows/rnnoise.yml`), que também testa com fala + ruído, e fica em `public/rnnoise/`. Em Configurações → Voz dá pra trocar pra **Clássica** (filtro espectral próprio, só ruído constante) ou desligar. Se a IA não carregar, a clássica assume sozinha. Marque "Ouvir meu microfone durante o teste" pra comparar com fone.
- **Corte entre as falas:** nas configurações, "Cortar sons entre as falas" vai de 0 a 100 e tem modo automático. A opção "Ignorar cliques de teclado e mouse" barra o som do teclado entre as falas; enquanto a pessoa fala e digita ao mesmo tempo, um pouco do clique ainda passa. Use "Testar microfone" pra ajustar: a barra fica verde quando o som passa.
- **Sons do app:** sons novos pra entrar e sair da call, alguém entrar/sair, mensagem, menção, mensagem direta, abrir e fechar a transmissão de tela (sua e dos outros), mutar/desmutar e ensurdecer. Volume próprio em Configurações → Voz, com botões pra ouvir cada som. Dá pra ligar um som ao enviar mensagem.
- **Contador no ícone:** com menção ou mensagem direta não lida, aparece uma **bolinha vermelha com o número** em cima do ícone do Resencord na barra de tarefas do Windows (e no ícone da aba). Só mensagem nova num canal = bolinha sem número.
- **Monitor do servidor (admin):** Configurações → Administração → **Monitor do servidor**. Mostra CPU, memória, disco e rede da VM com gráficos ao vivo (atualiza a cada 2 s), quem está online, quem está em cada sala, mensagens, tamanho dos arquivos e dos backups, quando foi o último backup, o que está configurado (TURN, GIFs, convite) e os **logs do servidor** (com filtro de erros e botão de copiar).
- **Administração:** a primeira conta criada vira administradora. Quem é admin pode banir e desbanir pessoas, dar ou tirar o cargo de admin, apagar qualquer mensagem e gerar outro código de convite, tudo em Configurações → Administração (ou no botão direito numa pessoa).
- **Freio de flood:** se alguém manda mensagem demais seguida (por padrão, mais de 10 em 8 segundos), a mensagem é segurada e volta pra caixa de texto com um aviso pra esperar uns segundos. Ninguém é silenciado nem castigado. Em Configurações → Administração dá pra mudar o limite, ligar filtros extras (mensagem repetida, menções em massa, linhas demais, links de conta nova; todos desligados por padrão) e ligar o **modo lento** por canal. Também há limites folgados pra reações, uploads, soundboard, edição, criação de contas (5 por internet por hora) e conexões que mandam centenas de mensagens por segundo (são derrubadas).
- **Esqueci minha senha (sem e-mail):** toda conta ganha um **código de recuperação** (16 letras e números) quando é criada. Na tela de login, "Esqueceu sua senha?" pede o usuário, o código e a senha nova; usou, o código troca por outro. Dá pra gerar outro em Configurações → Código de recuperação (pede a senha). Quem não tem o código pede pra um **admin**: botão direito na pessoa → **Link de nova senha** (vale 24 h e uma vez só; o admin manda pela conversa que quiser). Trocar a senha desconecta todos os aparelhos da conta. Tentativas erradas travam por internet e por conta. No servidor ainda existe o comando `node server.js --resetar-senha usuario novaSenha`.
- **Uma vez só na call:** a mesma conta não fica duas vezes na call. Entrar por outra aba ou aparelho tira a anterior, que avisa o porquê.
- **Transmitir a tela pelo celular (app de Android):** o botão de tela aparece no app. O Android pede permissão, captura a tela e manda pro pessoal da call (até 15 quadros por segundo; gira junto com o celular). Pelo navegador do celular não dá: o Chrome do Android não deixa sites capturarem a tela.
- **Voz:** mudo, ensurdecer, volume de cada pessoa e destaque em quem está falando.
- **Aperte para falar:** em Configurações → Voz, escolha "Aperte para falar" e a tecla (ou um botão lateral do mouse). No app de Windows funciona com o jogo na frente; no navegador, só com o Resencord na tela.
- **Chat da sala:** cada sala de voz tem o próprio chat, que abre do lado da call (botão de balão). Fica salvo como um canal normal.
- **Soundboard:** botão de nota musical na call. Vem com 8 sons e qualquer um pode adicionar os seus (MP3/OGG/WAV de até 2 MB e 20 s). Todo mundo da sala ouve; quem você silenciou não toca som pra você. O volume dos sons é separado.
- **Assistir junto:** botão de tela com play na call. Cole um link do YouTube e todo mundo da sala vê o mesmo vídeo no mesmo ponto. Qualquer um pode pausar, pular ou trocar, e o volume é de cada um. Quem entra depois cai no ponto certo.
- **Clipes:** com alguém transmitindo a tela, o app guarda os últimos segundos. O botão de tesoura (ou **Ctrl+Shift+X** no app de Windows) salva pelo menos os últimos 30 segundos, com o som da call. Dá pra ver, baixar ou mandar no chat. No app vem ligado; no navegador, ligue em Configurações → Voz.
- **Dispositivos de áudio:** dá pra escolher o microfone e a saída (fone ou caixa de som) e trocar no meio da call. Tem medidor pra testar o microfone e botão pra testar o som. Atalho: botão direito no ícone do microfone ou do fone.
- **Tela:** até 1080p/60fps, com áudio, e tela cheia.
- **Atualização automática:** você manda a versão nova pro GitHub e em até 3 minutos ela está no ar pra todo mundo. O app de cada pessoa recarrega sozinho na hora. Quem estiver em call cai por alguns segundos e volta sozinho pra mesma sala. (Pra esperar a call acabar antes de atualizar, coloque `ESPERAR_CALL=1` no `/etc/resencord.env`.)
- **App de Android:** baixe o [Resencord.apk](https://github.com/FogzDEV/resencord/releases/download/android/Resencord.apk) no celular e instale. Gavetas de canais e membros (deslize o dedo), botão voltar, call continua com a tela apagada (aviso fixo "Na call"), alto-falante/auricular e notificação de mensagem nova enquanto o app está aberto em segundo plano. O app abre o site, então as novidades chegam sozinhas; o APK é gerado pela pasta `celular/`.
- **Instala como app:** no Chrome/Edge, use o ícone "Instalar" na barra de endereço. No iPhone, Compartilhar → "Adicionar à Tela de Início".

O servidor não usa nenhuma biblioteca externa: só precisa do Node.js 18 ou mais novo.

## App de computador (Windows)

Além do site, tem um app de Windows com instalador: **[Resencord-Setup.exe](https://github.com/FogzDEV/resencord/releases/latest/download/Resencord-Setup.exe)**. O link também aparece nas configurações do site, no botão "Baixar app para Windows".

O app abre o mesmo Resencord numa janela própria, então o chat e a call atualizam sozinhos junto com o servidor. Além disso, ele tem:
- **Escolher a tela:** uma janela própria pra escolher a tela ou a janela a transmitir, com miniaturas.
- **Som do PC na transmissão:** dá pra mandar o som do jogo ou do filme junto. Se alguém ouvir eco da própria voz, desmarque a opção.
- **Atalhos dentro do jogo:** em Configurações → Voz → *Atalhos globais* você escolhe as teclas pra silenciar, ensurdecer e salvar clipe (funcionam com o jogo em primeiro plano). Silenciar e ensurdecer vêm desligados: o antigo Ctrl+Shift+M era agachar + correr em muito jogo e mutava a pessoa sem querer. Quando um atalho global muta, aparece um aviso dizendo qual tecla foi. A tecla do aperte-para-falar também funciona dentro do jogo.
- **Jogando agora:** o app vê qual jogo está aberto e mostra "Jogando X" embaixo do seu nome. Reconhece jogos da Steam, Epic, Riot, Xbox, EA, Ubisoft e GOG, além de uma lista de jogos populares. Dá pra desligar em Configurações → Voz.
- **Bandeja do sistema:** fechar a janela deixa o app rodando perto do relógio. Pelo menu de lá dá pra marcar "Iniciar com o Windows".
- **Notificações:** aviso de mensagem nova, o ícone pisca e ganha a **bolinha vermelha com o número de menções** na barra de tarefas.
- **Botões laterais do mouse:** voltam e avançam entre as conversas.
- **Call sem engasgo:** a call e a transmissão continuam lisas com a janela minimizada.
- **Atualiza sozinho:** quando sai uma versão nova do programa, ele baixa e instala ao fechar.

O instalador é montado automaticamente pelo GitHub (aba **Actions**) sempre que algo muda na pasta `desktop/`. Pra lançar uma versão nova do programa, aumente o `"version"` em `desktop/package.json` (ex.: `1.0.0` → `1.0.1`). Mudanças só no site **não** precisam de versão nova do programa.

> O instalador não tem assinatura digital paga, então na primeira vez o Windows pode mostrar "O Windows protegeu o computador". Clique em **Mais informações → Executar assim mesmo**.

## Ligar os GIFs

A busca de GIFs usa um serviço grátis de fora (o Tenor, que o Discord usava, fechou a API em junho de 2026). Funciona com a **KLIPY** (recomendado, grátis pra sempre) ou com o **GIPHY**:

1. Crie uma conta de desenvolvedor em **[klipy.com/developers](https://klipy.com/developers)** e gere uma chave de API (no GIPHY: [developers.giphy.com](https://developers.giphy.com)).
2. No Resencord, com uma conta de admin: **Configurações → Administração → GIFs**, escolha KLIPY ou GIPHY, cole a chave e clique em **Salvar**. O servidor testa a chave antes de guardar.

Pronto: o botão GIF passa a funcionar pra todo mundo na hora. A chave fica só na VM (`data/segredos.json`) e **não vai no backup** baixável. Se preferir, também dá pra colocar `KLIPY_KEY=...` (ou `GIPHY_KEY=...`) no `/etc/resencord.env` e reiniciar.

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
sudo resencord-admin --tornar-admin USUARIO     # dar cargo de admin pela VM
sudo resencord-admin --desbanir USUARIO
sudo resencord-admin --apagar-conta USUARIO
sudo resencord-admin --backup                   # backup agora
sudo resencord-admin --restaurar ARQUIVO.json.gz  # voltar um backup
sudo nano /etc/resencord.env              # nome, canais, código de convite
sudo systemctl restart resencord          # depois de mudar o .env
```

Os dados (contas, mensagens e arquivos) ficam em `/var/lib/resencord`.

**Backup:** todo dia o servidor salva mensagens, contas e configurações em `/var/lib/resencord/backups` e guarda os últimos 14 dias. Quem é admin também pode clicar em **Baixar backup** (Configurações → Administração) e guardar uma cópia no PC. Pra voltar um backup: `sudo resencord-admin --restaurar /var/lib/resencord/backups/resencord-AAAA-MM-DD.json.gz` (os dados de antes ficam guardados numa pasta ao lado). Os arquivos enviados (fotos, vídeos) não entram no backup diário; pra eles, copie a pasta `uploads`.

Pra guardar o backup também fora da VM, crie um bucket no Object Storage da Oracle com um link pré-autenticado de escrita e coloque em `BACKUP_URL` no `/etc/resencord.env`.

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
| `BACKUP_URL` | Link com permissão de escrita (ex: link pré-autenticado de um bucket da Oracle, terminando em `/o/`) pra mandar o backup diário pra fora da VM | (vazio) |
| `PREVIAS` | `0` desliga as prévias de links | ligado |

## Limites (é feito pra turma pequena)

- Na call, cada pessoa manda o áudio (e a tela) direto pra cada uma das outras. Funciona bem com **até umas 6 a 8 pessoas por sala**. Quem compartilha em 1080p precisa de uns 4 Mbps de upload **por pessoa assistindo**. Se travar, use 720p.
- Áudio da tela: no Chrome/Edge, marque "Compartilhar áudio" na hora de escolher a tela.
- Celular: chat e call funcionam, mas o Android/iPhone não deixam compartilhar a tela por um site ou WebView. Notificação com o app totalmente fechado precisaria de Firebase (não configurado).
- O histórico guarda as últimas 3000 mensagens por canal.
- Assistir junto usa o player do YouTube; vídeos em que o dono bloqueou a reprodução fora do YouTube não tocam.
