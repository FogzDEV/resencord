package org.duckdns.resencord;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/**
 * Mantém a call viva com o app em segundo plano ou a tela apagada (aviso fixo "Na call").
 * Também segura a transmissão de tela: o Android só deixa capturar a tela com um serviço
 * em primeiro plano do tipo "mediaProjection" rodando (Android 14+ exige isso antes de começar).
 */
public class ChamadaServico extends Service {
    static final String CANAL = "call";
    static final String TELA_INICIAR = "tela-iniciar";
    static final String TELA_PARAR = "tela-parar";
    private PowerManager.WakeLock cpu;
    private WifiManager.WifiLock wifi;
    private String sala = "Call";
    private TelaCaptura captura;

    private Notification aviso(boolean tela) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel c = new NotificationChannel(CANAL, "Call em andamento", NotificationManager.IMPORTANCE_LOW);
            c.setShowBadge(false);
            getSystemService(NotificationManager.class).createNotificationChannel(c);
        }
        Intent abrir = new Intent(this, MainActivity.class);
        abrir.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 1, abrir, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new NotificationCompat.Builder(this, CANAL)
            .setSmallIcon(R.drawable.ic_notificacao)
            .setContentTitle((tela ? "Transmitindo a tela: " : "Na call: ") + sala)
            .setContentText(tela ? "Todo mundo na call está vendo sua tela" : "Toque pra voltar pro Resencord")
            .setColor(tela ? 0xFFF23F43 : 0xFF23A55A)
            .setOngoing(true)
            .setContentIntent(pi)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .build();
    }

    private void primeiroPlano(boolean tela) {
        Notification n = aviso(tela);
        if (Build.VERSION.SDK_INT >= 30) {
            // microfone só entra no tipo se a permissão foi dada (senão o Android derruba o serviço)
            boolean temMic = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
            int tipo = temMic ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE : 0;
            if (tela) tipo |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION;
            if (tipo == 0) throw new IllegalStateException("sem permissão de microfone");
            startForeground(7, n, tipo);
        } else if (Build.VERSION.SDK_INT >= 29 && tela) {
            startForeground(7, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
        } else {
            startForeground(7, n);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String acao = intent != null ? intent.getAction() : null;
        if (intent != null && intent.getStringExtra("sala") != null) sala = intent.getStringExtra("sala");

        if (TELA_INICIAR.equals(acao)) {
            iniciarTela(intent);
            return START_NOT_STICKY;
        }
        if (TELA_PARAR.equals(acao)) {
            pararTela(true);
            return START_NOT_STICKY;
        }

        try {
            primeiroPlano(captura != null);
        } catch (Exception e) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (cpu == null) {
            cpu = ((PowerManager) getSystemService(Context.POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "resencord:call");
            cpu.acquire(6 * 60 * 60 * 1000L);
        }
        if (wifi == null) {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            wifi = wm.createWifiLock(Build.VERSION.SDK_INT >= 29 ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY : WifiManager.WIFI_MODE_FULL_HIGH_PERF, "resencord:call");
            wifi.acquire();
            // sem fone, a call sai no alto-falante (o padrão do Android seria o auricular, de ligação)
            ChamadaPlugin.definirAltoFalante(this, !ChamadaPlugin.temFone(this));
        }
        return START_NOT_STICKY;
    }

    @SuppressWarnings("deprecation")
    private void iniciarTela(Intent intent) {
        pararTela(false);
        int codigo = intent.getIntExtra("codigo", 0);
        Intent dados = intent.getParcelableExtra("dados");
        int maxLado = intent.getIntExtra("maxLado", 1280);
        int fps = intent.getIntExtra("fps", 15);
        try {
            // 1) vira serviço de "captura de tela" (tem que ser antes de pegar a captura)
            primeiroPlano(true);
            // 2) pega a captura com a permissão que a pessoa acabou de dar
            MediaProjectionManager mpm = (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
            MediaProjection mp = mpm.getMediaProjection(codigo, dados);
            if (mp == null) throw new IllegalStateException("o Android não liberou a captura");
            captura = new TelaCaptura(this, mp, maxLado, fps, new TelaCaptura.Saida() {
                @Override public void quadro(byte[] jpeg, int largura, int altura) { ChamadaPlugin.enviarQuadro(jpeg, largura, altura); }
                @Override public void parou() { aoParar(); }
            });
            captura.iniciar();
            ChamadaPlugin.telaComecou(true, null);
        } catch (Exception e) {
            captura = null;
            try { primeiroPlano(false); } catch (Exception ignorado) { }
            ChamadaPlugin.telaComecou(false, e.getMessage());
        }
    }

    // a captura parou sozinha (a pessoa tocou em "parar" no aviso do Android, ou o sistema cortou)
    private void aoParar() {
        captura = null;
        try { primeiroPlano(false); } catch (Exception ignorado) { }
        ChamadaPlugin.telaParou();
    }

    private void pararTela(boolean voltarAviso) {
        if (captura != null) {
            TelaCaptura c = captura;
            captura = null;
            c.parar();
            if (voltarAviso) {
                try { primeiroPlano(false); } catch (Exception ignorado) { }
            }
        }
    }

    @Override
    public void onDestroy() {
        pararTela(false);
        if (cpu != null && cpu.isHeld()) cpu.release();
        if (wifi != null && wifi.isHeld()) wifi.release();
        cpu = null;
        wifi = null;
        super.onDestroy();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // fechou o app pela lista de recentes: sai da call
        stopSelf();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
