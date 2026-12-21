package org.pousse.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Plugin local de synchro : jeton drive.file et sélecteur Google natif.
        registerPlugin(DriveAuthPlugin.class);
        // « Ajouter à mon agenda » : ouvre l'agenda du téléphone, sans autorisation d'accès.
        registerPlugin(AgendaPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
