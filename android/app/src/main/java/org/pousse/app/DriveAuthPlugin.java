package org.pousse.app;

import android.app.PendingIntent;
import android.os.Bundle;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationClient;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;
import java.util.Collections;
import java.util.Map;

/**
 * Synchro : jeton OAuth Google limité au scope drive.file, et sélecteur Google natif.
 *
 * Utilise l'API AuthorizationClient de Google Identity Services. Le sélecteur web (Google Picker JS)
 * ne peut plus s'afficher dans une WebView, d'où ce plugin natif.
 * Docs : https://developer.android.com/identity/authorization
 *        https://developers.google.com/workspace/drive/picker/guides/desktop-mobile-picker
 */
@CapacitorPlugin(name = "DriveAuth")
public class DriveAuthPlugin extends Plugin {

    static final String DRIVE_FILE = "https://www.googleapis.com/auth/drive.file";

    private ActivityResultLauncher<IntentSenderRequest> launcher;
    private PluginCall pending;

    @Override
    public void load() {
        launcher = getActivity().registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(),
            this::onResolutionResult
        );
    }

    private AuthorizationClient client() {
        return Identity.getAuthorizationClient(getActivity());
    }

    /**
     * Obtient un jeton d'accès drive.file. Ouvre le choix du compte et le consentement si besoin, sauf
     * avec interactive = false (synchro automatique) : l'appel échoue alors avec le code NEEDS_CONSENT.
     */
    @PluginMethod
    public void authorize(PluginCall call) {
        AuthorizationRequest.Builder b = AuthorizationRequest.builder()
            .setRequestedScopes(Collections.singletonList(new Scope(DRIVE_FILE)));
        if (call.getBoolean("selectAccount", false)) {
            b.setPrompt(AuthorizationRequest.Prompt.SELECT_ACCOUNT);
        }
        run(call, b.build(), call.getBoolean("interactive", true));
    }

    /**
     * Ouvre le sélecteur Google natif. Avec drive.file, choisir un fichier donne à l'app l'accès à ce
     * fichier ; c'est ce que le prototype doit vérifier pour un dossier partagé par l'autre parent.
     */
    @PluginMethod
    public void pick(PluginCall call) {
        AuthorizationRequest.Builder b = AuthorizationRequest.builder()
            .setRequestedScopes(Collections.singletonList(new Scope(DRIVE_FILE)))
            .setOptOutIncludingGrantedScopes(true)
            .setPrompt(AuthorizationRequest.Prompt.CONSENT)
            // Valeur non documentée côté Android ; "true" comme l'équivalent web trigger_onepick=true.
            .addResourceParameter(AuthorizationRequest.ResourceParameter.PICKER_OAUTH_TRIGGER, "true");
        if (call.getBoolean("allowFolders", false)) {
            b.addResourceParameter(AuthorizationRequest.ResourceParameter.PICKER_ALLOW_FOLDER_SELECTION, "true");
        }
        if (call.getBoolean("multiple", false)) {
            b.addResourceParameter(AuthorizationRequest.ResourceParameter.PICKER_ALLOW_MULTIPLE, "true");
        }
        String mimeTypes = call.getString("mimeTypes");
        if (mimeTypes != null && !mimeTypes.isEmpty()) {
            b.addResourceParameter(AuthorizationRequest.ResourceParameter.PICKER_MIMETYPES, mimeTypes);
        }
        run(call, b.build(), true);
    }

    private void run(PluginCall call, AuthorizationRequest request, boolean interactive) {
        if (pending != null) {
            call.reject("Une autorisation est déjà en cours");
            return;
        }
        client()
            .authorize(request)
            .addOnSuccessListener(result -> {
                if (result.hasResolution()) {
                    if (!interactive) {
                        call.reject("Connexion Google à renouveler", "NEEDS_CONSENT");
                        return;
                    }
                    PendingIntent pi = result.getPendingIntent();
                    if (pi == null) {
                        call.reject("Résolution demandée sans PendingIntent");
                        return;
                    }
                    pending = call;
                    launcher.launch(new IntentSenderRequest.Builder(pi.getIntentSender()).build());
                } else {
                    call.resolve(toJs(result));
                }
            })
            .addOnFailureListener(e -> call.reject("Échec de l'autorisation : " + e.getMessage(), e));
    }

    private void onResolutionResult(ActivityResult activityResult) {
        PluginCall call = pending;
        pending = null;
        if (call == null) return;
        try {
            AuthorizationResult result = client().getAuthorizationResultFromIntent(activityResult.getData());
            call.resolve(toJs(result));
        } catch (ApiException e) {
            call.reject("Autorisation refusée ou annulée (code " + e.getStatusCode() + ") : " + e.getMessage(), e);
        }
    }

    private JSObject toJs(AuthorizationResult result) {
        JSObject ret = new JSObject();
        ret.put("accessToken", result.getAccessToken());
        JSArray scopes = new JSArray();
        for (String s : result.getGrantedScopes()) scopes.put(s);
        ret.put("grantedScopes", scopes);

        // Type de retour documenté de façon ambiguë (Bundle) : on accepte Bundle ou Map.
        JSArray picked = new JSArray();
        Object params = result.getTokenResponseParams();
        String ids = null;
        if (params instanceof Bundle) {
            ids = ((Bundle) params).getString("picked_file_ids");
        } else if (params instanceof Map) {
            Object v = ((Map<?, ?>) params).get("picked_file_ids");
            ids = v != null ? v.toString() : null;
        }
        if (ids != null) {
            for (String id : ids.split(",")) {
                if (!id.trim().isEmpty()) picked.put(id.trim());
            }
        }
        ret.put("pickedFileIds", picked);
        ret.put("rawTokenResponseParams", params != null ? params.toString() : null);
        return ret;
    }
}
