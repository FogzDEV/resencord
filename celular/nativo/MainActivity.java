package org.duckdns.resencord;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ChamadaPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
