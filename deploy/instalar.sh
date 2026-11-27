#!/usr/bin/env bash
# Instalador do Resencord para uma VM Linux (feito pensando na Oracle Cloud:
# Ubuntu ou Oracle Linux, processador AMD/Intel ou ARM/Ampere).
#
# Primeira instalação:
#   curl -fsSL https://raw.githubusercontent.com/USUARIO/resencord/main/deploy/instalar.sh \
#     | sudo bash -s -- --repo https://github.com/USUARIO/resencord --dominio minharesencord.duckdns.org
#
# Opções:
#   --repo URL       repositório git do app (obrigatório na primeira vez)
#   --dominio NOME   domínio que aponta pra VM (ex: minharesencord.duckdns.org). Se omitir, usa o IP público
#                    (certificado https de IP é recurso novo da Let's Encrypt; domínio é mais garantido)
#   --nome "Nome"    nome do servidor que aparece no app (padrão "Resencord")
#   --ramo NOME      ramo do git a acompanhar (padrão main)
#   --sem-turn       não instala o servidor TURN (não recomendado)
#
# Pode rodar de novo quando quiser (por exemplo pra trocar o domínio): mantém contas, mensagens e o código de convite.
set -euo pipefail

REPO_ARG="" DOMINIO_ARG="" NOME_ARG="" RAMO_ARG="" TURN=1
while [ $# -gt 0 ]; do
  case "$1" in
    --repo) REPO_ARG="$2"; shift 2 ;;
    --dominio) DOMINIO_ARG="$2"; shift 2 ;;
    --nome) NOME_ARG="$2"; shift 2 ;;
    --ramo) RAMO_ARG="$2"; shift 2 ;;
    --sem-turn) TURN=0; shift ;;
    *) echo "Opção desconhecida: $1"; exit 1 ;;
  esac
done

APP=/opt/resencord
DADOS=/var/lib/resencord
ENVF=/etc/resencord.env
PORTA=3000
TURN_MIN=49160
TURN_MAX=49200

passo() { printf '\n\033[1;35m==> %s\033[0m\n' "$*"; }
falha() { printf '\n\033[1;31mERRO: %s\033[0m\n' "$*" >&2; exit 1; }
aleatorio() { od -An -N"$1" -tx1 /dev/urandom | tr -d ' \n'; }

[ "$(id -u)" = 0 ] || falha "Rode com sudo."

# ------------------------------------------------------------ configuração anterior (se houver)
REPO="" DOMINIO="" NOME_SERVIDOR="" RAMO="" CODIGO_CONVITE="" TURN_SENHA=""
if [ -f "$ENVF" ]; then
  # shellcheck disable=SC1090
  . "$ENVF"
fi
REPO="${REPO_ARG:-$REPO}"
RAMO="${RAMO_ARG:-${RAMO:-main}}"
NOME_SERVIDOR="${NOME_ARG:-${NOME_SERVIDOR:-Resencord}}"
CODIGO_CONVITE="${CODIGO_CONVITE:-$(aleatorio 5)}"
TURN_SENHA="${TURN_SENHA:-$(aleatorio 16)}"

# ------------------------------------------------------------ memória extra (VMs de 1 GB)
MEM_MB="$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)"
if [ "$MEM_MB" -lt 2000 ] && [ "$(awk 'NR>1' /proc/swaps | wc -l)" -eq 0 ]; then
  passo "Pouca RAM (${MEM_MB} MB): criando 2 GB de swap"
  fallocate -l 2G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# ------------------------------------------------------------ pacotes
passo "Instalando pacotes básicos"
if command -v apt-get >/dev/null; then
  PM=apt
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -y -q
elif command -v dnf >/dev/null; then PM=dnf
elif command -v yum >/dev/null; then PM=yum
else falha "Sistema não suportado (precisa de apt, dnf ou yum)."
fi
instalar() { if [ "$PM" = apt ]; then apt-get install -y -q "$@"; else "$PM" install -y -q "$@"; fi; }
instalar git curl tar ca-certificates

case "$(uname -m)" in
  x86_64|amd64) ARQ_NODE=x64 ARQ_CADDY=amd64 ;;
  aarch64|arm64) ARQ_NODE=arm64 ARQ_CADDY=arm64 ;;
  *) falha "Processador $(uname -m) não suportado." ;;
esac

IP_PUBLICO="$(curl -fsS --max-time 10 https://api.ipify.org || curl -fsS --max-time 10 https://ifconfig.me || true)"
IP_PRIVADO="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i = 1; i < NF; i++) if ($i == "src") print $(i + 1)}' | head -n1)"
[ -n "$IP_PUBLICO" ] || falha "Não consegui descobrir o IP público da VM."
DOMINIO="${DOMINIO_ARG:-${DOMINIO:-$IP_PUBLICO}}"
E_IP=0
if [[ "$DOMINIO" =~ ^[0-9.]+$ ]]; then E_IP=1; fi

# ------------------------------------------------------------ Node.js
NODE=""
for n in /opt/node/bin/node "$(command -v node || true)"; do
  if [ -n "$n" ] && [ -x "$n" ] && [ "$("$n" -p 'process.versions.node.split(".")[0]')" -ge 18 ]; then NODE="$n"; break; fi
done
if [ -z "$NODE" ]; then
  passo "Instalando Node.js 22"
  ARQ="$(curl -fsSL https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt | grep "linux-$ARQ_NODE.tar.gz\$" | awk '{print $2}' | head -n1)"
  [ -n "$ARQ" ] || falha "Não achei o Node.js pra baixar."
  curl -fsSL "https://nodejs.org/dist/latest-v22.x/$ARQ" -o /tmp/node.tgz
  rm -rf /opt/node && mkdir -p /opt/node
  tar -xzf /tmp/node.tgz -C /opt/node --strip-components=1
  rm -f /tmp/node.tgz
  ln -sf /opt/node/bin/node /usr/local/bin/node
  NODE=/opt/node/bin/node
fi
echo "Node: $("$NODE" -v)"

# ------------------------------------------------------------ código do app
passo "Baixando o app"
if [ -d "$APP/.git" ]; then
  [ -z "$REPO_ARG" ] || git -C "$APP" remote set-url origin "$REPO"
  git -C "$APP" fetch -q origin "$RAMO"
  git -C "$APP" reset -q --hard "origin/$RAMO"
else
  [ -n "$REPO" ] || falha "Use --repo https://github.com/SEU_USUARIO/resencord na primeira instalação."
  rm -rf "$APP"
  git clone -q --branch "$RAMO" "$REPO" "$APP"
fi
echo "Versão: $(git -C "$APP" log -1 --format='%h %s')"

id resencord >/dev/null 2>&1 || useradd --system --home-dir "$DADOS" --shell /usr/sbin/nologin resencord
mkdir -p "$DADOS"
chown -R resencord:resencord "$DADOS"
chmod 750 "$DADOS"

TURN_URL=""
if [ "$TURN" = 1 ]; then TURN_URL="turn:$IP_PUBLICO:3478?transport=udp,turn:$IP_PUBLICO:3478?transport=tcp"; fi

cat > "$ENVF" <<EOF
# Configuração do Resencord. Depois de mudar: sudo systemctl restart resencord
NOME_SERVIDOR="$NOME_SERVIDOR"
CODIGO_CONVITE="$CODIGO_CONVITE"
CANAIS_TEXTO="${CANAIS_TEXTO:-geral,jogos,memes}"
CANAIS_VOZ="${CANAIS_VOZ:-Sala 1,Sala 2}"
TURN_URL="$TURN_URL"
TURN_USUARIO="resencord"
TURN_SENHA="$TURN_SENHA"
PORT="$PORTA"
HOST="127.0.0.1"
DATA_DIR="$DADOS"
# usados pelo instalador e pelo atualizador automático
REPO="$REPO"
RAMO="$RAMO"
DOMINIO="$DOMINIO"
EOF
chmod 640 "$ENVF"
chgrp resencord "$ENVF"

# ------------------------------------------------------------ serviço do app
passo "Configurando o serviço do app"
cat > /etc/systemd/system/resencord.service <<EOF
[Unit]
Description=Resencord (chat, voz e tela)
After=network-online.target
Wants=network-online.target

[Service]
User=resencord
Group=resencord
EnvironmentFile=$ENVF
WorkingDirectory=$APP
ExecStart=$NODE $APP/server.js
Restart=always
RestartSec=2
NoNewPrivileges=true
ProtectSystem=full
ProtectHome=true
PrivateTmp=true
ReadWritePaths=$DADOS

[Install]
WantedBy=multi-user.target
EOF

# atualizador automático: confere o GitHub a cada 3 minutos
cat > /usr/local/bin/resencord-atualizar <<'EOF'
#!/usr/bin/env bash
# Baixa a versão nova do GitHub e reinicia o app. Os apps recarregam e voltam sozinhos pra call.
# (Com ESPERAR_CALL=1 no /etc/resencord.env, espera a call acabar, no máximo 3 horas; --agora força.)
set -euo pipefail
# shellcheck disable=SC1091
. /etc/resencord.env
cd /opt/resencord
git fetch -q origin "$RAMO"
[ "$(git rev-parse HEAD)" != "$(git rev-parse "origin/$RAMO")" ] || exit 0
MARCA="$DATA_DIR/.atualizacao-pendente"
EM_VOZ="$(curl -fsS --max-time 5 "http://127.0.0.1:$PORT/status" 2>/dev/null | sed -n 's/.*"emVoz":\([0-9]*\).*/\1/p')"
if [ "${EM_VOZ:-0}" -gt 0 ] && [ "${1:-}" != "--agora" ]; then
  [ -f "$MARCA" ] || date +%s > "$MARCA"
  if [ $(( $(date +%s) - $(cat "$MARCA") )) -lt 10800 ]; then
    echo "Tem $EM_VOZ pessoa(s) em call; atualizo quando sair todo mundo."
    exit 0
  fi
fi
rm -f "$MARCA"
git reset -q --hard "origin/$RAMO"
systemctl restart resencord
echo "Atualizado para: $(git log -1 --format='%h %s')"
EOF
chmod 755 /usr/local/bin/resencord-atualizar

cat > /etc/systemd/system/resencord-atualizar.service <<'EOF'
[Unit]
Description=Atualiza o Resencord a partir do GitHub
After=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/local/bin/resencord-atualizar
EOF
cat > /etc/systemd/system/resencord-atualizar.timer <<'EOF'
[Unit]
Description=Confere atualizações do Resencord a cada 3 minutos

[Timer]
OnBootSec=2min
OnUnitActiveSec=3min

[Install]
WantedBy=timers.target
EOF

# comandos de administração (resetar senha etc.)
cat > /usr/local/bin/resencord-admin <<EOF
#!/usr/bin/env bash
# Uso: sudo resencord-admin --listar-contas | --resetar-senha USUARIO NOVA_SENHA | --backup | --restaurar ARQUIVO
set -e
[ "\$(id -u)" = 0 ] || { echo "Rode com sudo."; exit 1; }
systemctl stop resencord
runuser -u resencord -- env DATA_DIR=$DADOS $NODE $APP/server.js "\$@" || true
systemctl start resencord
EOF
chmod 755 /usr/local/bin/resencord-admin

# ------------------------------------------------------------ TURN (coturn)
if [ "$TURN" = 1 ]; then
  passo "Instalando o servidor TURN (ajuda quem está em 4G/5G ou rede restrita)"
  if [ "$PM" != apt ] && ! "$PM" list installed coturn >/dev/null 2>&1; then
    instalar "oracle-epel-release-el$(rpm -E %rhel)" >/dev/null 2>&1 || instalar epel-release >/dev/null 2>&1 || true
  fi
  instalar coturn
  CONF_TURN=/etc/turnserver.conf
  [ -d /etc/coturn ] && CONF_TURN=/etc/coturn/turnserver.conf
  cat > "$CONF_TURN" <<EOF
listening-port=3478
listening-ip=$IP_PRIVADO
relay-ip=$IP_PRIVADO
external-ip=$IP_PUBLICO/$IP_PRIVADO
min-port=$TURN_MIN
max-port=$TURN_MAX
fingerprint
lt-cred-mech
user=resencord:$TURN_SENHA
realm=resencord
no-tls
no-dtls
no-cli
no-multicast-peers
allowed-peer-ip=$IP_PRIVADO
denied-peer-ip=0.0.0.0-0.255.255.255
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=100.64.0.0-100.127.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
user-quota=12
total-quota=120
syslog
EOF
  chmod 640 "$CONF_TURN"
  if getent group turnserver >/dev/null; then chgrp turnserver "$CONF_TURN"; elif getent group coturn >/dev/null; then chgrp coturn "$CONF_TURN"; fi
  [ -f /etc/default/coturn ] && sed -i 's/^#\?TURNSERVER_ENABLED=.*/TURNSERVER_ENABLED=1/' /etc/default/coturn
  systemctl enable -q coturn
  systemctl restart coturn
fi

# ------------------------------------------------------------ Caddy (https automático)
passo "Instalando o Caddy (https automático)"
if [ ! -x /usr/local/bin/caddy ]; then
  curl -fsSL "https://caddyserver.com/api/download?os=linux&arch=$ARQ_CADDY" -o /usr/local/bin/caddy
  chmod 755 /usr/local/bin/caddy
fi
id caddy >/dev/null 2>&1 || useradd --system --home-dir /var/lib/caddy --create-home --shell /usr/sbin/nologin caddy
mkdir -p /etc/caddy /var/lib/caddy
chown caddy:caddy /var/lib/caddy

if [ "$E_IP" = 1 ]; then
  cat > /etc/caddy/Caddyfile <<EOF
# Sem domínio: certificado de IP da Let's Encrypt (perfil "shortlived", renovado sozinho)
https://$DOMINIO {
	tls {
		issuer acme {
			profile shortlived
		}
	}
	encode gzip
	reverse_proxy 127.0.0.1:$PORTA
}
EOF
else
  cat > /etc/caddy/Caddyfile <<EOF
$DOMINIO {
	encode gzip
	reverse_proxy 127.0.0.1:$PORTA
}
EOF
fi
/usr/local/bin/caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1 || {
  /usr/local/bin/caddy validate --config /etc/caddy/Caddyfile || true
  falha "Configuração do Caddy inválida (veja acima)."
}

cat > /etc/systemd/system/caddy.service <<'EOF'
[Unit]
Description=Caddy
After=network-online.target
Wants=network-online.target

[Service]
Type=notify
User=caddy
Group=caddy
Environment=HOME=/var/lib/caddy
ExecStart=/usr/local/bin/caddy run --environ --config /etc/caddy/Caddyfile
ExecReload=/usr/local/bin/caddy reload --config /etc/caddy/Caddyfile --force
TimeoutStopSec=5s
LimitNOFILE=1048576
PrivateTmp=true
ProtectSystem=full
AmbientCapabilities=CAP_NET_BIND_SERVICE

[Install]
WantedBy=multi-user.target
EOF

# SELinux (Oracle Linux): marca os programas baixados como executáveis de sistema
if command -v getenforce >/dev/null && [ "$(getenforce)" != Disabled ]; then
  chcon -t bin_t /usr/local/bin/caddy 2>/dev/null || true
  [ -d /opt/node/bin ] && chcon -R -t bin_t /opt/node/bin 2>/dev/null || true
fi

# ------------------------------------------------------------ firewall da própria VM
passo "Liberando portas no firewall da VM"
PORTAS_TCP="80 443"
PORTAS_UDP=""
if [ "$TURN" = 1 ]; then PORTAS_TCP="$PORTAS_TCP 3478"; PORTAS_UDP="3478 $TURN_MIN:$TURN_MAX"; fi
if command -v firewall-cmd >/dev/null && systemctl is-active --quiet firewalld; then
  for p in $PORTAS_TCP; do firewall-cmd -q --permanent --add-port="$p/tcp"; done
  for p in $PORTAS_UDP; do firewall-cmd -q --permanent --add-port="${p/:/-}/udp"; done
  firewall-cmd -q --reload
elif command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
  for p in $PORTAS_TCP; do ufw allow "$p/tcp" >/dev/null; done
  for p in $PORTAS_UDP; do ufw allow "$p/udp" >/dev/null; done
elif command -v iptables >/dev/null; then
  # As imagens Ubuntu da Oracle bloqueiam tudo menos SSH; as regras entram no topo da lista.
  for p in $PORTAS_TCP; do iptables -C INPUT -p tcp --dport "$p" -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p tcp --dport "$p" -j ACCEPT; done
  for p in $PORTAS_UDP; do iptables -C INPUT -p udp --dport "$p" -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p udp --dport "$p" -j ACCEPT; done
  if command -v netfilter-persistent >/dev/null; then netfilter-persistent save >/dev/null 2>&1 || true
  elif [ -d /etc/iptables ]; then iptables-save > /etc/iptables/rules.v4
  elif [ -f /etc/sysconfig/iptables ]; then iptables-save > /etc/sysconfig/iptables
  fi
fi

# ------------------------------------------------------------ liga tudo
passo "Ligando os serviços"
systemctl daemon-reload
systemctl enable -q resencord caddy resencord-atualizar.timer
systemctl restart resencord
systemctl restart caddy
systemctl start resencord-atualizar.timer

sleep 2
systemctl is-active --quiet resencord || { journalctl -u resencord -n 30 --no-pager; falha "O app não subiu (log acima)."; }
systemctl is-active --quiet caddy || { journalctl -u caddy -n 30 --no-pager; falha "O Caddy não subiu (log acima)."; }

PORTAS_UDP_TXT="UDP 3478 e UDP $TURN_MIN-$TURN_MAX"
cat <<EOF

$(printf '\033[1;32m')Pronto! O Resencord está instalado.$(printf '\033[0m')

  Endereço:          https://$DOMINIO
  Código de convite: $CODIGO_CONVITE
  Link de convite:   https://$DOMINIO/?convite=$CODIGO_CONVITE

IMPORTANTE (só na primeira vez): no painel da Oracle, libere as portas na
"Security List" da sub-rede da VM (Ingress Rules, origem 0.0.0.0/0):
  TCP 80, TCP 443$( [ "$TURN" = 1 ] && echo ", TCP 3478, $PORTAS_UDP_TXT")

O certificado https sai sozinho em até 1 minuto depois que as portas estiverem abertas.

Comandos úteis:
  sudo systemctl status resencord          ver se está rodando
  sudo journalctl -u resencord -f          ver o log do app
  sudo journalctl -u caddy -n 50         ver o log do https
  sudo resencord-atualizar --agora         puxar a versão nova do GitHub agora
  sudo resencord-admin --listar-contas     ver as contas
  sudo resencord-admin --resetar-senha USUARIO NOVA_SENHA
  sudo nano /etc/resencord.env             mudar nome, canais e convite (depois: sudo systemctl restart resencord)
EOF
