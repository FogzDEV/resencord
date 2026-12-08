package org.duckdns.resencord;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.webkit.WebView;
import androidx.activity.result.ActivityResult;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebMessagePortCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Ponte entre o site e o Android:
 *  - iniciar/parar: serviço em primeiro plano durante a call (o microfone e o áudio continuam com a tela desligada)
 *  - altoFalante: troca entre alto-falante e o fone/auricular
 *  - notificar: notificação de mensagem nova (o Android não deixa o site usar a de navegador)
 *  - telaIniciar/telaParar: transmissão de tela (o WebView do Android não tem getDisplayMedia).
 *    A tela é capturada em TelaCaptura e cada quadro (JPEG) vai pra página por um canal de mensagens
 *    binário (WebMessagePort); a página desenha num canvas e manda pro WebRTC como se fosse uma tela.
 */
@CapacitorPlugin(
    name = "Chamada",
    permissions = { @Permission(alias = "notificacoes", strings = { "android.permission.POST_NOTIFICATIONS" }) }
)
public class ChamadaPlugin extends Plugin {
    static final String CANAL_MSG = "mensagens";
    private static ChamadaPlugin instancia;
    private final Handler principal = new Handler(Looper.getMainLooper());
    private final AtomicInteger naFila = new AtomicInteger();
    private WebMessagePortCompat porta; // nosso lado do canal de quadros da tela
    private int telaMaxLado = 1280;
    private int telaFps = 15;

    @Override
    public void load() {
        instancia = this;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = getContext().getSystemService(NotificationManager.class);
            NotificationChannel c = new NotificationChannel(CANAL_MSG, "Mensagens", NotificationManager.IMPORTANCE_HIGH);
            c.setDescription("Mensagens novas, menções e mensagens diretas");
            nm.createNotificationChannel(c);
        }
    }

    @PluginMethod
    public void iniciar(PluginCall call) {
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            call.reject("sem permissão de microfone");
            return;
        }
        Intent i = new Intent(getContext(), ChamadaServico.class);
        i.putExtra("sala", call.getString("sala", "Call"));
        try {
            ContextCompat.startForegroundService(getContext(), i);
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void parar(PluginCall call) {
        getContext().stopService(new Intent(getContext(), ChamadaServico.class));
        AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        if (Build.VERSION.SDK_INT >= 31) am.clearCommunicationDevice(); else am.setSpeakerphoneOn(false);
        call.resolve();
    }

    @PluginMethod
    public void altoFalante(PluginCall call) {
        boolean ligar = Boolean.TRUE.equals(call.getBoolean("ligado", true));
        JSObject r = new JSObject();
        r.put("ligado", definirAltoFalante(getContext(), ligar));
        call.resolve(r);
    }

    /** liga o alto-falante, ou volta pro fone de ouvido / auricular. Devolve se ficou no alto-falante. */
    static boolean definirAltoFalante(Context ctx, boolean ligar) {
        AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
        if (Build.VERSION.SDK_INT >= 31) {
            AudioDeviceInfo alvo = null;
            for (AudioDeviceInfo d : am.getAvailableCommunicationDevices()) {
                int t = d.getType();
                if (ligar && t == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) { alvo = d; break; }
                if (!ligar && t != AudioDeviceInfo.TYPE_BUILTIN_SPEAKER && alvo == null) alvo = d;
            }
            if (alvo != null) am.setCommunicationDevice(alvo); else am.clearCommunicationDevice();
            AudioDeviceInfo atual = am.getCommunicationDevice();
            return atual != null && atual.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER;
        }
        am.setSpeakerphoneOn(ligar);
        return am.isSpeakerphoneOn();
    }

    /** tem fone (com fio, USB ou Bluetooth) ligado? Aí a call não vai pro alto-falante. */
    static boolean temFone(Context ctx) {
        AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
        for (AudioDeviceInfo d : am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
            int t = d.getType();
            if (t == AudioDeviceInfo.TYPE_WIRED_HEADSET || t == AudioDeviceInfo.TYPE_WIRED_HEADPHONES || t == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP
                || t == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || t == AudioDeviceInfo.TYPE_USB_HEADSET) return true;
            if (Build.VERSION.SDK_INT >= 31 && t == AudioDeviceInfo.TYPE_BLE_HEADSET) return true;
        }
        return false;
    }

    @PluginMethod
    public void pedirNotificacoes(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notificacoes") == PermissionState.GRANTED) {
            JSObject r = new JSObject();
            r.put("ok", true);
            call.resolve(r);
            return;
        }
        requestPermissionForAlias("notificacoes", call, "depoisDaPermissao");
    }

    @PermissionCallback
    private void depoisDaPermissao(PluginCall call) {
        JSObject r = new JSObject();
        r.put("ok", getPermissionState("notificacoes") == PermissionState.GRANTED);
        call.resolve(r);
    }

    @PluginMethod
    public void notificar(PluginCall call) {
        Context ctx = getContext();
        Intent abrir = new Intent(ctx, MainActivity.class);
        abrir.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(ctx, 0, abrir, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String grupo = call.getString("grupo", "msg");
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CANAL_MSG)
            .setSmallIcon(R.drawable.ic_notificacao)
            .setContentTitle(call.getString("titulo", "Resencord"))
            .setContentText(call.getString("texto", ""))
            .setStyle(new NotificationCompat.BigTextStyle().bigText(call.getString("texto", "")))
            .setColor(0xFF5865F2)
            .setAutoCancel(true)
            .setContentIntent(pi)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH);
        try {
            // uma notificação por conversa: a nova substitui a anterior da mesma conversa
            NotificationManagerCompat.from(ctx).notify(grupo, 1, b.build());
            call.resolve();
        } catch (SecurityException e) {
            call.reject("sem permissão de notificação");
        }
    }

    // ---------------------------------------------------------------- transmissão de tela
    @PluginMethod
    public void telaIniciar(PluginCall call) {
        telaMaxLado = call.getInt("maxLado", 1280);
        telaFps = call.getInt("fps", 15);
        MediaProjectionManager mpm = (MediaProjectionManager) getContext().getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        startActivityForResult(call, mpm.createScreenCaptureIntent(), "aoPermitirTela");
    }

    @ActivityCallback
    private void aoPermitirTela(PluginCall call, ActivityResult r) {
        if (call == null) return;
        JSObject o = new JSObject();
        if (r.getResultCode() != Activity.RESULT_OK || r.getData() == null) {
            o.put("ok", false);
            o.put("cancelado", true);
            call.resolve(o);
            return;
        }
        abrirCanal();
        Intent i = new Intent(getContext(), ChamadaServico.class);
        i.setAction(ChamadaServico.TELA_INICIAR);
        i.putExtra("codigo", r.getResultCode());
        i.putExtra("dados", r.getData());
        i.putExtra("maxLado", telaMaxLado);
        i.putExtra("fps", telaFps);
        try {
            ContextCompat.startForegroundService(getContext(), i);
            o.put("ok", true);
            o.put("canal", porta != null ? "porta" : "eventos");
        } catch (Exception e) {
            o.put("ok", false);
            o.put("erro", e.getMessage());
        }
        call.resolve(o);
    }

    @PluginMethod
    public void telaParar(PluginCall call) {
        Intent i = new Intent(getContext(), ChamadaServico.class);
        i.setAction(ChamadaServico.TELA_PARAR);
        try { getContext().startService(i); } catch (Exception ignorado) { }
        fecharCanal();
        call.resolve();
    }

    // canal binário com a página (WebView 117+); sem ele, os quadros vão em base64 pelos eventos do Capacitor
    private void abrirCanal() {
        fecharCanal();
        WebView wv = getBridge().getWebView();
        if (WebViewFeature.isFeatureSupported(WebViewFeature.CREATE_WEB_MESSAGE_CHANNEL)
            && WebViewFeature.isFeatureSupported(WebViewFeature.POST_WEB_MESSAGE)
            && WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_ARRAY_BUFFER)) {
            try {
                WebMessagePortCompat[] canal = WebViewCompat.createWebMessageChannel(wv);
                porta = canal[0];
                WebViewCompat.postWebMessage(wv, new WebMessageCompat("resencord-tela", new WebMessagePortCompat[] { canal[1] }), Uri.parse("*"));
            } catch (Exception e) {
                porta = null;
            }
        }
    }

    private void fecharCanal() {
        WebMessagePortCompat p = porta;
        porta = null;
        if (p != null) principal.post(() -> { try { p.close(); } catch (Exception ignorado) { } });
    }

    // chamado pela captura (em outra thread) a cada quadro
    static void enviarQuadro(byte[] jpeg, int largura, int altura) {
        ChamadaPlugin pl = instancia;
        if (pl == null) return;
        // se a página está atrasada, descarta o quadro em vez de acumular
        if (pl.naFila.get() > 2) return;
        pl.naFila.incrementAndGet();
        pl.principal.post(() -> {
            try {
                WebMessagePortCompat p = pl.porta;
                if (p != null && WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_ARRAY_BUFFER)) {
                    p.postMessage(new WebMessageCompat(jpeg));
                } else {
                    JSObject o = new JSObject();
                    o.put("jpeg", Base64.encodeToString(jpeg, Base64.NO_WRAP));
                    o.put("largura", largura);
                    o.put("altura", altura);
                    pl.notifyListeners("telaQuadro", o);
                }
            } catch (Exception e) {
                pl.porta = null;
            } finally {
                pl.naFila.decrementAndGet();
            }
        });
    }

    static void telaComecou(boolean ok, String erro) {
        if (!ok) telaParouCom(erro);
    }

    static void telaParou() {
        telaParouCom(null);
    }

    private static void telaParouCom(String erro) {
        ChamadaPlugin pl = instancia;
        if (pl == null) return;
        pl.principal.post(() -> {
            pl.fecharCanal();
            JSObject o = new JSObject();
            if (erro != null) o.put("erro", erro);
            pl.notifyListeners("telaParou", o);
        });
    }

    @PluginMethod
    public void limparNotificacoes(PluginCall call) {
        NotificationManagerCompat.from(getContext()).cancelAll();
        call.resolve();
    }
}
