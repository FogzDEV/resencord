package org.duckdns.resencord;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.util.DisplayMetrics;
import android.view.Display;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;

/**
 * Captura a tela do celular (MediaProjection) e entrega quadros JPEG, no máximo "fps" por segundo.
 * O lado maior da imagem fica com no máximo "maxLado" pixels. Acompanha quando a tela gira.
 */
class TelaCaptura {
    interface Saida {
        void quadro(byte[] jpeg, int largura, int altura);
        void parou();
    }

    private final Context ctx;
    private final MediaProjection mp;
    private final int maxLado;
    private final long intervaloMs;
    private final Saida saida;
    private HandlerThread linha;
    private Handler h;
    private ImageReader leitor;
    private VirtualDisplay tela;
    private int largura, altura, dpi;
    private long ultimo;
    private Bitmap bmp;
    private final ByteArrayOutputStream jpeg = new ByteArrayOutputStream(256 * 1024);
    private volatile boolean parado;
    private DisplayManager.DisplayListener girou;

    TelaCaptura(Context ctx, MediaProjection mp, int maxLado, int fps, Saida saida) {
        this.ctx = ctx;
        this.mp = mp;
        this.maxLado = Math.max(320, Math.min(maxLado, 1920));
        this.intervaloMs = 1000L / Math.max(1, Math.min(fps, 30));
        this.saida = saida;
    }

    void iniciar() {
        linha = new HandlerThread("resencord-tela");
        linha.start();
        h = new Handler(linha.getLooper());
        // Android 14+: tem que registrar o callback antes de criar a tela virtual
        mp.registerCallback(new MediaProjection.Callback() {
            @Override public void onStop() {
                if (!parado) {
                    parar();
                    saida.parou();
                }
            }
        }, h);
        montar();
        DisplayManager dm = (DisplayManager) ctx.getSystemService(Context.DISPLAY_SERVICE);
        girou = new DisplayManager.DisplayListener() {
            @Override public void onDisplayAdded(int id) { }
            @Override public void onDisplayRemoved(int id) { }
            @Override public void onDisplayChanged(int id) {
                if (id == Display.DEFAULT_DISPLAY && !parado) montar();
            }
        };
        dm.registerDisplayListener(girou, h);
    }

    @SuppressWarnings("deprecation")
    private void montar() {
        DisplayManager dm = (DisplayManager) ctx.getSystemService(Context.DISPLAY_SERVICE);
        Display d = dm.getDisplay(Display.DEFAULT_DISPLAY);
        DisplayMetrics m = new DisplayMetrics();
        d.getRealMetrics(m);
        float escala = Math.min(1f, (float) maxLado / Math.max(m.widthPixels, m.heightPixels));
        int l = Math.max(2, Math.round(m.widthPixels * escala) & ~1);
        int a = Math.max(2, Math.round(m.heightPixels * escala) & ~1);
        if (l == largura && a == altura && tela != null) return;
        largura = l;
        altura = a;
        dpi = m.densityDpi;
        ImageReader antigo = leitor;
        leitor = ImageReader.newInstance(largura, altura, PixelFormat.RGBA_8888, 2);
        leitor.setOnImageAvailableListener(this::chegou, h);
        if (tela == null) {
            tela = mp.createVirtualDisplay("resencord-tela", largura, altura, dpi, DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, leitor.getSurface(), null, h);
        } else {
            tela.resize(largura, altura, dpi);
            tela.setSurface(leitor.getSurface());
        }
        if (antigo != null) antigo.close();
        bmp = null;
    }

    private void chegou(ImageReader r) {
        Image img = null;
        try {
            img = r.acquireLatestImage();
            if (img == null || parado) return;
            long agora = SystemClock.uptimeMillis();
            if (agora - ultimo < intervaloMs) return;
            ultimo = agora;
            Image.Plane plano = img.getPlanes()[0];
            ByteBuffer buf = plano.getBuffer();
            int passoPixel = plano.getPixelStride();
            int passoLinha = plano.getRowStride();
            int larguraBuf = passoLinha / passoPixel; // a linha pode ter sobra no fim
            int l = img.getWidth();
            int a = img.getHeight();
            if (bmp == null || bmp.getWidth() != larguraBuf || bmp.getHeight() != a) {
                bmp = Bitmap.createBitmap(larguraBuf, a, Bitmap.Config.ARGB_8888);
            }
            buf.rewind();
            bmp.copyPixelsFromBuffer(buf);
            Bitmap recorte = larguraBuf == l ? bmp : Bitmap.createBitmap(bmp, 0, 0, l, a);
            jpeg.reset();
            recorte.compress(Bitmap.CompressFormat.JPEG, 72, jpeg);
            if (recorte != bmp) recorte.recycle();
            saida.quadro(jpeg.toByteArray(), l, a);
        } catch (Exception e) {
            // quadro perdido: segue pro próximo
        } finally {
            if (img != null) img.close();
        }
    }

    void parar() {
        if (parado) return;
        parado = true;
        try {
            DisplayManager dm = (DisplayManager) ctx.getSystemService(Context.DISPLAY_SERVICE);
            if (girou != null) dm.unregisterDisplayListener(girou);
        } catch (Exception ignorado) { }
        try { if (tela != null) tela.release(); } catch (Exception ignorado) { }
        try { if (leitor != null) leitor.close(); } catch (Exception ignorado) { }
        try { mp.stop(); } catch (Exception ignorado) { }
        if (linha != null) linha.quitSafely();
    }
}
